import { afterEach, describe, expect, test } from "bun:test"
import {
  ParseError, buildSearchUrl, decodeEntities, fetchDetail, fetchWithRetry, htmlToText,
  offsetForDays, parseReedDate, search,
} from "../src/helpers"
import { runCLI } from "./helpers"

// Network-free regression tests for the review of the first version of this
// portal. Requests go to a stubbed fetch, or are refused before one is made.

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

const postingPage = (title: string) =>
  `<html><script type="application/ld+json">${JSON.stringify({
    "@type": "JobPosting", title, description: "<p>Builds &amp;amp; ships</p>",
    hiringOrganization: { name: "Acme" }, datePosted: "2026-12-01T00:00:00Z",
  })}</script></html>`

describe("entity decoding", () => {
  test("decodes each entity once", () => {
    expect(decodeEntities("&amp;lt;")).toBe("&lt;")
    expect(decodeEntities("&#38;amp;")).toBe("&amp;")
    expect(htmlToText("<p>A &amp;amp; B</p>")).toBe("A &amp; B")
  })

  test("decodes decimal, hex and known named entities", () => {
    expect(decodeEntities("&#163;30k &#xF8; &pound;5 &amp; &rsquo;")).toBe("£30k ø £5 & ’")
  })

  test("unknown names and prototype names stay literal", () => {
    expect(decodeEntities("&constructor; &toString; &bogus;")).toBe("&constructor; &toString; &bogus;")
  })

  test("literal angle-bracket text survives tag removal", () => {
    expect(htmlToText("<p>Needs &lt; 2 years &gt; experience</p>")).toBe("Needs < 2 years > experience")
    expect(htmlToText("<ul><li>Python</li></ul>")).toBe("- Python")
  })
})

describe("--jobage above Reed's largest bucket", () => {
  test("sends no server filter beyond 30 days", () => {
    expect(offsetForDays(30)).toBe("LastMonth")
    expect(offsetForDays(31)).toBeNull()
    expect(offsetForDays(90)).toBeNull()
    expect(buildSearchUrl({ page: 1, jobage: 90 })).not.toContain("datecreatedoffset")
    expect(buildSearchUrl({ page: 1, jobage: 5 })).toContain("datecreatedoffset=LastWeek")
  })
})

describe("parseReedDate with impossible days", () => {
  const now = new Date("2026-09-10T12:00:00Z")
  test("returns null instead of rolling into the next month", () => {
    expect(parseReedDate("32 July", now)).toBeNull()
    expect(parseReedDate("31 April", now)).toBeNull()
    expect(parseReedDate("0 May", now)).toBeNull()
  })
  test("still accepts the last day of a month and 29 February", () => {
    expect(parseReedDate("31 July", now)?.slice(0, 10)).toBe("2026-07-31")
    expect(parseReedDate("29 February", now)).not.toBeNull()
  })
})

describe("robots.txt guard at the request boundary", () => {
  test("a disallowed Reed start URL is never requested", async () => {
    const seen = stub([])
    await expect(fetchWithRetry("https://www.reed.co.uk/jobs/x-jobs?sortBy=displayDate", "text/html", "ua")).rejects.toThrow(/robots/)
    expect(seen).toEqual([])
  })

  test("a redirect to a disallowed Reed path is never requested", async () => {
    const seen = stub([new Response(null, { status: 302, headers: { location: "/api/jobs" } })])
    await expect(fetchWithRetry("https://www.reed.co.uk/jobs?keywords=x", "text/html", "ua")).rejects.toThrow(/robots/)
    expect(seen).toEqual(["https://www.reed.co.uk/jobs?keywords=x"])
  })
})

describe("search errors", () => {
  test("a 404 search page is an error, not zero results", async () => {
    stub([new Response("", { status: 404 })])
    await expect(search({ query: "x", page: 1 })).rejects.toThrow(/404/)
  })

  test("a blank search page is an error", async () => {
    stub([new Response("  ", { status: 200 })])
    await expect(search({ query: "x", page: 1 })).rejects.toThrow(/empty/)
  })

  test("a page with no cards is still zero results", async () => {
    stub([new Response("<html><body>No jobs found</body></html>", { status: 200 })])
    expect(await search({ query: "x", page: 1 })).toEqual([])
  })
})

describe("detail", () => {
  test("a 404 posting is null (NOT_FOUND)", async () => {
    stub([new Response("", { status: 404 })])
    expect(await fetchDetail("57246865")).toBeNull()
  })

  test("a page without JobPosting data is a parse failure", async () => {
    stub([new Response("<html>redesigned</html>", { status: 200 })])
    await expect(fetchDetail("57246865")).rejects.toBeInstanceOf(ParseError)
  })

  test("a JobPosting under @graph or with an array @type is found", async () => {
    const graph = `<html><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: "Page" },
        { "@type": ["JobPosting", "Thing"], title: "Graph Role", hiringOrganization: { name: "Acme" } },
      ],
    })}</script></html>`
    stub([new Response(graph, { status: 200 })])
    const job = await fetchDetail("57246865")
    expect(job?.title).toBe("Graph Role")
    expect(job?.company).toBe("Acme")
  })

  test("the id is the last path segment, even under a numeric slug", async () => {
    stub([new Response(postingPage("Data Scientist"), { status: 200 })])
    const job = await fetchDetail("https://www.reed.co.uk/jobs/2026/57246865")
    expect(job?.id).toBe("57246865")
    expect(job?.description).toBe("Builds &amp; ships")
  })
})

describe("--help", () => {
  test("--help exits 0", async () => {
    expect((await runCLI(["--help"])).exitCode).toBe(0)
    expect((await runCLI(["search", "--help"])).exitCode).toBe(0)
  })

  test("a bare invocation exits 1", async () => {
    expect((await runCLI([])).exitCode).toBe(1)
  })

  test("--help with a value is rejected, and never starts a search", async () => {
    for (const args of [["--help=yes"], ["search", "--help="]]) {
      const res = await runCLI(args)
      expect(res.exitCode).toBe(1)
      expect(res.stdout).toBe("")
      expect(JSON.parse(res.stderr).code).toBe("INVALID_ARGUMENT")
    }
  })
})
