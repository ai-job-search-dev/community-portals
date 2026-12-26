import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseCategory, parseLevels, parseState } from "../src/filters"
import { cutoffDate, isRestricted, normalizeId, parseDetail, parseJob, plainQuery } from "../src/helpers"
import { blockText, clean } from "../src/html"

const fixture = (name: string) => JSON.stringify(join(import.meta.dir, "fixtures", name))
let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "apsjobs-test-"))
  // Answers by method and query, and logs each filter sent to stderr. Nothing reaches the network.
  writeFileSync(join(dir, "fetch.ts"), `
    let calls = 0;
    const answer = (action) => new Response(JSON.stringify({ actions: [action] }));
    globalThis.fetch = (async (input, init) => {
      if (String(input) !== "https://www.apsjobs.gov.au/s/sfsites/aura?r=1&aura.ApexAction.execute=1") throw new Error("Unexpected request " + input);
      calls++;
      const { classname, method, params } = JSON.parse(init.body.get("message")).actions[0].params;
      if (classname !== "aps_jobSearchController") throw new Error("Unexpected class " + classname);
      if (method === "getJobDetails") {
        if (params.jobId === "a05OY00000MovedYAA") return new Response("no", { status: 404 });
        if (params.jobId === "a05OY00000SNk5FYAT") return new Response(Bun.file(${fixture("detail.json")}));
        return answer({ state: "ERROR", error: [{ message: "JOB_NOT_FOUND" }] });
      }
      if (method !== "retrieveJobListings") throw new Error("Unexpected method " + method);
      const filter = JSON.parse(params.filter);
      if (process.env.SHOW_FILTER) console.error(JSON.stringify(filter));
      // 100 jobs, newest first, one posted per day; the third has no posting date.
      if (filter.searchString === "many") {
        const jobListings = Array.from({ length: 100 }, (_, i) => ({
          jobId: "a05OY0000000" + String(i).padStart(3, "0") + "YAA",
          jobName: "Job " + i,
          jobPostedDate: i === 2 ? null : new Date(Date.now() - i * 86400000).toISOString(),
        })).slice(filter.offset, filter.offset + 15);
        return answer({ state: "SUCCESS", returnValue: { returnValue: { jobListingCount: 100, jobListings } } });
      }
      switch (filter.searchString) {
        case "html": return new Response("<html>maintenance</html>");
        case "refused": return answer({ state: "ERROR", error: [{ message: "No thanks" }] });
        case "changed": return answer({ state: "SUCCESS", returnValue: { returnValue: { jobs: [] } } });
        case "unreadable": return answer({ state: "SUCCESS", returnValue: { returnValue: { jobListingCount: 1, jobListings: [{}] } } });
        case "none": return answer({ state: "SUCCESS", returnValue: { returnValue: { jobListingCount: 0, jobListings: [] } } });
        case "moved": return new Response("no", { status: 404 });
        case "forbidden": return new Response("no", { status: 403 });
        case "busy": if (calls === 1) return new Response("slow down", { status: 429 });
      }
      return new Response(Bun.file(${fixture("search.json")}));
    }) as typeof fetch;
  `)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function run(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn(
    [process.execPath, "run", "--preload", join(dir, "fetch.ts"), join(import.meta.dir, "../src/cli.ts"), ...args],
    { stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } },
  )
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { stdout, stderr, exitCode }
}

test("search returns the contract's fields from a saved response", async () => {
  const { stdout, stderr, exitCode } = await run(["search", "-q", '"service desk"'])
  expect(stderr).toBe("")
  expect(exitCode).toBe(0)
  const { meta, results } = JSON.parse(stdout)
  expect(meta).toEqual({ count: 5, total: 5, page: 1, hasMore: false })
  expect(results[0]).toEqual({
    id: "a05OY00000S1IVpYAN",
    title: "APS Level 5 - Aged Care Applications Support Analyst",
    company: expect.any(String),
    location: "Brisbane QLD, Canberra ACT, Melbourne VIC, Sydney NSW",
    date: "2026-12-10",
    url: "https://www.apsjobs.gov.au/s/job-details?Id=a05OY00000S1IVpYAN",
    classification: "APS Level 5",
    salary: "$90,830 - $98,228",
    employmentType: "Full-Time, Ongoing; Non-Ongoing",
    category: expect.any(String),
    deadline: "2027-01-18",
    vacancyNumber: expect.stringMatching(/^VN-\d+$/),
    initiatives: "RecruitAbility",
  })
  // Missing values are null, never omitted.
  expect(results[3].salary).toBeNull()
})

test("search sends every filter in the board's own values", async () => {
  const { stderr } = await run(
    ["search", "-q", "analyst", "-l", "act", "--category", "ict", "--level", "aps4,EL 1", "--page", "3"],
    { SHOW_FILTER: "1" },
  )
  expect(JSON.parse(stderr)).toEqual({
    searchString: "analyst",
    state: ["ACT"],
    category: ["Info/Comm Tech (ICT)"],
    classification: ["APS Level 4", "Executive Level 1"],
    offset: 90,
    offsetIsLimit: false,
  })
})

test("--jobage drops older jobs and withholds the total, which the board counts without it", async () => {
  // Days since 1 July 2026: keeps the four listings from then on and drops the one from May.
  const days = Math.floor((Date.now() - Date.parse("2026-07-01T00:00:00Z")) / 86400000)
  const { meta, results } = JSON.parse((await run(["search", "--jobage", String(days)])).stdout)
  expect(meta).toEqual({ count: 4, total: null, page: 1, hasMore: false })
  expect(results.every((j: { date: string }) => j.date >= "2026-07-01")).toBe(true)
})

test("--limit caps results; table and plain render; no match is not an error", async () => {
  const [limited, table, plain, none] = await Promise.all([
    run(["search", "--limit", "2"]),
    run(["search", "--format", "table"]),
    run(["search", "--format", "plain"]),
    run(["search", "-q", "none"]),
  ])
  expect(JSON.parse(limited.stdout).meta).toEqual({ count: 2, total: 5, page: 1, hasMore: true })
  expect(table.stdout).toContain("a05OY00000S1IVpYAN")
  expect(plain.stdout).toContain("closes 2027-01-18")
  expect(none.exitCode).toBe(0)
  expect(JSON.parse(none.stdout)).toEqual({ meta: { count: 0, total: 0, page: 1, hasMore: false }, results: [] })
})

test("a page is gathered 15 rows at a time, only as far as needed", async () => {
  const search = async (...args: string[]) => {
    const { stdout, stderr } = await run(["search", "-q", "many", ...args], { SHOW_FILTER: "1" })
    const { meta, results } = JSON.parse(stdout)
    return { meta, titles: results.map((j: { title: string }) => j.title), requests: stderr.trim().split("\n").length }
  }
  const [limited, full, last, aged, table] = await Promise.all([
    search("--limit", "20"),
    search(),
    search("--page", "3"),
    search("--jobage", "20"),
    run(["search", "-q", "many", "--limit", "20", "--format", "table"]),
  ])
  expect(limited).toMatchObject({ meta: { count: 20, hasMore: true }, requests: 2 })
  expect(full).toMatchObject({ meta: { count: 45, hasMore: true }, requests: 3 })
  expect(last).toMatchObject({ meta: { count: 10, hasMore: false }, requests: 1 })
  expect(last.titles[0]).toBe("Job 90")
  // Stops at the cutoff in the second request. The undated job is dropped and does not end the search.
  expect(aged).toMatchObject({ meta: { total: null, hasMore: false }, requests: 2 })
  expect(aged.titles).not.toContain("Job 2")
  expect(aged.titles).toContain("Job 19")
  expect(aged.titles).not.toContain("Job 22")
  expect(table.stdout).toContain("Raise --limit")
})

test("a 429 is retried", async () => {
  const { stdout, exitCode } = await run(["search", "-q", "busy"])
  expect(exitCode).toBe(0)
  expect(JSON.parse(stdout).meta.count).toBe(5)
})

test("detail reads the posting from an id or link and drops hidden text", async () => {
  const link = "https://www.apsjobs.gov.au/s/job-details?title=director&Id=a05OY00000SNk5FYAT"
  const [byId, byLink, plain] = await Promise.all([
    run(["detail", "a05OY00000SNk5FYAT"]),
    run(["detail", link]),
    run(["detail", "a05OY00000SNk5FYAT", "--format", "plain"]),
  ])
  expect(byId.exitCode).toBe(0)
  expect(byLink.stdout).toBe(byId.stdout)
  const job = JSON.parse(byId.stdout)
  expect(job.title).toBe("Director")
  expect(job.deadline).toBe("2027-01-24")
  expect(job.contact).toBe("Example Person, 02 5550 0000")
  expect(job.applyUrl).toBe("https://www.agriculture.gov.au/about/jobs/apply")
  expect(job.description).toStartWith("About the role\n\nAbout us\nGrants & policy work.")
  expect(job.description).toContain("Duties\n\n- Lead a team.")
  expect(job.description).not.toContain("HIDDEN")
  expect(plain.stdout).toContain("- Advise the Minister.")
})

test("limits on who may apply and loosely written apply links survive", () => {
  const job = (extra: object) => parseDetail({ jobId: "a05OY00000SNk5FYAT", jobName: "Cook", ...extra })!
  const identified = job({ positionInitiatives: "Identified Indigenous Position;RecruitAbility" })
  expect(identified.initiatives).toBe("Identified Indigenous Position; RecruitAbility")
  expect(isRestricted(identified)).toBe(true)
  expect(isRestricted(job({ positionInitiatives: "RecruitAbility" }))).toBe(false)
  expect(job({ applicationURL: "www.asd.gov.au/careers" }).applyUrl).toBe("https://www.asd.gov.au/careers")
  expect(job({ applicationURL: "jobs@example.gov.au" }).applyUrl).toBe("mailto:jobs@example.gov.au")
  expect(job({ applicationURL: "javascript:alert(1)" }).applyUrl).toBeNull()
  expect(job({ applicationURL: "See the advertisement" }).applyUrl).toBeNull()
})

test("joining punctuation the board trips over becomes a space", () => {
  expect(plainQuery("data-analyst")).toBe("data analyst")
  expect(plainQuery("policy & research")).toBe("policy research")
  expect(plainQuery('"data-analyst" VN-0775466 R&D')).toBe('"data-analyst" VN-0775466 R&D')
})

test("ids come only from APSJobs job links", () => {
  expect(normalizeId("https://apsjobs.gov.au/s/job-details?Id=a05OY00000SNk5FYAT")).toBe("a05OY00000SNk5FYAT")
  expect(normalizeId("https://apsjobs.gov.au.evil.io/s/job-details?Id=a05OY00000SNk5FYAT")).toBeNull()
  expect(normalizeId("https://www.apsjobs.gov.au/s/log-in?Id=a05OY00000SNk5FYAT")).toBeNull()
  expect(normalizeId("VN-0775466")).toBeNull()
})

test("filters accept short forms and refuse ambiguity", () => {
  expect(parseState("Northern Territory")).toBe("NT")
  expect(() => parseState("Canberra")).toThrow("Put a city in --query")
  expect(parseCategory("Data")).toBe("Data")
  expect(() => parseCategory("management")).toThrow("several categories")
  expect(() => parseCategory("plumbing")).toThrow("no category")
  expect(parseLevels("aps6")).toEqual(["APS Level 6"])
  expect(() => parseLevels("aps9")).toThrow("--level takes")
})

test("text and dates are cleaned; an unreadable entry is skipped", () => {
  expect(blockText("<p>One&nbsp;two</p><ul><li>Three</li></ul>")).toBe("One two\n\n- Three")
  expect(parseJob({ jobId: "a05OY00000SNk5FYAT" })).toBeNull()
  // 14:00 UTC on 22 December is already 23 December in Canberra.
  expect(cutoffDate(1, new Date("2026-12-22T14:00:00Z"))).toBe("2026-12-22")
  // Late evening after daylight saving ended, and just past midnight after it began.
  expect(cutoffDate(14, new Date("2027-04-17T13:30:00Z"))).toBe("2027-04-03")
  expect(cutoffDate(7, new Date("2026-10-09T13:30:00Z"))).toBe("2026-10-03")
  expect(cutoffDate(999999) < "2000-01-01").toBe(true)
})

test("text survives as a reader sees it", () => {
  expect(clean("It&rsquo;s 5 &ndash; 6, don&#146;t, caf&eacute;")).toBe("It\u2019s 5 \u2013 6, don\u2019t, caf\u00e9")
  expect(clean("Salary < 100k and > 50k, or <$90k>, a<=b")).toBe("Salary < 100k and > 50k, or <$90k>, a<=b")
  expect(clean("9&colon;30 &alpha; &Eacute;cole &frac12; &AMP; &unknown;")).toBe("9:30 \u03b1 \u00c9cole \u00bd & &unknown;")
  expect(clean("<textarea>One &amp; <b>two</b></textarea>three")).toBe("One & <b>two</b> three")
  expect(clean("<dialog open>Seen</dialog><details><summary>More</summary>Text</details>")).toBe("Seen More Text")
  expect(clean('<p title="a > b">See <b>n</b>ow</p>')).toBe("See now")
  for (const style of ["opacity:0.9", "font-size:0.9em", "font-size:10px", "display:block"]) expect(clean(`<p style="${style}">Seen</p>`)).toBe("Seen")
  expect(clean("<div hidden><div>X</div><br><b>X</b></div>Seen")).toBe("Seen")
})

test("text hidden from readers never gets through", () => {
  const hidden = [
    "<p hidden>X</p>", "<p/hidden>X</p>", "<p a=''hidden>X</p>", "<P HIDDEN=until-found>X</P>", '<o:p style="display:none">X</o:p>', "<p style=display:none>X</p>",
    '<p style="display&#58;none">X</p>', '<p style="display&#58none">X</p>', '<p style="display&colon;none">X</p>',
    '<p style="display:/**/none">X</p>', '<p style="display:no\\6e e">X</p>', '<p style="d\\isplay:none">X</p>',
    '<p style="visibility:collapse">X</p>', '<p style="opacity:.0">X</p>', '<p style="font-size:0px">X</p>',
    "<dialog>X</dialog>", "<div popover>X</div>", "<textarea hidden>X</textarea>", "<div hidden><textarea>X</textarea></div>",
    "<noscript>X</noscript>", "<iframe>X</iframe>", "<noembed>X</noembed>", "<noframes>X</noframes>", "<title>X</title>", "<template>X</template>",
    "<script>'</p>'X</script >", "<!-- > X -->", "<!-- X", "<!X>", "</ X>", "<p title='X", "<svg><desc>X</desc></svg>",
    // Close tags a browser ignores or repairs must not end the hidden part early.
    "<div hidden><table><tr><td></div>X</td></tr></table></div>",
    "<div hidden><span title='</div>'>X</span></div>",
    "<div hidden><!-- </div> -->X</div>",
    "<div hidden><p></div>X",
    "<svg><style><!--</style></svg>X-->",
  ]
  for (const html of hidden) expect([html, clean(`Seen ${html}`)]).toEqual([html, "Seen"])
})

test("hostile markup is read in linear time", () => {
  const started = performance.now()
  for (const part of ["<a \"'", "<p ", "<p hidden>", "<!--", "<", "</", "<p style='&#"]) blockText(part.repeat(50000))
  expect(performance.now() - started).toBeLessThan(5000)
})

test("mistakes and board failures exit 1 with a JSON error on stderr", async () => {
  const cases: [string[], string][] = [
    [["search", "--bogus"], "BAD_ARG"],
    [["search", "--jobage", "0.5"], "BAD_ARG"],
    [["search", "-q", "a"], "BAD_ARG"],
    [["search", "-q", "one", "-q", "two"], "BAD_ARG"],
    [["search", "-l", "Canberra"], "BAD_ARG"],
    [["search", "--format", "xml"], "BAD_ARG"],
    [["search", "-q", "html"], "PARSE_FAILED"],
    [["search", "-q", "changed"], "PARSE_FAILED"],
    [["search", "-q", "unreadable"], "PARSE_FAILED"],
    [["search", "-q", "refused"], "BOARD_ERROR"],
    [["search", "-q", "forbidden"], "REQUEST_FAILED"],
    [["search", "-q", "moved"], "REQUEST_FAILED"],
    [["detail", "a05OY00000MovedYAA"], "REQUEST_FAILED"],
    [["detail"], "BAD_ARG"],
    [["detail", "https://example.com/?Id=a05OY00000SNk5FYAT"], "BAD_ID"],
    [["detail", "a05OY00000ZZZZZYAA"], "NOT_FOUND"],
    [["nope"], "BAD_CMD"],
  ]
  await Promise.all(
    cases.map(async ([args, code]) => {
      const { stdout, stderr, exitCode } = await run(args)
      expect(exitCode).toBe(1)
      expect(stdout).toBe("")
      expect(JSON.parse(stderr).code).toBe(code)
    }),
  )
})

test("no command prints the usage and a JSON error", async () => {
  const { stdout, stderr, exitCode } = await run([])
  expect(exitCode).toBe(1)
  expect(stdout).toContain("USAGE")
  expect(JSON.parse(stderr).code).toBe("BAD_CMD")
})
