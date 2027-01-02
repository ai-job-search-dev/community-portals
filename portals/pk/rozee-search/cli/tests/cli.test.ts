import { describe, expect, test } from "bun:test"
import { join } from "path"
import { parseJSON, runCLI, runCLIMocked } from "./helpers"

const FIXTURE = join(import.meta.dir, "fixtures/search-python.html")

describe("search (mocked network)", () => {
  test("returns the fixture's jobs in contract shape", async () => {
    const res = await runCLIMocked(["search", "-q", "python"], FIXTURE)
    const data = parseJSON<{ meta: { count: number; page: number; total: number }; results: Array<Record<string, unknown>> }>(res)
    expect(data.meta).toEqual({ count: 4, page: 1, total: 212 })
    expect(data.results[0]).toMatchObject({
      id: "2012620",
      title: "Senior Backend Developer (Python, Laravel, Mcp)",
      url: "https://www.rozee.pk/5-point-12-limited-senior-backend-developer-python-laravel-mcp-jobs-2012620",
    })
    expect(res.requests).toEqual(["https://www.rozee.pk/job/jsearch/q/python"])
  })

  test("--location, --page and --limit shape the request and output", async () => {
    const res = await runCLIMocked(["search", "-q", "python", "-l", "Karachi", "--page", "2", "--limit", "2"], FIXTURE)
    expect(parseJSON<{ results: unknown[] }>(res).results.length).toBe(2)
    expect(res.requests).toEqual(["https://www.rozee.pk/job/jsearch/q/python/fc/1184/fpn/20"])
  })

  test("table format renders", async () => {
    const res = await runCLIMocked(["search", "-q", "python", "--format", "table"], FIXTURE)
    expect(res.exitCode).toBe(0)
    expect(res.stdout).toStartWith("DATE")
    expect(res.stdout).toContain("5 Point 12 Limited")
  })
})

describe("detail (mocked network)", () => {
  test("finds a posting by url via a search of its permalink words", async () => {
    const res = await runCLIMocked(["detail", "https://www.rozee.pk/python-api-intern-jobs-2013832"], FIXTURE)
    const job = parseJSON<Record<string, unknown>>(res)
    expect(job.id).toBe("2013832")
    expect(typeof job.description).toBe("string")
    expect(res.requests).toEqual(["https://www.rozee.pk/job/jsearch/q/python%20api%20intern"])
  })

  test("a posting not in the results is NOT_FOUND", async () => {
    const res = await runCLIMocked(["detail", "gone-role-jobs-999"], FIXTURE)
    expect(res.exitCode).toBe(1)
    expect(JSON.parse(res.stderr).code).toBe("NOT_FOUND")
  })
})

describe("argument errors (no network)", () => {
  const cases: Array<[string[], string]> = [
    [["search"], "MISSING_QUERY"],
    [["search", "-q", "python", "--bogus", "1"], "UNKNOWN_FLAG"],
    [["search", "-q", "python", "-l", "Atlantis"], "INVALID_ARGUMENT"],
    [["search", "-q", "python", "--limit", "50"], "INVALID_ARGUMENT"],
    [["search", "-q", "python", "--format", "xml"], "INVALID_ARGUMENT"],
    [["detail", "2013832"], "BAD_ID"],
    [["detail"], "INVALID_ARGUMENT"],
    [["frobnicate"], "UNKNOWN_COMMAND"],
  ]
  for (const [args, code] of cases) {
    test(`${args.join(" ")} -> ${code}`, async () => {
      const res = await runCLIMocked(args, "/nonexistent")
      expect(res.exitCode).toBe(1)
      expect(res.stdout).toBe("")
      expect(JSON.parse(res.stderr).code).toBe(code)
      expect(res.requests).toEqual([])
    })
  }

  test("--help exits 0", async () => {
    const res = await runCLI(["--help"])
    expect(res.exitCode).toBe(0)
    expect(res.stdout).toContain("rozee-cli")
  })
})
