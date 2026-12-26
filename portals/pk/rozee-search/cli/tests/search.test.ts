import { describe, expect, test } from "bun:test"
import { parseJSON, runCLI } from "./helpers"

// Hits the real site, so it is skipped unless PORTAL_LIVE_TESTS=1: a portal
// outage must not fail CI.  PORTAL_LIVE_TESTS=1 bun test
describe.skipIf(process.env.PORTAL_LIVE_TESTS !== "1")("rozee-search live smoke", () => {
  test("search and detail return real postings", async () => {
    const data = parseJSON<{ results: Array<{ id: string; title: string; url: string }> }>(
      await runCLI(["search", "-q", "python", "-l", "Karachi", "--limit", "3"]),
    )
    expect(data.results.length).toBeGreaterThan(0)
    for (const j of data.results) {
      expect(j.title).toBeTruthy()
      expect(j.url).toStartWith("https://www.rozee.pk/")
    }
    const res = await runCLI(["detail", data.results[0]!.url, "--format", "plain"])
    expect(res.exitCode).toBe(0)
    expect(res.stdout.length).toBeGreaterThan(100)
  })
})
