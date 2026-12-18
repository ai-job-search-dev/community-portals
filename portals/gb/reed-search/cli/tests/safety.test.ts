import { afterEach, describe, expect, test } from "bun:test"
import {
  buildSearchUrl, cleanDeep, detailUrl, fetchWithRetry, isDisallowedPath, isReedUrl,
  nextRedirectUrl, renderOutput, stripControl,
} from "../src/helpers"
import { runCLI } from "./helpers"

// Network-free: every request below goes to a stubbed fetch, or is refused
// before any request is made.

describe("host guard", () => {
  test("accepts https on reed.co.uk only", () => {
    expect(isReedUrl("https://www.reed.co.uk/jobs/x/1")).toBe(true)
    expect(isReedUrl("https://reed.co.uk/jobs/x/1")).toBe(true)
    expect(isReedUrl("http://www.reed.co.uk/jobs/x/1")).toBe(false)
    expect(isReedUrl("https://example.com/jobs/x/1")).toBe(false)
    expect(isReedUrl("https://www.reed.co.uk.example.com/jobs/x/1")).toBe(false)
    expect(isReedUrl("https://evil.com#www.reed.co.uk")).toBe(false)
    expect(isReedUrl("not a url")).toBe(false)
  })

  test("a redirect off Reed is refused before it is requested", () => {
    expect(() => nextRedirectUrl("https://www.reed.co.uk/jobs?keywords=x", "https://example.com/")).toThrow()
    expect(() => nextRedirectUrl("https://www.reed.co.uk/jobs?keywords=x", null)).toThrow()
    expect(nextRedirectUrl("https://www.reed.co.uk/jobs?keywords=x", "/jobs/x-jobs?q=x"))
      .toBe("https://www.reed.co.uk/jobs/x-jobs?q=x")
  })
})

describe("robots.txt guard", () => {
  test("search and posting URLs pass", () => {
    expect(isDisallowedPath(buildSearchUrl({ query: "data scientist", location: "London", page: 2, jobage: 7 }))).toBe(false)
    expect(isDisallowedPath("https://www.reed.co.uk/jobs/data-scientist/57246865?source=searchResults")).toBe(false)
  })

  test("disallowed query parameters and paths outside /jobs are refused", () => {
    for (const url of [
      "https://www.reed.co.uk/jobs/x-jobs?sortBy=displayDate",
      "https://www.reed.co.uk/jobs/x/1?sourceInternal=1",
      "https://www.reed.co.uk/jobs/x/1?directjob=1",
      "https://www.reed.co.uk/jobs/x?multipleParentSectorIds=1",
      "https://www.reed.co.uk/api/jobs",
      "https://www.reed.co.uk/linkclicked.html",
      "https://www.reed.co.uk/salary-checker",
      "https://www.reed.co.uk//api/jobs",
      "https://www.reed.co.uk/%61pi/jobs",
    ]) expect(isDisallowedPath(url)).toBe(true)
  })

  test("robots rules match as prefix and substring patterns, not whole keys", () => {
    for (const url of [
      "https://www.reed.co.uk/jobs/x?directjobid=1", // /*?directjob
      "https://www.reed.co.uk/jobs/xbuy?path=1", // /*buy?path
      "https://www.reed.co.uk/jobs/x?a=1&q=sortBy=1", // /jobs/*?*sortBy=
    ]) expect(isDisallowedPath(url)).toBe(true)
  })

  test("pattern checks leave ordinary search and posting URLs alone", () => {
    for (const url of [
      "https://www.reed.co.uk/jobs/data-scientist-jobs-in-london?keywords=data&pageno=2",
      "https://www.reed.co.uk/jobs/buyer/57246865",
      "https://www.reed.co.uk/jobs/buyer-jobs?keywords=buyer",
      "https://www.reed.co.uk/jobs/x/1?source=searchResults&jobid=1",
    ]) expect(isDisallowedPath(url)).toBe(false)
  })
})

describe("detail argument", () => {
  test("bare ids and job-prefixed ids map to the posting URL", () => {
    expect(detailUrl("57246865")).toBe("https://www.reed.co.uk/jobs/job/57246865")
    expect(detailUrl("job57246865")).toBe("https://www.reed.co.uk/jobs/job/57246865")
  })

  test("a Reed posting URL keeps its path and drops tracking parameters", () => {
    expect(detailUrl("https://www.reed.co.uk/jobs/data-scientist/57246865?source=searchResults&filter=x"))
      .toBe("https://www.reed.co.uk/jobs/data-scientist/57246865")
  })

  test("other hosts, other paths and non-numeric ids are refused", () => {
    expect(detailUrl("https://example.com/jobs/x/1")).toBeNull()
    expect(detailUrl("https://www.reed.co.uk/api/jobs/1")).toBeNull()
    expect(detailUrl("https://www.reed.co.uk/jobs/data-scientist-jobs-in-london")).toBeNull()
    expect(detailUrl("../etc/passwd")).toBeNull()
    expect(detailUrl("")).toBeNull()
  })
})

describe("terminal control characters", () => {
  test("are stripped from every output format", () => {
    const job = { id: "1", title: "Data\u001b[2J Scientist", company: "Acme\u0007", location: "London", date: null, url: "https://www.reed.co.uk/jobs/x/1" }
    for (const format of ["json", "table", "plain"]) {
      expect(renderOutput([job], 1, format)).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/)
    }
    expect(stripControl("a\nb\u001bc", true)).toBe("a\nbc")
    expect(cleanDeep({ a: ["x\u009by"] })).toEqual({ a: ["x y"] })
  })
})

describe("fetchWithRetry", () => {
  const realFetch = globalThis.fetch
  afterEach(() => { globalThis.fetch = realFetch })

  function stub(responses: Response[]): string[] {
    const seen: string[] = []
    globalThis.fetch = (async (url: string | URL | Request) => {
      seen.push(String(url))
      return responses.shift() ?? new Response("", { status: 500 })
    }) as typeof fetch
    return seen
  }

  test("follows an on-site redirect to the canonical search URL", async () => {
    const seen = stub([
      new Response(null, { status: 308, headers: { location: "/jobs/x-jobs?q=x" } }),
      new Response("ok", { status: 200 }),
    ])
    expect(await fetchWithRetry("https://www.reed.co.uk/jobs?keywords=x", "text/html", "ua")).toBe("ok")
    expect(seen).toEqual(["https://www.reed.co.uk/jobs?keywords=x", "https://www.reed.co.uk/jobs/x-jobs?q=x"])
  })

  test("never requests an off-site redirect target", async () => {
    const seen = stub([new Response(null, { status: 302, headers: { location: "https://example.com/" } })])
    await expect(fetchWithRetry("https://www.reed.co.uk/jobs?keywords=x", "text/html", "ua")).rejects.toThrow()
    expect(seen).toEqual(["https://www.reed.co.uk/jobs?keywords=x"])
  })

  test("backs off on 429 and 5xx, then succeeds", async () => {
    const seen = stub([
      new Response("", { status: 429 }),
      new Response("", { status: 503 }),
      new Response("ok", { status: 200 }),
    ])
    expect(await fetchWithRetry("https://www.reed.co.uk/jobs", "text/html", "ua", { baseDelayMs: 1 })).toBe("ok")
    expect(seen.length).toBe(3)
  })

  test("gives up after six retries", async () => {
    const seen = stub([])
    await expect(fetchWithRetry("https://www.reed.co.uk/jobs", "text/html", "ua", { baseDelayMs: 1 })).rejects.toThrow(/500/)
    expect(seen.length).toBe(7)
  })

  test("returns null on 404", async () => {
    stub([new Response("", { status: 404 })])
    expect(await fetchWithRetry("https://www.reed.co.uk/jobs/x/1", "text/html", "ua")).toBeNull()
  })

  test("refuses a non-Reed start URL without requesting it", async () => {
    const seen = stub([])
    await expect(fetchWithRetry("https://example.com/", "text/html", "ua")).rejects.toThrow()
    expect(seen).toEqual([])
  })
})

describe("CLI argument handling", () => {
  const code = async (args: string[]) => {
    const res = await runCLI(args)
    return { exit: res.exitCode, code: res.stderr ? JSON.parse(res.stderr).code : null, stdout: res.stdout }
  }

  test("a switch does not swallow the next token", async () => {
    expect(await code(["search", "--remote", "python"])).toMatchObject({ exit: 1, code: "INVALID_ARGUMENT", stdout: "" })
  })

  test("a switch given a value is rejected", async () => {
    expect(await code(["search", "--permanent=no"])).toMatchObject({ exit: 1, code: "INVALID_ARGUMENT" })
  })

  test("numeric flags are range-checked", async () => {
    for (const args of [["--proximity", "abc"], ["--page", "0"], ["--limit", "1.5"], ["--jobage", "-3"]]) {
      expect((await code(["search", ...args])).exit).toBe(1)
    }
  })

  test("a flag missing its value is rejected", async () => {
    expect(await code(["search", "-q"])).toMatchObject({ exit: 1, code: "INVALID_ARGUMENT" })
  })

  test("detail accepts json and plain only", async () => {
    expect(await code(["detail", "57246865", "--format", "table"])).toMatchObject({ exit: 1, code: "INVALID_ARGUMENT" })
  })

  test("detail refuses a non-Reed URL before any request", async () => {
    expect(await code(["detail", "https://example.com/jobs/x/1"])).toMatchObject({ exit: 1, code: "BAD_ID" })
  })
})
