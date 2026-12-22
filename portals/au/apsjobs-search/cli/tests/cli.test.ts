import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseCategory, parseLevels, parseState } from "../src/filters"
import { blockText, cutoffDate, normalizeId, parseJob } from "../src/helpers"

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
        if (params.jobId === "a05OY00000SNk5FYAT") return new Response(Bun.file(${fixture("detail.json")}));
        return answer({ state: "ERROR", error: [{ message: "JOB_NOT_FOUND" }] });
      }
      if (method !== "retrieveJobListings") throw new Error("Unexpected method " + method);
      const filter = JSON.parse(params.filter);
      if (process.env.SHOW_FILTER) console.error(JSON.stringify(filter));
      switch (filter.searchString) {
        case "html": return new Response("<html>maintenance</html>");
        case "refused": return answer({ state: "ERROR", error: [{ message: "No thanks" }] });
        case "changed": return answer({ state: "SUCCESS", returnValue: { returnValue: { jobs: [] } } });
        case "unreadable": return answer({ state: "SUCCESS", returnValue: { returnValue: { jobListingCount: 1, jobListings: [{}] } } });
        case "none": return answer({ state: "SUCCESS", returnValue: { returnValue: { jobListingCount: 0, jobListings: [] } } });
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
  expect(meta).toEqual({ count: 5, total: 5, page: 1 })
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
    offset: 30,
    offsetIsLimit: false,
  })
})

test("--jobage drops older jobs and withholds the total, which the board counts without it", async () => {
  // Days since 1 July 2026: keeps the four listings from then on and drops the one from May.
  const days = Math.floor((Date.now() - Date.parse("2026-07-01T00:00:00Z")) / 86400000)
  const { meta, results } = JSON.parse((await run(["search", "--jobage", String(days)])).stdout)
  expect(meta).toEqual({ count: 4, total: null, page: 1 })
  expect(results.every((j: { date: string }) => j.date >= "2026-07-01")).toBe(true)
})

test("--limit caps results; table and plain render; no match is not an error", async () => {
  const [limited, table, plain, none] = await Promise.all([
    run(["search", "--limit", "2"]),
    run(["search", "--format", "table"]),
    run(["search", "--format", "plain"]),
    run(["search", "-q", "none"]),
  ])
  expect(JSON.parse(limited.stdout).meta).toEqual({ count: 2, total: 5, page: 1 })
  expect(table.stdout).toContain("a05OY00000S1IVpYAN")
  expect(plain.stdout).toContain("closes 2027-01-18")
  expect(none.exitCode).toBe(0)
  expect(JSON.parse(none.stdout)).toEqual({ meta: { count: 0, total: 0, page: 1 }, results: [] })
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
