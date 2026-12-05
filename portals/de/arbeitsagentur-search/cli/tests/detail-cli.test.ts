import { describe, expect, test } from "bun:test"
import { detailPath, parseJSON, runWithApi } from "./helpers"

const PTA = "10001-1004076906-S"
const EXT = "13644-313923-S"

describe("detail against captured responses", () => {
  test("requests the base64 reference path and keeps Markdown paragraph and list breaks", async () => {
    const { result, requests } = await runWithApi(["detail", PTA], { [detailPath(PTA)]: { file: "detail-pta-excerpt.json" } })
    const job = parseJSON<Record<string, unknown>>(result)
    expect(requests.map((u) => u.pathname)).toEqual([detailPath(PTA)])
    expect(job).toMatchObject({
      id: PTA,
      title: "Data Engineer (m/w/d) Data Platforms & AI",
      company: "PTA GmbH",
      contract: "permanent",
      salaryMin: 65000,
      salaryMax: 88000,
      externalUrl: null,
    })
    const description = String(job.description)
    expect(description).toStartWith("# Data Engineer (m/w/d) Data Platforms & AI\n\n## Hybrid")
    expect(description).toContain("### Ihre Aufgaben\n\n- **Kunden beraten:**")
    expect(description).toContain("\n- **Datenplattformen bauen:**")
  })

  test("plain output shows the facts block and the description", async () => {
    const { result } = await runWithApi(["detail", PTA, "--format", "plain"], { [detailPath(PTA)]: { file: "detail-pta-excerpt.json" } })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("Contract: permanent")
    expect(result.stdout).toContain("Salary (as stated by the employer): 65.000 € - 88.000 €")
    expect(result.stdout).toContain(`URL: https://www.arbeitsagentur.de/jobsuche/jobdetail/${PTA}`)
    // Blank lines separate header, facts, description and URL.
    const lines = result.stdout.split("\n")
    expect(lines[2]).toBe("")
    expect(lines[lines.length - 2]).toBe("")
    expect(lines[lines.length - 1]).toStartWith("URL: ")
  })

  test("a partner-board posting names the partner link and never fetches it", async () => {
    const { result, requests } = await runWithApi(["detail", EXT, "--format", "plain"], { [detailPath(EXT)]: { file: "detail-external.json" } })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("the full posting is at https://www.get-in-it.de/")
    expect(result.stdout).toContain("(not fetched by this CLI)")
    expect(requests).toHaveLength(1)
  })

  test("a BA job-detail page URL is accepted as input", async () => {
    const { result } = await runWithApi(
      ["detail", `https://www.arbeitsagentur.de/jobsuche/jobdetail/${PTA}`],
      { [detailPath(PTA)]: { file: "detail-pta-excerpt.json" } },
    )
    expect(parseJSON<{ id: string }>(result).id).toBe(PTA)
  })

  test("404 is NOT_FOUND on stderr with exit 1", async () => {
    const { result } = await runWithApi(["detail", "99999-0000000000-S"], { [detailPath("99999-0000000000-S")]: { status: 404 } })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe("")
    expect(JSON.parse(result.stderr).code).toBe("NOT_FOUND")
  })

  test("a redirect is reported, never followed", async () => {
    const { result, requests } = await runWithApi(["detail", PTA], {
      [detailPath(PTA)]: { status: 302, headers: { Location: "https://evil.example/steal" } },
    })
    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stderr)).toMatchObject({ code: "DETAIL_FAILED" })
    expect(JSON.parse(result.stderr).error).toContain("redirect")
    expect(requests).toHaveLength(1)
  })
})
