import {
  PAGE_SIZE,
  SEARCH_URL,
  boardFetch,
  parseSearchXml,
  stripInvisible,
  writeError,
  type JobCard,
} from "../helpers.js"

export interface SearchOpts {
  query?: string
  location?: string
  /** Miles from --location. */
  distance?: number
  /** Feed value for publishedFrom (YYYY-MM-DD), from --jobage. */
  publishedFrom?: string
  /** Feed values (already mapped from the CLI's friendly names). */
  payBand?: string
  staffGroup?: string
  contractType?: string
  workingPattern?: string
  sort: string
  page: number
  limit?: number
  format: "json" | "table" | "plain"
}

export function buildUrl(opts: SearchOpts): string {
  const params = new URLSearchParams()
  if (opts.query) params.set("keyword", opts.query)
  if (opts.location) params.set("location", opts.location)
  if (opts.distance !== undefined) params.set("distance", String(opts.distance))
  if (opts.publishedFrom) params.set("publishedFrom", opts.publishedFrom)
  if (opts.payBand) params.set("payBandFilter", opts.payBand)
  if (opts.staffGroup) params.set("staffGroup", opts.staffGroup)
  if (opts.contractType) params.set("contractType", opts.contractType)
  if (opts.workingPattern) params.set("workingPattern", opts.workingPattern)
  params.set("sort", opts.sort)
  params.set("page", String(opts.page))
  params.set("limit", String(PAGE_SIZE))
  return `${SEARCH_URL}?${params.toString()}`
}

function renderTable(cards: JobCard[]): string {
  if (cards.length === 0) return "No results."
  const cell = (v: string | null, w: number) => (v || "—").slice(0, w).padEnd(w)
  const header =
    "ID".padEnd(22) + " " + "TITLE".padEnd(40) + " " + "EMPLOYER".padEnd(32) + " " +
    "LOCATION".padEnd(22) + " " + "POSTED".padEnd(10) + " CLOSES"
  const rows = cards.map(
    (c) =>
      `${c.id.padEnd(22)} ${cell(c.title, 40)} ${cell(c.company, 32)} ${cell(c.location, 22)} ` +
      `${cell(c.date, 10)} ${c.closingDate || "—"}`,
  )
  return [header, "-".repeat(header.length), ...rows].join("\n")
}

export async function runSearch(opts: SearchOpts): Promise<number> {
  try {
    const xml = await boardFetch(buildUrl(opts), "application/xml")
    const page = parseSearchXml(xml)
    if (page.total === null) throw new Error("The search feed returned no result count; it may have moved or changed")
    let cards = stripInvisible(page.cards)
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
                  `${c.title}\n  ${c.company || "—"} · ${c.location || "—"}\n` +
                  `  ${c.salary || "salary not stated"} · ${c.contractType || "—"} · posted ${c.date || "—"} · closes ${c.closingDate || "—"}\n` +
                  `  id: ${c.id}\n  ${c.url}`,
              )
              .join("\n\n")) + "\n",
      )
    } else {
      process.stdout.write(
        JSON.stringify(
          {
            meta: { count: cards.length, page: opts.page, total: page.total, totalPages: page.totalPages },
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
