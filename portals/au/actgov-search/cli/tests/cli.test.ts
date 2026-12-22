import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cutoffDate, isIct, matchesQuery, normalizeId, parseFeed, toIsoDate } from "../src/helpers"

const fixture = (name: string) => join(import.meta.dir, "fixtures", name)
const feed = await Bun.file(fixture("feed.xml")).text()
let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "actgov-test-"))
  // Serve saved pages for the two known URLs; any other request fails.
  writeFileSync(join(dir, "fetch.ts"), `
    globalThis.fetch = (async (input) => {
      const url = String(input);
      if (url === "https://www.jobs.act.gov.au/rss/subscribe?search_page_449671_submit_button=all")
        return new Response(Bun.file(${JSON.stringify(fixture("feed.xml"))}));
      if (url === "https://www.jobs.act.gov.au/jobs/city-and-environment/permanent/34253")
        return new Response(Bun.file(${JSON.stringify(fixture("detail.html"))}));
      if (url === "https://www.jobs.act.gov.au/jobs/digital-canberra/temporary/1") return new Response("", { status: 404 });
      throw new Error("Unexpected request " + url);
    }) as typeof fetch;
  `)
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function run(...args: string[]) {
  const proc = Bun.spawn(
    [process.execPath, "run", "--preload", join(dir, "fetch.ts"), join(import.meta.dir, "../src/cli.ts"), ...args],
    { stdout: "pipe", stderr: "pipe", env: { ...process.env, TMPDIR: dir, TEMP: dir, TMP: dir } },
  )
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { stdout, stderr, exitCode }
}

test("the feed gives the job's name, not its classification, as the title", () => {
  const jobs = parseFeed(feed)
  expect(jobs).toHaveLength(3)
  expect(jobs[1]).toEqual({
    id: "digital-canberra/temporary/73102",
    title: "Hardware Refresh Officer (Hybrid)",
    company: "ACT Government - Digital Canberra",
    location: "Canberra, ACT",
    date: "2026-12-16",
    url: "https://www.jobs.act.gov.au/jobs/digital-canberra/temporary/73102",
    classification: "Information Technology Officer Class 1",
    salary: "$84,284 - $95,083",
    employmentType: "Temporary with a Possibility of Permanency",
    deadline: "2026-12-23",
  })
  expect(jobs[2].salary).toBeNull()
})

test("query words must all match; short words match whole words only", () => {
  const [ground, hardware] = parseFeed(feed)
  expect(matchesQuery(hardware, "technology hardware")).toBe(true)
  expect(matchesQuery(hardware, "hardware nurse")).toBe(false)
  expect(matchesQuery(ground, "it")).toBe(false)
  expect(isIct(hardware)).toBe(true)
  expect(isIct(ground)).toBe(false)
})

test("dates keep Canberra's calendar day", () => {
  expect(toIsoDate("Tue, 22 Dec 2026 00:00:00 +1100")).toBe("2026-12-22")
  expect(toIsoDate("nonsense")).toBeNull()
  // 14:00 UTC on 22 December is already 23 December in Canberra.
  expect(cutoffDate(1, new Date("2026-12-22T14:00:00Z"))).toBe("2026-12-22")
})

test("ids come only from jobs.act.gov.au posting URLs", () => {
  expect(normalizeId("https://www.jobs.act.gov.au/jobs/a-b/temporary/12#12")).toBe("a-b/temporary/12")
  expect(normalizeId("https://jobs.act.gov.au.evil.io/jobs/a/b/1")).toBeNull()
  expect(normalizeId("../../etc")).toBeNull()
})

test("search --ict returns the IT job with the contract's fields", async () => {
  const { stdout, stderr, exitCode } = await run("search", "--ict")
  expect(stderr).toBe("")
  expect(exitCode).toBe(0)
  const { meta, results } = JSON.parse(stdout)
  expect(meta).toEqual({ count: 1, total: 1, page: 1 })
  expect(results[0].id).toBe("digital-canberra/temporary/73102")
})

test("detail reads the posting and drops hidden text", async () => {
  const { stdout, exitCode } = await run("detail", "city-and-environment/permanent/34253")
  expect(exitCode).toBe(0)
  const job = JSON.parse(stdout)
  expect(job.title).toBe("Sportsground Maintenance Officer")
  expect(job.company).toBe("ACT Government - City and Environment")
  expect(job.deadline).toBe("2027-01-12")
  expect(job.date).toBe("2026-12-22")
  expect(job.description).toContain("- Turf & grounds maintenance.\n")
  expect(job.description).toContain("How to Apply: Two A4 pages.")
  expect(job.description).not.toMatch(/HIDDEN|Documents|Footer|Apply Now/)
})

test("mistakes exit 1 with a JSON error on stderr", async () => {
  const cases: [string[], string][] = [
    [["search", "--bogus"], "BAD_ARG"],
    [["search", "--jobage", "0.5"], "BAD_ARG"],
    [["search", "-q", ""], "BAD_ARG"],
    [["detail"], "BAD_ARG"],
    [["detail", "https://example.com/jobs/a/b/1"], "BAD_ID"],
    [["detail", "digital-canberra/temporary/1"], "NOT_FOUND"],
    [["nope"], "BAD_CMD"],
  ]
  for (const [args, code] of cases) {
    const { stdout, stderr, exitCode } = await run(...args)
    expect(exitCode).toBe(1)
    expect(stdout).toBe("")
    expect(JSON.parse(stderr).code).toBe(code)
  }
})
