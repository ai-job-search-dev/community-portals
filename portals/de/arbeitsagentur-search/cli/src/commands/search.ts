import {
  OFFER_TYPE,
  PAGE_SIZE,
  SEARCH_URL,
  WORKTIME,
  apiFetch,
  formatSalary,
  jobageBucket,
  mapResults,
  stripInvisible,
  writeError,
  type JobResult,
} from "../helpers.js"

export interface SearchOpts {
  query?: string
  location?: string
  radius?: number
  jobage?: number
  worktime?: string
  type?: string
  noTempAgency: boolean
  page: number
  limit?: number
  format: "json" | "table" | "plain"
  /** Injected by tests; defaults to the real clock. */
  today?: Date
}

export function buildUrl(opts: SearchOpts): string {
  const params = new URLSearchParams()
  if (opts.query) params.set("was", opts.query)
  if (opts.location) params.set("wo", opts.location)
  if (opts.radius !== undefined) params.set("umkreis", String(opts.radius))
  if (opts.jobage !== undefined) {
    const bucket = jobageBucket(opts.jobage)
    if (bucket !== null) params.set("veroeffentlichtseit", String(bucket))
  }
  if (opts.worktime) params.set("arbeitszeit", WORKTIME[opts.worktime])
  if (opts.type) params.set("angebotsart", OFFER_TYPE[opts.type])
  if (opts.noTempAgency) params.set("zeitarbeit", "false")
  params.set("page", String(opts.page))
  params.set("size", String(PAGE_SIZE))
  return `${SEARCH_URL}?${params.toString()}`
}

/** ISO date (YYYY-MM-DD) `days` before `today`, in UTC. */
export function cutoffDate(today: Date, days: number): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

/**
 * Keep postings published within `days` of `today`. The API only filters by
 * 0/1/7/14/28-day buckets, so this trims a rounded-up bucket to the exact age.
 * A posting without a date cannot be shown to fall inside the window, so it
 * is dropped; runSearch reports how many in `meta.undatedDropped`.
 */
export function filterByAge<T extends { date: string | null }>(jobs: T[], days: number, today: Date): T[] {
  const cutoff = cutoffDate(today, days)
  return jobs.filter((j) => j.date !== null && j.date >= cutoff)
}

/**
 * Most API pages read for one trimmed --jobage page (4 x 25 = 100 postings).
 * Trimming can thin a page out, so the CLI reads on until the requested page
 * is full - but never more than this, to stay low-volume.
 */
export const MAX_SCAN_PAGES = 4

function renderTable(jobs: JobResult[]): string {
  if (jobs.length === 0) return "No results."
  const idWidth = Math.max(2, ...jobs.map((j) => j.id.length))
  const rows = jobs.map((j) => {
    // Never cut the id: a shortened reference number cannot be passed to `detail`.
    const id = j.id.padEnd(idWidth)
    const title = j.title.slice(0, 40).padEnd(40)
    const company = (j.company || "—").slice(0, 26).padEnd(26)
    const loc = (j.location || "—").slice(0, 22).padEnd(22)
    return `${id} ${title} ${company} ${loc} ${j.date || "—"}`
  })
  const header =
    "ID".padEnd(idWidth) + " " + "TITLE".padEnd(40) + " " + "COMPANY".padEnd(26) + " " + "LOCATION".padEnd(22) + " DATE"
  return [header, "-".repeat(header.length), ...rows].join("\n")
}

function renderPlain(jobs: JobResult[]): string {
  return jobs
    .map((j) => {
      const extras = [j.workTime, j.contract, formatSalary(j), j.remotePossible ? "remote possible" : null]
        .filter(Boolean)
        .join(" · ")
      return [
        j.title,
        `  ${j.company || "—"} · ${j.location || "—"} · ${j.date || "—"}`,
        extras ? `  ${extras}` : null,
        `  id: ${j.id}`,
        `  ${j.url}`,
        j.externalUrl ? `  partner board: ${j.externalUrl}` : null,
      ]
        .filter((l): l is string => l !== null)
        .join("\n")
    })
    .join("\n\n")
}

interface Fetched {
  jobs: JobResult[]
  /** The BA's hit count; null when trimming makes it a wrong count of what is shown. */
  total: number | null
  ageMeta?: { fetchedBeforeAgeFilter: number; undatedDropped: number; exhaustive: boolean }
}

/** One API page; null after an error has been written. */
async function fetchPage(opts: SearchOpts, page: number): Promise<Record<string, unknown> | null> {
  const data = (await apiFetch(buildUrl({ ...opts, page }))) as Record<string, unknown> | null
  if (data === null || typeof data !== "object") {
    writeError("search endpoint returned no data", "SEARCH_FAILED")
    return null
  }
  // An unknown place is not an empty result: the API flags it and returns 0
  // hits, which would read as "no jobs here".
  const wo = data.woOutput as Record<string, unknown> | undefined
  if (opts.location && wo?.suchmodus === "UNGUELTIG") {
    writeError(
      `the Bundesagentur did not recognise the location "${opts.location}" - use a German city or postcode, e.g. "Hamburg" or "20095"`,
      "LOCATION_NOT_FOUND",
    )
    return null
  }
  return data
}

/**
 * Without --jobage, or when it is exactly an API bucket, the API filters by
 * itself: one request, the BA's total holds. Otherwise the CLI trims by date
 * and pages through the API results itself: `--page` then counts trimmed
 * pages, and `total` is only known once every API page has been read.
 */
async function fetchJobs(opts: SearchOpts): Promise<Fetched | null> {
  const trims = opts.jobage !== undefined && jobageBucket(opts.jobage) !== opts.jobage
  if (!trims) {
    const data = await fetchPage(opts, opts.page)
    if (!data) return null
    return { jobs: mapResults(data.ergebnisliste), total: typeof data.maxErgebnisse === "number" ? data.maxErgebnisse : null }
  }
  const today = opts.today ?? new Date()
  const want = opts.page * PAGE_SIZE
  const matches: JobResult[] = []
  let fetched = 0, undated = 0, exhaustive = false
  for (let apiPage = 1; apiPage <= MAX_SCAN_PAGES && matches.length < want; apiPage++) {
    const data = await fetchPage(opts, apiPage)
    if (!data) return null
    const raw = mapResults(data.ergebnisliste)
    const listed = Array.isArray(data.ergebnisliste) ? data.ergebnisliste.length : 0
    fetched += raw.length
    undated += raw.filter((j) => j.date === null).length
    matches.push(...filterByAge(raw, opts.jobage!, today))
    const max = typeof data.maxErgebnisse === "number" ? data.maxErgebnisse : null
    if (listed < PAGE_SIZE || (max !== null && apiPage * PAGE_SIZE >= max)) {
      exhaustive = true
      break
    }
  }
  return {
    jobs: matches.slice(want - PAGE_SIZE, want),
    total: exhaustive ? matches.length : null,
    ageMeta: { fetchedBeforeAgeFilter: fetched, undatedDropped: undated, exhaustive },
  }
}

export async function runSearch(opts: SearchOpts): Promise<number> {
  try {
    const res = await fetchJobs(opts)
    if (!res) return 1
    let jobs = stripInvisible(res.jobs)
    if (opts.limit !== undefined) jobs = jobs.slice(0, opts.limit)

    if (opts.format === "table") {
      process.stdout.write(renderTable(jobs) + "\n")
    } else if (opts.format === "plain") {
      process.stdout.write((jobs.length ? renderPlain(jobs) : "No results.") + "\n")
    } else {
      process.stdout.write(
        JSON.stringify(
          {
            meta: {
              count: jobs.length,
              page: opts.page,
              pageSize: PAGE_SIZE,
              total: res.total,
              ...(res.ageMeta ?? {}),
            },
            results: jobs,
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
