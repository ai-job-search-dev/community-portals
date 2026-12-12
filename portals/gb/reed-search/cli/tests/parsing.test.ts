import { expect, test, describe } from "bun:test"
import { parseReedDate, buildSearchUrl, parseCards } from "../src/helpers"

// Reed's search cards show a mix of relative ages and bare day-month strings
// with no year. These are the exact forms observed live on 2026-09-10.
describe("parseReedDate", () => {
  const now = new Date("2026-09-10T12:00:00Z")
  const day = (iso: string | null) => (iso ? iso.slice(0, 10) : null)

  test("relative hour/minute forms resolve to today", () => {
    expect(day(parseReedDate("1 hr ago", now))).toBe("2026-09-10")
    expect(day(parseReedDate("4 hrs ago", now))).toBe("2026-09-10")
    expect(day(parseReedDate("30 minutes ago", now))).toBe("2026-09-10")
    expect(day(parseReedDate("Today", now))).toBe("2026-09-10")
  })

  test("Yesterday and N days ago", () => {
    expect(day(parseReedDate("Yesterday", now))).toBe("2026-09-09")
    expect(day(parseReedDate("2 days ago", now))).toBe("2026-09-08")
    expect(day(parseReedDate("5 days ago", now))).toBe("2026-09-05")
  })

  test("N weeks ago", () => {
    expect(day(parseReedDate("1 week ago", now))).toBe("2026-09-03")
    expect(day(parseReedDate("2 weeks ago", now))).toBe("2026-08-27")
  })

  test("bare day-month strings take the current year when in the past", () => {
    expect(day(parseReedDate("4 September", now))).toBe("2026-09-04")
    expect(day(parseReedDate("31 July", now))).toBe("2026-07-31")
    expect(day(parseReedDate("2 August", now))).toBe("2026-08-02")
  })

  test("a bare date that would be in the future rolls back a year", () => {
    // Seen in December, "31 July" means this year; seen in January it means last.
    const jan = new Date("2026-01-05T12:00:00Z")
    expect(day(parseReedDate("31 July", jan))).toBe("2025-07-31")
    expect(day(parseReedDate("2 December", jan))).toBe("2025-12-02")
  })

  test("unparseable input returns null rather than a wrong date", () => {
    expect(parseReedDate("", now)).toBeNull()
    expect(parseReedDate("sometime soon", now)).toBeNull()
    expect(parseReedDate("32 Smarch", now)).toBeNull()
  })
})

describe("buildSearchUrl", () => {
  test("maps --jobage days onto Reed's coarse offset buckets", () => {
    expect(buildSearchUrl({ page: 1, jobage: 1 })).toContain("datecreatedoffset=Today")
    expect(buildSearchUrl({ page: 1, jobage: 3 })).toContain("datecreatedoffset=LastThreeDays")
    expect(buildSearchUrl({ page: 1, jobage: 7 })).toContain("datecreatedoffset=LastWeek")
    expect(buildSearchUrl({ page: 1, jobage: 14 })).toContain("datecreatedoffset=LastTwoWeeks")
    expect(buildSearchUrl({ page: 1, jobage: 30 })).toContain("datecreatedoffset=LastMonth")
    // Beyond Reed's largest bucket no server filter is sent; the CLI filters exactly.
    expect(buildSearchUrl({ page: 1, jobage: 90 })).not.toContain("datecreatedoffset")
  })

  test("omits the offset entirely when no jobage is given", () => {
    expect(buildSearchUrl({ page: 1 })).not.toContain("datecreatedoffset")
  })

  test("page 1 sends no pageno, later pages do", () => {
    expect(buildSearchUrl({ page: 1, query: "x" })).not.toContain("pageno")
    expect(buildSearchUrl({ page: 3, query: "x" })).toContain("pageno=3")
  })
})

describe("parseCards", () => {
  test("a promoted card duplicated as a normal result is emitted once", () => {
    // Reed renders promoted listings twice on the same page, same job id.
    const card = (promoted: boolean) => `
      <article data-qa="job-card" data-id="job999">
        ${promoted ? '<span data-qa="badge-0-promoted">Promoted</span>' : ""}
        <a href="/jobs/some-role/999?source=searchResults" data-qa="job-card-title" title="Some Role">Some Role</a>
        <div data-qa="job-posted-by">4 September by Acme Ltd</div>
        <li data-qa="job-metadata-location">London</li>
      </article>`
    const jobs = parseCards(card(true) + card(false))
    expect(jobs.length).toBe(1)
    expect(jobs[0]!.id).toBe("999")
    expect(jobs[0]!.promoted).toBe(true)
    expect(jobs[0]!.company).toBe("Acme Ltd")
    expect(jobs[0]!.location).toBe("London")
  })

  test("a malformed card does not break the rest of the page", () => {
    const good = `
      <article data-qa="job-card" data-id="job1">
        <a href="/jobs/a/1" data-qa="job-card-title" title="Good Role">Good Role</a>
        <div data-qa="job-posted-by">Yesterday by Acme</div>
      </article>`
    const broken = `<article data-qa="job-card" data-id="job2"><div>no title anchor</div></article>`
    const jobs = parseCards(broken + good)
    expect(jobs.length).toBe(1)
    expect(jobs[0]!.title).toBe("Good Role")
  })

  test("returns an empty array for markup with no cards", () => {
    expect(parseCards("<html><body>no jobs here</body></html>")).toEqual([])
  })
})
