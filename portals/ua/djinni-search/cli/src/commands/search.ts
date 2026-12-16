import {
  RedirectError,
  SEARCH_URL,
  countCards,
  htmlFetch,
  isEmptySearch,
  parseSearchCards,
  parseLastPage,
  parseTotal,
  stripInvisible,
  writeError,
  type JobCard,
} from "../helpers.js"

export interface SearchOpts {
  query?: string
  /** A Djinni category name, already normalized to Djinni's spelling. */
  category?: string
  /** Djinni's search_type value: basic-search | full-text | title-only. */
  searchType?: string
  employment?: string
  /** A Djinni city slug. */
  location?: string
  /** Djinni's region value: worldwide | UKR | eu | other. */
  region?: string
  salary?: number
  publicSalary?: boolean
  jobage?: number
  page: number
  limit?: number
  format: "json" | "table" | "plain"
}

export function buildUrl(opts: SearchOpts): string {
  const params = new URLSearchParams()
  if (opts.query) {
    params.set("all_keywords", opts.query)
    params.set("search_type", opts.searchType ?? "basic-search")
  }
  if (opts.category) params.set("primary_keyword", opts.category)
  if (opts.employment) params.set("employment", opts.employment)
  if (opts.location) params.set("location", opts.location)
  if (opts.region) params.set("region", opts.region)
  if (opts.salary !== undefined) params.set("salary", String(opts.salary))
  if (opts.publicSalary) params.set("editorial", "has_public_salary")
  if (opts.page > 1) params.set("page", String(opts.page))
  const qs = params.toString()
  return qs ? `${SEARCH_URL}?${qs}` : SEARCH_URL
}

function pay(c: JobCard): string {
  return c.salary || c.salaryTier || "—"
}

function renderTable(cards: JobCard[]): string {
  if (cards.length === 0) return "No results."
  const rows = cards.map((c) => {
    const title = c.title.slice(0, 44).padEnd(44)
    const company = (c.company || "—").slice(0, 22).padEnd(22)
    const loc = (c.location || "—").slice(0, 26).padEnd(26)
    const date = (c.date || "—").padEnd(10)
    return `${c.id.padEnd(7)} ${title} ${company} ${loc} ${date} ${pay(c)}`
  })
  const header =
    "ID".padEnd(7) +
    " " +
    "TITLE".padEnd(44) +
    " " +
    "COMPANY".padEnd(22) +
    " " +
    "LOCATION".padEnd(26) +
    " " +
    "DATE".padEnd(10) +
    " SALARY"
  return [header, "-".repeat(header.length), ...rows].join("\n")
}

function renderPlain(cards: JobCard[]): string {
  if (cards.length === 0) return "No results."
  return cards
    .map((c) => {
      const facts = [
        c.remoteOnly ? "remote only" : c.offices.length ? `office: ${c.offices.join(", ")}` : null,
        c.english ? `English ${c.english}` : null,
        c.experienceYears !== null ? `${c.experienceYears}+ yrs` : null,
        c.salary || c.salaryTier,
      ].filter(Boolean)
      return [
        c.title,
        `  ${c.company || "—"} · ${c.location || "—"} · ${c.date || "—"}`,
        facts.length ? `  ${facts.join(" · ")}` : null,
        `  id: ${c.id}`,
        `  ${c.url}`,
      ]
        .filter((l) => l !== null)
        .join("\n")
    })
    .join("\n\n")
}

interface SearchMeta {
  /** Number of postings the search matches, from Djinni's "Всі" tab; null when it is missing. */
  total: number | null
  /** The search's last page number (0 when nothing matches), or null past the last page. */
  lastPage: number | null
}

function writeResults(opts: SearchOpts, cards: JobCard[], meta: SearchMeta): void {
  if (opts.format === "table") {
    process.stdout.write(renderTable(cards) + "\n")
  } else if (opts.format === "plain") {
    process.stdout.write(renderPlain(cards) + "\n")
  } else {
    process.stdout.write(
      JSON.stringify({ meta: { count: cards.length, page: opts.page, ...meta }, results: cards }, null, 2) + "\n",
    )
  }
}

function writeWarning(warning: string, code: string): void {
  process.stderr.write(JSON.stringify({ warning, code }) + "\n")
}

export async function runSearch(opts: SearchOpts): Promise<number> {
  try {
    let html: string
    try {
      // A page past the last one 302s to the unfiltered /jobs/; following it would print the wrong results.
      html = await htmlFetch(buildUrl(opts), { followRedirects: false })
    } catch (e) {
      if (!(e instanceof RedirectError)) throw e
      if (opts.page > 1 && e.isEndOfResults) {
        writeResults(opts, [], { total: null, lastPage: null })
        return 0
      }
      writeError(`${e.message} instead of serving page ${opts.page} of the search - its URL or parameters may have changed`, "SEARCH_REDIRECTED")
      return 1
    }
    // htmlFetch maps a 404 to "". For a posting that means it is gone; for the
    // search page it means Djinni moved it, which must not pass as zero results.
    if (html === "") {
      writeError("Djinni's search page returned 404 - its URL may have changed", "NOT_FOUND")
      return 1
    }
    // Zero results must mean Djinni found nothing, not that its markup changed.
    const onPage = countCards(html)
    const parsed = parseSearchCards(html, { maxAgeDays: opts.jobage })
    if (onPage === 0 ? !isEmptySearch(html) : parsed.readable === 0) {
      writeError(
        onPage === 0
          ? "Djinni's search page has neither job cards nor its no-results notice - its markup may have changed"
          : `none of the ${onPage} job cards on Djinni's search page could be read - its markup may have changed`,
        "PARSE_FAILED",
      )
      return 1
    }
    let cards = stripInvisible(parsed.cards)
    if (opts.limit !== undefined && opts.limit >= 0) cards = cards.slice(0, opts.limit)

    const total = parseTotal(html)
    if (total === null && opts.format === "json") {
      writeWarning("Djinni's result count (the \"Всі\" tab) was not found - its markup may have changed; total is null", "TOTAL_UNAVAILABLE")
    }
    writeResults(opts, cards, { total, lastPage: parseLastPage(html) })
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "SEARCH_FAILED")
    return 1
  }
}
