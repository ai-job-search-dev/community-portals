import { cutoffDate, fetchFeed, isIct, matchesQuery, parseFeed, stripInvisible, writeError, type Job } from "../helpers.js"

export interface SearchOpts {
  query?: string
  ict: boolean
  jobage?: number
  page: number
  limit?: number
  format: "json" | "table" | "plain"
}

const PAGE_SIZE = 50

function renderTable(jobs: Job[]): string {
  if (jobs.length === 0) return "No results."
  const row = (cells: string[]) =>
    [cells[0].slice(0, 44).padEnd(44), cells[1].slice(0, 40).padEnd(40), cells[2].padEnd(10), cells[3].padEnd(10), cells[4]].join(" ")
  const header = row(["TITLE", "CLASSIFICATION", "POSTED", "CLOSES", "ID"])
  return [
    header,
    "-".repeat(header.length),
    ...jobs.map((j) => row([j.title, j.classification ?? "-", j.date ?? "-", j.deadline ?? "-", j.id])),
  ].join("\n")
}

export async function runSearch(opts: SearchOpts): Promise<number> {
  try {
    const all = stripInvisible(parseFeed(await fetchFeed()))
    if (all.length === 0) {
      writeError("The feed held no readable vacancies; its format may have changed", "PARSE_FAILED")
      return 1
    }
    const since = opts.jobage === undefined ? null : cutoffDate(opts.jobage)
    const matched = all.filter(
      (j) =>
        (!opts.query || matchesQuery(j, opts.query)) &&
        (!opts.ict || isIct(j)) &&
        (!since || !j.date || j.date >= since),
    )
    const results = matched.slice((opts.page - 1) * PAGE_SIZE, opts.page * PAGE_SIZE).slice(0, opts.limit)

    if (opts.format === "table") {
      process.stdout.write(renderTable(results) + "\n")
    } else if (opts.format === "plain") {
      const text = results.map(
        (j) =>
          `${j.title}\n  ${j.classification ?? "-"} · ${j.salary ?? "-"} · ${j.employmentType ?? "-"}\n  ${j.company} · posted ${j.date ?? "-"} · closes ${j.deadline ?? "-"}\n  ${j.url}`,
      )
      process.stdout.write((text.join("\n\n") || "No results.") + "\n")
    } else {
      process.stdout.write(
        JSON.stringify({ meta: { count: results.length, total: matched.length, page: opts.page }, results }, null, 2) + "\n",
      )
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "SEARCH_FAILED")
    return 1
  }
}
