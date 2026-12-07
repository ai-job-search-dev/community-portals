import {
  SEARCH_URL,
  htmlFetch,
  parseJobCards,
  parsePageCount,
  stripInvisible,
  writeError,
  type JobCard,
} from "../helpers.js"

export interface SearchOpts {
  query: string
  /** Kariyer.net `ct` value (comma-separated city ids), already resolved. */
  cityIds?: string
  jobage?: number
  page: number
  limit?: number
  format: "json" | "table" | "plain"
}

export function buildUrl(opts: SearchOpts): string {
  const params = new URLSearchParams()
  params.set("kw", opts.query)
  if (opts.cityIds) params.set("ct", opts.cityIds)
  if (opts.page > 1) params.set("cp", String(opts.page))
  return `${SEARCH_URL}?${params.toString()}`
}

function renderTable(cards: JobCard[]): string {
  if (cards.length === 0) return "No results."
  const rows = cards.map((c) => {
    const title = (c.title || "").slice(0, 40).padEnd(40)
    const company = (c.company || "—").slice(0, 28).padEnd(28)
    const loc = (c.location || "—").slice(0, 22).padEnd(22)
    const age = (c.age || "—").padEnd(8)
    return `${c.id.padEnd(8)} ${title} ${company} ${loc} ${age}${c.sponsored ? " [sponsor]" : ""}`
  })
  const header =
    "ID".padEnd(8) + " " + "TITLE".padEnd(40) + " " + "COMPANY".padEnd(28) + " " + "LOCATION".padEnd(22) + " AGE"
  return [header, "-".repeat(header.length + 6), ...rows].join("\n")
}

export async function runSearch(opts: SearchOpts): Promise<number> {
  try {
    const html = await htmlFetch(buildUrl(opts))
    if (!html) {
      writeError("Search page not found", "NOT_FOUND")
      return 1
    }
    const parsed = parseJobCards(html)
    const pages = parsePageCount(html)
    let cards = stripInvisible(parsed)
    // The portal drops its own date filter on redirect, so --jobage is applied
    // here from each card's relative age. Cards whose age cannot be parsed are
    // kept (date: null) rather than silently dropped.
    if (opts.jobage !== undefined) {
      const max = opts.jobage
      cards = cards.filter((c) => c.ageDays === null || c.ageDays <= max)
    }
    if (opts.limit !== undefined) cards = cards.slice(0, opts.limit)

    if (opts.format === "table") {
      process.stdout.write(renderTable(cards) + "\n")
    } else if (opts.format === "plain") {
      process.stdout.write(
        (cards.length === 0
          ? "No results."
          : cards
              .map(
                (c) =>
                  `${c.title}${c.sponsored ? " [sponsor]" : ""}\n  ${c.company || "—"} · ${c.location || "—"} · ${c.age || "—"}${c.workModel ? " · " + c.workModel : ""}${c.workType ? " · " + c.workType : ""}\n  id: ${c.id}\n  ${c.url}`,
              )
              .join("\n\n")) + "\n",
      )
    } else {
      process.stdout.write(
        JSON.stringify(
          {
            meta: {
              count: cards.length,
              page: opts.page,
              pages,
              parsedOnPage: parsed.length,
              jobage: opts.jobage ?? null,
            },
            results: cards,
          },
          null,
          2,
        ) + "\n",
      )
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "SEARCH_FAILED")
    return 1
  }
}
