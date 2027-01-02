import { describe, expect, test } from "bun:test"
import { ArgError, parseArgs, runCli, runDetail, runSearch } from "../src/cli.js"
import {
  buildJobDetailUrl,
  buildJobsListUrl,
  decodeEntitiesOnce,
  htmlToPlainText,
  isAllowedApiUrl,
  isValidBoardToken,
  nextRedirectUrl,
  parseJobRef,
  stripControl,
  type FetchLike,
} from "../src/helpers.js"

describe("board token and API URL guards", () => {
  test("accepts valid board tokens and rejects traversal or invalid chars", () => {
    expect(isValidBoardToken("deepintent")).toBe(true)
    expect(isValidBoardToken("my_company-123")).toBe(true)
    expect(isValidBoardToken("../embed")).toBe(false)
    expect(isValidBoardToken("foo/bar")).toBe(false)
    expect(isValidBoardToken("foo?bar=1")).toBe(false)
    expect(isValidBoardToken("")).toBe(false)
  })

  test("builds and validates only Greenhouse public API job endpoints", () => {
    expect(buildJobsListUrl("deepintent")).toBe("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs?content=true")
    expect(buildJobsListUrl("deepintent", false)).toBe("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs")
    expect(buildJobDetailUrl("deepintent", "6241731004")).toBe(
      "https://boards-api.greenhouse.io/v1/boards/deepintent/jobs/6241731004",
    )
    expect(isAllowedApiUrl("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs?content=true")).toBe(true)
    expect(isAllowedApiUrl("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs?foo=bar")).toBe(false)
    expect(isAllowedApiUrl("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs/6241731004")).toBe(true)
    expect(isAllowedApiUrl("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs/6241731004?content=true")).toBe(false)
    expect(isAllowedApiUrl("https://boards-api.greenhouse.io/embed/job_board")).toBe(false)
    expect(isAllowedApiUrl("http://boards-api.greenhouse.io/v1/boards/deepintent/jobs")).toBe(false)
    expect(isAllowedApiUrl("https://evil.example/v1/boards/deepintent/jobs")).toBe(false)
  })

  test("blocks redirects leaving the allowed Greenhouse API paths", () => {
    expect(() =>
      nextRedirectUrl("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs", "https://evil.example/steal"),
    ).toThrow()
    expect(() =>
      nextRedirectUrl("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs", "/embed/job_board"),
    ).toThrow()
    expect(
      nextRedirectUrl("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs", "/v1/boards/deepintent/jobs/123"),
    ).toBe("https://boards-api.greenhouse.io/v1/boards/deepintent/jobs/123")
  })
})

describe("parseJobRef", () => {
  test("parses job-boards, EU, and legacy boards URLs", () => {
    expect(parseJobRef("https://job-boards.greenhouse.io/deepintent/jobs/6241731004")).toEqual({
      boardToken: "deepintent",
      jobId: "6241731004",
    })
    expect(parseJobRef("https://job-boards.eu.greenhouse.io/acme/jobs/12345")).toEqual({
      boardToken: "acme",
      jobId: "12345",
    })
    expect(parseJobRef("https://boards.eu.greenhouse.io/acme/jobs/54321")).toEqual({
      boardToken: "acme",
      jobId: "54321",
    })
    expect(parseJobRef("https://boards.greenhouse.io/stripe/jobs/99999?gh_src=abc")).toEqual({
      boardToken: "stripe",
      jobId: "99999",
    })
    expect(parseJobRef("deepintent/6241731004")).toEqual({
      boardToken: "deepintent",
      jobId: "6241731004",
    })
    expect(parseJobRef("6241731004", "deepintent")).toEqual({
      boardToken: "deepintent",
      jobId: "6241731004",
    })
  })

  test("rejects non-Greenhouse URLs and bare IDs without company", () => {
    expect(() => parseJobRef("https://example.com/deepintent/jobs/123")).toThrow()
    expect(() => parseJobRef("6241731004")).toThrow()
  })
})

describe("HTML decoding and sanitization", () => {
  test("decodes entities in one pass without double-decoding", () => {
    expect(decodeEntitiesOnce("Java &amp; Spring &amp;lt;script&amp;gt;")).toBe("Java & Spring &lt;script&gt;")
  })

  test("strips soft hyphens and Unicode tag characters", () => {
    const tagPayload = String.fromCodePoint(0xe0041, 0xe0042)
    expect(stripControl(`Java\u00adBackend${tagPayload}`)).toBe("JavaBackend")
  })

  test("strips nested hidden subtrees and preserves prose comparisons", () => {
    const encoded =
      "&lt;div&gt;&lt;p&gt;Requires &lt; 2 years experience and &gt; 1 year preferred.&lt;/p&gt;" +
      "&lt;script&gt;alert(1)&lt;/script&gt;" +
      "&lt;div style=&quot;display:none&quot;&gt;outer &lt;div&gt;nested&lt;/div&gt; trailing hidden&lt;/div&gt;" +
      "&lt;ul&gt;&lt;li&gt;Pune, India&lt;/li&gt;&lt;/ul&gt;&lt;/div&gt;"
    const plain = htmlToPlainText(encoded)
    expect(plain).toContain("Requires < 2 years experience and > 1 year preferred.")
    expect(plain).toContain("- Pune, India")
    expect(plain).not.toContain("alert(1)")
    expect(plain).not.toContain("outer")
    expect(plain).not.toContain("nested")
    expect(plain).not.toContain("trailing hidden")
  })

  test("does not hide visible elements on unrelated attributes or partial aria-hidden values", () => {
    const html =
      '<div data-note="display:none">Visible note</div>' +
      '<p aria-hidden="trueish">Visible paragraph</p>' +
      '<span style="color:black;display:none !important">Hidden span</span>'
    const plain = htmlToPlainText(html)
    expect(plain).toContain("Visible note")
    expect(plain).toContain("Visible paragraph")
    expect(plain).not.toContain("Hidden span")
  })

  test("handles literal <script> strings inside a script body without swallowing trailing content", () => {
    const html = '<script>const s = "<script>fake";</script><p>Real engineering role</p>'
    const plain = htmlToPlainText(html)
    expect(plain).toBe("Real engineering role")
  })

  test("does not treat trailing /> on non-void tags as self-closing and decodes entity-escaped hidden attrs", () => {
    const html =
      '<div hidden/>hidden payload</div>' +
      '<script/>alert(1)</script>' +
      '<span style="display:&#110;one">encoded hidden</span>' +
      '<p>Visible role description</p>'
    const plain = htmlToPlainText(html)
    expect(plain).toBe("Visible role description")
  })

  test("handles many unmatched hidden tags in linear time", () => {
    const crafted = "<div hidden>".repeat(2000) + "hidden tail"
    const start = Date.now()
    const plain = htmlToPlainText(crafted)
    expect(plain).toBe("")
    expect(Date.now() - start).toBeLessThan(200)
  })
})

describe("CLI args and positional validation", () => {
  test("parses search flags and validates integers", () => {
    const parsed = parseArgs(["search", "-c", "deepintent", "-q", "Java", "-l", "Pune", "--jobage", "7", "-n", "5", "--format", "table"])
    expect(parsed.command).toBe("search")
    expect(parsed.flags.company).toBe("deepintent")
    expect(parsed.flags.query).toBe("Java")
    expect(parsed.flags.location).toBe("Pune")
    expect(parsed.flags.jobage).toBe(7)
    expect(parsed.flags.limit).toBe(5)
    expect(parsed.format).toBe("table")
    expect(() => parseArgs(["search", "-c", "deepintent", "--jobage", "0"])).toThrow(ArgError)
  })

  test("rejects extra positional arguments on search and detail", async () => {
    expect(await runCli(["search", "-c", "deepintent", "stray-arg"])).toBe(1)
    expect(await runCli(["detail", "deepintent/101", "extra-arg"])).toBe(1)
  })
})

describe("offline search and detail commands", () => {
  const sampleList = {
    jobs: [
      {
        id: 101,
        title: "Software Engineer\n(Java)",
        company_name: "DeepIntent",
        location: { name: "Pune, India" },
        departments: [{ id: 1, name: "Engineering" }],
        absolute_url: "https://job-boards.greenhouse.io/deepintent/jobs/101",
        first_published: "2026-12-20T10:00:00Z",
        updated_at: "2026-12-25T10:00:00Z",
        requisition_id: "IN-101",
      },
      {
        id: 102,
        title: "Software Engineer (Stale)",
        company_name: "DeepIntent",
        location: { name: "Pune, India" },
        departments: [{ id: 1, name: "Engineering" }],
        absolute_url: "http://job-boards.greenhouse.io/deepintent/jobs/102",
        first_published: "2026-10-01T10:00:00Z",
        updated_at: "2026-10-01T10:00:00Z",
        requisition_id: "IN-102",
      },
    ],
  }

  let requestedListUrl = ""
  const mockFetch: FetchLike = async (url) => {
    if (url.includes("/jobs?content=true")) {
      requestedListUrl = url
      return new Response(JSON.stringify(sampleList), { status: 200, headers: { "content-type": "application/json" } })
    }
    if (url.endsWith("/jobs/101")) {
      return new Response(
        JSON.stringify({
          id: 101,
          title: "Software Engineer",
          company_name: "DeepIntent",
          location: { name: "Pune, India" },
          absolute_url: "https://job-boards.greenhouse.io/deepintent/jobs/101",
          first_published: "2026-12-20T10:00:00Z",
          updated_at: "2026-12-25T10:00:00Z",
          departments: [{ id: 1, name: "Engineering" }],
          offices: [{ id: 2, name: "India", location: "Pune, India" }],
          content: "&lt;p&gt;Java &amp;amp; Spring Boot backend role.&lt;/p&gt;",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )
    }
    if (url.endsWith("/jobs/999")) {
      return new Response(JSON.stringify({ id: 999, title: "\u200b   " }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }
    return new Response("not found", { status: 404 })
  }

  test("filters by query, location, department, and jobageDays (excluding matching stale job) and accepts http URLs", async () => {
    let out = ""
    const code = await runSearch(
      {
        company: "deepintent",
        query: "Software",
        location: "Pune",
        department: "Engineering",
        jobageDays: 10,
        format: "json",
        fetchFn: mockFetch,
        nowMs: Date.parse("2026-12-27T00:00:00Z"),
      },
      (s) => {
        out += s
      },
    )
    expect(code).toBe(0)
    expect(requestedListUrl).toContain("?content=true")
    const parsed = JSON.parse(out)
    expect(parsed.totalOnBoard).toBe(2)
    expect(parsed.matched).toBe(1)
    expect(parsed.jobs[0].id).toBe("101")
    expect(parsed.jobs[0].title).toBe("Software Engineer (Java)")

    // Without jobageDays, the http:// stale fixture is included
    let outAll = ""
    await runSearch(
      {
        company: "deepintent",
        query: "Software",
        location: "Pune",
        format: "json",
        fetchFn: mockFetch,
      },
      (s) => {
        outAll += s
      },
    )
    expect(JSON.parse(outAll).matched).toBe(2)
  })

  test("keeps --query phrases within a single documented field (no cross-field or company match)", async () => {
    let outCross = ""
    await runSearch(
      { company: "deepintent", query: "(Java) Pune", format: "json", fetchFn: mockFetch },
      (s) => {
        outCross += s
      },
    )
    expect(JSON.parse(outCross).matched).toBe(0)

    let outCompany = ""
    await runSearch(
      { company: "deepintent", query: "DeepIntent", format: "json", fetchFn: mockFetch },
      (s) => {
        outCompany += s
      },
    )
    expect(JSON.parse(outCompany).matched).toBe(0)
  })

  test("fails with SEARCH_FAILED when 200 JSON omits the jobs array", async () => {
    const badFetch: FetchLike = async () =>
      new Response(JSON.stringify({ error: "unexpected" }), { status: 200, headers: { "content-type": "application/json" } })
    const code = await runSearch({ company: "deepintent", format: "json", fetchFn: badFetch }, () => {})
    expect(code).toBe(1)
  })

  test("renders job detail in plain text and fails when title is empty after sanitization", async () => {
    let out = ""
    const code = await runDetail(
      {
        ref: "https://job-boards.greenhouse.io/deepintent/jobs/101",
        format: "plain",
        fetchFn: mockFetch,
      },
      (s) => {
        out += s
      },
    )
    expect(code).toBe(0)
    expect(out).toContain("Title: Software Engineer")
    expect(out).toContain("Departments: Engineering")
    expect(out).toContain("Java & Spring Boot backend role.")

    let emptyOut = ""
    const badCode = await runDetail(
      { ref: "deepintent/999", format: "plain", fetchFn: mockFetch },
      (s) => {
        emptyOut += s
      },
    )
    expect(badCode).toBe(1)
    expect(emptyOut).toBe("")
  })
})
