import { pageGet, CLIError, jsonLd, parseRows, renderJobs, slug, stripInvisible, type Format, type Getter, type JobResult } from '../helpers.js'

export const COUNTRIES: Record<string, string> = { us: 'united-states', in: 'india' }
export interface SearchOpts {
  country: string; city?: string; role?: string; company?: string; query?: string; limit: number; format: Format
}
/** The one public page a search reads: /jobs/<country>[/<city>][/<role>] or /companies/<company>. Never a query string. */
export function searchPath(opts: SearchOpts): string {
  if (opts.company) {
    if (opts.city || opts.role) throw new CLIError('--company cannot be combined with --city or --role; filter its rows with --query', 'BAD_ARG')
    const c = slug(opts.company)
    if (!c) throw new CLIError('--company needs letters or digits', 'BAD_ARG')
    return `/companies/${c}`
  }
  const country = COUNTRIES[opts.country]
  if (!country) throw new CLIError('Unsupported --country; use us or in', 'BAD_ARG')
  const parts = ['/jobs', country]
  for (const [flag, value] of [['city', opts.city], ['role', opts.role]] as const) {
    if (value === undefined) continue
    const s = slug(value)
    if (!s) throw new CLIError(`--${flag} needs letters or digits`, 'BAD_ARG')
    parts.push(s)
  }
  return parts.join('/')
}
function matches(job: JobResult, words: string[]): boolean {
  const hay = [job.title, job.company, job.location, job.summary, ...job.skills].filter(Boolean).join(' ').toLowerCase()
  return words.every(w => hay.includes(w))
}
export async function search(opts: SearchOpts, get: Getter = pageGet, now = Date.now()) {
  const path = searchPath(opts)
  const page = await get(path)
  // The final path (after redirects) must be the page asked for, so a fallback redirect
  // (unknown company -> /companies, or any wider list) is never returned as a match.
  if (page === null || page.path.replace(/\/$/, '') !== path) {
    throw new CLIError(opts.company
      ? `No OpeningsFirst page for company "${opts.company}" (${path}); try the name as the site spells it, e.g. "JPMorgan Chase"`
      : `No OpeningsFirst list page at ${path}; check the city/role spelling (e.g. --city "Seattle, Washington", --city bengaluru, --role python)`, 'NOT_FOUND')
  }
  const parsed = stripInvisible(parseRows(page.html, now))
  const { jobs, malformed } = parsed
  if (malformed > 0 && jobs.length === 0) throw new CLIError(`Could not read any job rows on ${path}; the page layout may have changed`, 'BAD_RESPONSE')
  const list = jsonLd(page.html).find(d => d['@type'] === 'ItemList')
  const total = list && typeof list.numberOfItems === 'number' ? list.numberOfItems : null
  const seen = new Set<string>(), unique: JobResult[] = []
  for (const j of jobs) if (!seen.has(j.id)) { seen.add(j.id); unique.push(j) }
  const words = (opts.query ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const kept = unique.filter(j => matches(j, words))
  const results = kept.slice(0, opts.limit)
  return stripInvisible({ meta: {
    count: results.length, page: 1, total, nextPage: null, source: page.path, sourceCount: unique.length,
    malformed, filteredOut: unique.length - kept.length, totalIsBeforeClientFilters: true,
  }, results })
}
export async function runSearch(opts: SearchOpts): Promise<void> {
  const output = await search(opts)
  process.stdout.write((opts.format === 'json' ? JSON.stringify(output, null, 2) : renderJobs(output.results, opts.format)) + '\n')
}
