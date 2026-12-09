import { describe, expect, test } from "bun:test"
import { SEARCH_PATH, parseJSON, runWithApi } from "./helpers"

const search = (args: string[], file = "search-hamburg.json") =>
  runWithApi(["search", ...args], { [SEARCH_PATH]: { file } })

interface SearchOut {
  meta: {
    count: number
    page: number
    pageSize: number
    total: number | null
    fetchedBeforeAgeFilter?: number
    undatedDropped?: number
    exhaustive?: boolean
  }
  results: Array<Record<string, unknown>>
}

describe("search against a captured response", () => {
  test("json output carries the contract fields and the BA's total", async () => {
    const { result, requests } = await search(["-q", "Data Engineer", "-l", "Hamburg"])
    const out = parseJSON<SearchOut>(result)
    expect(out.meta).toEqual({ count: 4, page: 1, pageSize: 25, total: 94 })
    for (const job of out.results) {
      for (const key of ["id", "title", "company", "location", "date", "url"]) expect(job).toHaveProperty(key)
    }
    expect(out.results[0]).toMatchObject({
      id: "10001-1003552327-S",
      title: "Data Engineer (m/w/d)",
      company: "ADS Allg Deutsche Steuerberatung mbH",
      location: "22297 Hamburg",
      url: "https://www.arbeitsagentur.de/jobsuche/jobdetail/10001-1003552327-S",
      contract: "permanent",
      externalUrl: null,
    })
    expect(requests).toHaveLength(1)
    expect(requests[0].searchParams.get("was")).toBe("Data Engineer")
    expect(requests[0].searchParams.get("wo")).toBe("Hamburg")
    expect(requests[0].searchParams.get("page")).toBe("1")
    expect(requests[0].searchParams.get("size")).toBe("25")
  })

  test("partner-board postings keep their external link; salary ranges become numbers", async () => {
    const out = parseJSON<SearchOut>((await search(["-q", "Data Engineer"])).result)
    const ext = out.results.find((j) => j.id === "13644-313923-S")!
    expect(String(ext.externalUrl)).toStartWith("https://www.get-in-it.de/")
    const paid = out.results.find((j) => j.id === "10001-1004076906-S")!
    expect(paid.salaryMin).toBe(65000)
    expect(paid.salaryMax).toBe(88000)
  })

  test("a reference number with a doubled hyphen survives the round trip", async () => {
    const out = parseJSON<SearchOut>((await search(["-q", "Data Engineer"])).result)
    expect(out.results.map((j) => j.id)).toContain("12951-42498840-1da2-4bfa--S")
  })

  test("--limit caps results client-side without changing the request", async () => {
    const { result, requests } = await search(["-q", "Data Engineer", "--limit", "2"])
    const out = parseJSON<SearchOut>(result)
    expect(out.results).toHaveLength(2)
    expect(requests[0].searchParams.get("size")).toBe("25")
  })

  test("table and plain formats render the captured postings", async () => {
    const table = (await search(["-q", "Data Engineer", "--format", "table"])).result
    expect(table.exitCode).toBe(0)
    expect(table.stdout).toContain("10001-1003552327-S")
    expect(table.stdout.split("\n")[0]).toStartWith("ID")
    const plain = (await search(["-q", "Data Engineer", "--format", "plain"])).result
    expect(plain.exitCode).toBe(0)
    expect(plain.stdout).toContain("partner board: https://www.get-in-it.de/")
    expect(plain.stdout).toContain("65.000 € - 88.000 €")
  })

  test("filters map to the API's own parameters", async () => {
    const { requests } = await search([
      "-q", "Pflegefachkraft", "-l", "80331", "-r", "30", "--worktime", "part",
      "--type", "apprenticeship", "--no-temp-agency", "--page", "3",
    ])
    const p = requests[0].searchParams
    expect(p.get("umkreis")).toBe("30")
    expect(p.get("arbeitszeit")).toBe("tz")
    expect(p.get("angebotsart")).toBe("4")
    expect(p.get("zeitarbeit")).toBe("false")
    expect(p.get("page")).toBe("3")
  })

  test("--no-temp-agency never swallows the flag after it", async () => {
    const { result, requests } = await search(["--no-temp-agency", "-q", "Koch"])
    expect(result.exitCode).toBe(0)
    expect(requests[0].searchParams.get("was")).toBe("Koch")
  })

  test("--jobage rounds up to an API bucket (the API silently ignores other values)", async () => {
    const cases: Array<[string, string | null]> = [["0", "0"], ["1", "1"], ["3", "7"], ["14", "14"], ["20", "28"], ["60", null]]
    for (const [days, bucket] of cases) {
      const { requests } = await search(["-q", "Data Engineer", "--jobage", days])
      expect(requests[0].searchParams.get("veroeffentlichtseit")).toBe(bucket)
    }
  })

  test("the table never cuts a reference number, so it can be passed to detail", async () => {
    const table = (await search(["-q", "Data Engineer", "--format", "table"])).result
    expect(table.stdout).toContain("12951-42498840-1da2-4bfa--S ")
  })

  test("--jobage on an exact API bucket is one request with the BA's own total", async () => {
    const { result, requests } = await search(["-q", "Data Engineer", "--jobage", "7"])
    const out = parseJSON<SearchOut>(result)
    expect(requests).toHaveLength(1)
    expect(out.meta).toEqual({ count: 4, page: 1, pageSize: 25, total: 94 })
  })

  test("--jobage between buckets reads on until the page is full, drops undated postings", async () => {
    // 3 API pages: 10 fresh + 15 old, 10 fresh + 14 old + 1 undated, 3 fresh + 2 old (last page).
    const pages = [
      apiPage([...fresh(10, "a"), ...old(15, "a")], 55),
      apiPage([...fresh(10, "b"), ...old(14, "b"), posting("b-undated", null)], 55),
      apiPage([...fresh(3, "c"), ...old(2, "c")], 55),
    ]
    const { result, requests } = await runWithApi(["search", "-q", "Koch", "--jobage", "3"], { [SEARCH_PATH]: { pages } })
    const out = parseJSON<SearchOut>(result)
    expect(requests.map((r) => r.searchParams.get("page"))).toEqual(["1", "2", "3"])
    expect(requests.every((r) => r.searchParams.get("veroeffentlichtseit") === "7")).toBe(true)
    expect(out.meta).toEqual({
      count: 23, page: 1, pageSize: 25, total: 23,
      fetchedBeforeAgeFilter: 55, undatedDropped: 1, exhaustive: true,
    })
    expect(out.results.some((j) => j.id === "b-undated")).toBe(false)
  })

  test("--jobage stops after MAX_SCAN_PAGES and leaves total unknown", async () => {
    const { result, requests } = await runWithApi(["search", "-q", "Koch", "--jobage", "60"], {
      [SEARCH_PATH]: { pages: [apiPage([...fresh(2, "x"), ...old(23, "x", 90)], 5000)] },
    })
    const out = parseJSON<SearchOut>(result)
    expect(requests).toHaveLength(4)
    expect(requests[0].searchParams.get("veroeffentlichtseit")).toBeNull()
    expect(out.meta.total).toBeNull()
    expect(out.meta.exhaustive).toBe(false)
    expect(out.meta.fetchedBeforeAgeFilter).toBe(100)
  })

  test("--jobage --page 2 counts trimmed pages", async () => {
    const pages = [apiPage(fresh(25, "p1"), 75), apiPage(fresh(25, "p2"), 75), apiPage(fresh(25, "p3"), 75)]
    const { result, requests } = await runWithApi(["search", "-q", "Koch", "--jobage", "3", "--page", "2"], {
      [SEARCH_PATH]: { pages },
    })
    const out = parseJSON<SearchOut>(result)
    expect(requests).toHaveLength(2)
    expect(out.results[0].id).toBe("p2-0")
    expect(out.meta.total).toBeNull()
  })

  test("an unrecognised location is an error, not an empty result", async () => {
    const { result } = await runWithApi(["search", "-q", "Koch", "-l", "Xyzqwv"], {
      [SEARCH_PATH]: { json: { maxErgebnisse: 0, page: 1, size: 25, woOutput: { suchmodus: "UNGUELTIG" } } },
    })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe("")
    expect(JSON.parse(result.stderr).code).toBe("LOCATION_NOT_FOUND")
  })

  test("one malformed entry does not break the others", async () => {
    const { result } = await runWithApi(["search", "-q", "x"], {
      [SEARCH_PATH]: {
        json: {
          maxErgebnisse: 3,
          ergebnisliste: [null, { stellenangebotsTitel: "no id" }, { referenznummer: "10001-1-S", stellenangebotsTitel: "Koch (m/w/d)", stellenlokationen: "garbage" }],
        },
      },
    })
    const out = parseJSON<SearchOut>(result)
    expect(out.results).toHaveLength(1)
    expect(out.results[0]).toMatchObject({ id: "10001-1-S", title: "Koch (m/w/d)", company: null, location: null, date: null })
  })
})

function isoDaysAgo(days: number): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

function posting(id: string, date: string | null) {
  return {
    referenznummer: id,
    stellenangebotsTitel: `Koch ${id}`,
    ...(date ? { veroeffentlichungszeitraum: { von: date } } : {}),
  }
}

const fresh = (n: number, tag: string) => Array.from({ length: n }, (_, i) => posting(`${tag}-${i}`, isoDaysAgo(1)))
const old = (n: number, tag: string, days = 6) => Array.from({ length: n }, (_, i) => posting(`${tag}-old-${i}`, isoDaysAgo(days)))
const apiPage = (ergebnisliste: unknown[], maxErgebnisse: number) => ({ maxErgebnisse, ergebnisliste })
