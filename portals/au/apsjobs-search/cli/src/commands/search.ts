import { CliError, isRestricted, PAGE_SIZE, searchJobs, writeError, type Job, type SearchQuery } from "../helpers.js"

export interface SearchOpts extends SearchQuery {
  format: "json" | "table" | "plain"
}

function renderTable(jobs: Job[]): string {
  if (jobs.length === 0) return "No results."
  const row = (c: string[]) =>
    [c[0].slice(0, 40).padEnd(40), c[1].slice(0, 30).padEnd(30), c[2].slice(0, 22).padEnd(22), c[3].slice(0, 24).padEnd(24), c[4].padEnd(10), c[5].padEnd(10), c[6]].join(" ")
  const header = row(["TITLE", "AGENCY", "LEVEL", "LOCATION", "POSTED", "CLOSES", "ID"])
  return [
    header,
    "-".repeat(header.length),
    ...jobs.map((j) => row([(isRestricted(j) ? "* " : "") + j.title, j.company ?? "-", j.classification ?? "-", j.location ?? "-", j.date ?? "-", j.deadline ?? "-", j.id])),
  ].join("\n")
}

export async function runSearch(opts: SearchOpts): Promise<number> {
  try {
    const { total, jobs: results, hasMore } = await searchJobs(opts)
    const notes = [
      ...(results.some(isRestricted) ? ["* Limited to certain applicants; detail shows who."] : []),
      ...(hasMore ? [opts.limit !== undefined && opts.limit < PAGE_SIZE ? `More jobs may match. Raise --limit (up to ${PAGE_SIZE}).` : `More jobs may match. Use --page ${opts.page + 1}.`] : []),
    ]
    if (opts.format === "table") {
      process.stdout.write([renderTable(results), ...notes].join("\n") + "\n")
    } else if (opts.format === "plain") {
      const items = results.map(
        (j) =>
          `${isRestricted(j) ? "* " : ""}${j.title}\n  ${j.company ?? "-"} · ${j.location ?? "-"}\n  ${j.classification ?? "-"} · ${j.salary ?? "-"} · ${j.employmentType ?? "-"}\n  posted ${j.date ?? "-"} · closes ${j.deadline ?? "-"}\n  ${j.url}`,
      )
      process.stdout.write([items.join("\n\n") || "No results.", ...notes].join("\n\n") + "\n")
    } else {
      // The board's total ignores --jobage, so it is withheld rather than misreported.
      const meta = { count: results.length, total: opts.jobage === undefined ? total : null, page: opts.page, hasMore }
      process.stdout.write(JSON.stringify({ meta, results }, null, 2) + "\n")
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), e instanceof CliError ? e.code : "SEARCH_FAILED")
    return 1
  }
}
