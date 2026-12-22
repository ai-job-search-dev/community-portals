import { expect, test, describe } from "bun:test"
import { runCLI, parseJSON } from "./helpers"

interface SearchResponse {
  meta: { count: number; page: number }
  results: Array<{
    id: string; title: string; company: string | null
    location: string | null; date: string | null; url: string
  }>
}

// Hits the real site, so it is skipped unless PORTAL_LIVE_TESTS=1: a portal
// outage must not fail CI.  PORTAL_LIVE_TESTS=1 bun test
describe.skipIf(process.env.PORTAL_LIVE_TESTS !== "1")("reed-search live smoke", () => {
  test("search returns real, contract-shaped results", async () => {
    const res = await runCLI(["search", "-q", "data scientist", "-l", "London", "--limit", "5"])
    expect(res.exitCode).toBe(0)
    const data = parseJSON<SearchResponse>(res)
    expect(data.results.length).toBeGreaterThan(0)
    for (const job of data.results) {
      expect(job.id).toBeTruthy()
      expect(job.title).toBeTruthy()
      expect(job.url).toStartWith("http")
      expect(job.url).toContain("reed.co.uk")
      for (const k of ["company", "location", "date"]) expect(k in job).toBe(true)
    }
  })

  test("result ids are unique within a page", async () => {
    const data = parseJSON<SearchResponse>(await runCLI(["search", "-q", "data scientist", "-l", "London", "--limit", "30"]))
    const ids = data.results.map((j) => j.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test("short fields carry no undecoded HTML entities", async () => {
    const data = parseJSON<SearchResponse>(await runCLI(["search", "-q", "data scientist", "-l", "London", "--limit", "25"]))
    for (const job of data.results) {
      for (const v of [job.title, job.company, job.location]) {
        if (typeof v === "string") expect(v).not.toMatch(/&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/)
      }
    }
  })

  test("dates parse to ISO or are explicitly null", async () => {
    const data = parseJSON<SearchResponse>(await runCLI(["search", "-q", "data scientist", "-l", "London", "--limit", "25"]))
    for (const job of data.results) {
      if (job.date !== null) {
        expect(Number.isNaN(Date.parse(job.date))).toBe(false)
        // A posting is never in the future.
        expect(Date.parse(job.date)).toBeLessThanOrEqual(Date.now() + 86400000)
      }
    }
  })

  test("detail returns a readable posting", async () => {
    const list = parseJSON<SearchResponse>(await runCLI(["search", "-q", "data scientist", "-l", "London", "--limit", "1"]))
    const res = await runCLI(["detail", list.results[0]!.id, "--format", "plain"])
    expect(res.exitCode).toBe(0)
    expect(res.stdout).not.toContain("<p>")
    expect(res.stdout.length).toBeGreaterThan(100)
  })
})

describe("reed-search flag validation", () => {
  test("unknown flag exits 1 with a JSON error on stderr", async () => {
    const res = await runCLI(["search", "--bogus", "x"])
    expect(res.exitCode).toBe(1)
    expect(res.stdout).toBe("")
    expect(JSON.parse(res.stderr).code).toBe("UNKNOWN_FLAG")
  })

  test("detail without an id exits 1", async () => {
    const res = await runCLI(["detail"])
    expect(res.exitCode).toBe(1)
    expect(JSON.parse(res.stderr).code).toBe("INVALID_ARGUMENT")
  })

  test("bad --format is rejected", async () => {
    const res = await runCLI(["search", "--format", "xml"])
    expect(res.exitCode).toBe(1)
    expect(JSON.parse(res.stderr).code).toBe("INVALID_ARGUMENT")
  })

  test("unknown command exits 1", async () => {
    const res = await runCLI(["frobnicate"])
    expect(res.exitCode).toBe(1)
    expect(JSON.parse(res.stderr).code).toBe("UNKNOWN_COMMAND")
  })
})
