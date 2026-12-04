// Data source: BDJobsToday.com (https://bdjobstoday.com), a Bangladesh job
// circular aggregator with server-rendered PHP pages.
//
// Search returns an HTML table of job rows; detail returns a single posting's
// HTML with labelled fields ("Position :", "Application Deadline:" ...).
// The markup is old, shallow and stable, so this parses with regex rather than
// pulling in a DOM library - which keeps the portal at zero runtime
// dependencies, the bar community-portals sets.
//
// robots.txt (read 2026-11-29) disallows /admin/, /cgi-bin/, /editor/,
// /images/, /sort/ and /user/. Every path this CLI requests is outside those
// prefixes: /search.php, /jobs.php and /job_details.php.

export const BASE = "https://bdjobstoday.com"
export const SEARCH_URL = `${BASE}/search.php`
export const DETAIL_URL = `${BASE}/job_details.php`

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

const UA = "Mozilla/5.0 (compatible; bdjobstoday-search-cli/1.0)"

/** Fetch HTML with exponential backoff on 429/5xx. Returns "" on a 404. */
export async function htmlFetch(url: string): Promise<string> {
  const maxRetries = 5
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    })
    if (response.status === 429 || response.status >= 500) {
      if (attempt === maxRetries) {
        throw new Error(`Request failed: ${response.status} ${response.statusText}`)
      }
      const jitter = Math.floor(Math.random() * 500)
      await new Promise((r) => setTimeout(r, delay + jitter))
      delay = Math.min(delay * 2, 8000)
      continue
    }
    if (response.status === 404) return ""
    if (!response.ok) {
      throw new Error(`Request failed: ${response.status} ${response.statusText}`)
    }
    return response.text()
  }
  throw new Error("Request failed after max retries")
}

export interface JobCard {
  id: string
  title: string
  company: string | null
  /** The board posts national circulars with no per-posting location, so this is always null. */
  location: string | null
  /** Posting date as printed by the board, e.g. "26 Nov, 2026". */
  date: string | null
  /** Application deadline as printed by the board, e.g. "12 Dec, 2026". */
  deadline: string | null
  url: string
}

export interface JobDetail extends JobCard {
  description: string | null
  publishedDate: string | null
  source: string | null
  website: string | null
  isActive: boolean
}

function numericEntity(cp: number): string {
  return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => numericEntity(parseInt(dec, 10)))
    .replace(/&#[xX]([0-9a-fA-F]+);/g, (_, hex) => numericEntity(parseInt(hex, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")

/** Strip tags, decode entities, collapse whitespace. */
export function cleanText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim()
}

/**
 * Characters a reader never sees but a model reading this output does: C0/C1
 * controls other than tab/newline/CR, the soft hyphen, bidi marks and
 * overrides, zero-width characters, the BOM, variation selectors, and Unicode
 * tag characters (U+E0000-E007F) - which can spell out a whole hidden
 * instruction. Posting text is untrusted third-party data.
 */
const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu

/** Strip INVISIBLE_CHARS from every string in a result, recursively. */
export function stripInvisible<T>(value: T): T {
  if (typeof value === "string") return value.replace(INVISIBLE_CHARS, "") as T
  if (Array.isArray(value)) return value.map(stripInvisible) as T
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, stripInvisible(v)]),
    ) as T
  }
  return value
}

/**
 * Drop markup a browser never renders - comments, <script>/<style>/<template>
 * blocks - before tags are stripped. A plain tag strip keeps their text, which
 * hands the model words the posting's reader never saw.
 */
export function visibleHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
}

const JOB_ANCHOR = /<a\b[^>]*href="[^"]*job_details\.php\?id=(\d+)"[^>]*>([\s\S]*?)<\/a>/gi
const COMPANY = /<span[^>]*class="[^"]*HotJobsCompany[^"]*"[^>]*>([\s\S]*?)<\/span>/i
const DEADLINE = /Deadline:\s*<strong[^>]*>([\s\S]*?)<\/strong>/i
const POSTING = /Posting:\s*([^<]+)/i

/**
 * Parse the search/category result table. Each posting is one <tr> holding an
 * anchor to job_details.php plus a deadline/posting cell; the next anchor marks
 * the end of that row's window.
 */
export function parseJobCards(html: string): JobCard[] {
  const src = visibleHtml(html)
  const anchors: { id: string; title: string; end: number }[] = []
  JOB_ANCHOR.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = JOB_ANCHOR.exec(src)) !== null) {
    anchors.push({ id: m[1], title: cleanText(m[2]), end: JOB_ANCHOR.lastIndex })
  }

  const cards: JobCard[] = []
  const seen = new Set<string>()
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]
    if (!a.title || seen.has(a.id)) continue
    seen.add(a.id)

    const next = i + 1 < anchors.length ? anchors[i + 1] : null
    const windowEnd = next ? next.end : Math.min(src.length, a.end + 4000)
    const window = src.slice(a.end, windowEnd)

    const company = COMPANY.exec(window)
    const deadline = DEADLINE.exec(window)
    const posting = POSTING.exec(window)

    cards.push({
      id: a.id,
      title: a.title,
      company: company ? cleanText(company[1]) || null : null,
      location: null,
      date: posting ? posting[1].trim() : null,
      deadline: deadline ? cleanText(deadline[1]) || null : null,
      url: `${DETAIL_URL}?id=${a.id}`,
    })
  }
  return cards
}

/** Split rendered HTML into trimmed, non-empty text lines. */
function textLines(html: string): string[] {
  return decodeHtmlEntities(visibleHtml(html).replace(/<[^>]+>/g, "\n"))
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").replace(/\s+:/g, ":").trim())
    .filter(Boolean)
}

function fieldAfter(lines: string[], label: string): number {
  return lines.findIndex((l) => l.toLowerCase() === label.toLowerCase())
}

/**
 * Parse a job_details.php page. The board prints labelled fields on their own
 * line, with the value on the following line, so this scans lines rather than
 * matching a layout that varies between circular and online postings.
 */
export function parseJobDetail(html: string, id: string): JobDetail {
  const url = `${DETAIL_URL}?id=${id}`
  const base: JobDetail = {
    id,
    title: "",
    company: null,
    location: null,
    date: null,
    deadline: null,
    url,
    description: null,
    publishedDate: null,
    source: null,
    website: null,
    isActive: false,
  }
  if (!html) return base

  const lines = textLines(html)
  const pos = fieldAfter(lines, "Position:")
  if (pos < 0) return base

  const title = pos + 1 < lines.length ? lines[pos + 1] : ""
  const published = fieldAfter(lines, "Published On:")
  const source = fieldAfter(lines, "Source:")
  const deadline = fieldAfter(lines, "Application Deadline:")
  const orgInfo = fieldAfter(lines, "Organization Information")
  const web = fieldAfter(lines, "Web:")

  const value = (i: number): string | null => (i >= 0 && i + 1 < lines.length ? lines[i + 1] : null)

  // The organisation name is the line immediately above "Position :".
  const company = pos > 0 ? lines[pos - 1] : null

  // Description: everything between the deadline value and the organisation
  // block. Circulars often carry only the enclose-photograph instruction here,
  // which is still genuine posting text and worth keeping.
  let description: string | null = null
  if (deadline >= 0) {
    const from = deadline + 2
    const to = orgInfo >= 0 ? orgInfo : lines.length
    const body = lines
      .slice(from, to)
      .filter((l) => !/^(PrintView|Apply Now|Job Details & Apply)$/i.test(l))
    description = body.length ? body.join("\n") : null
  }

  return {
    ...base,
    title,
    company,
    date: value(published),
    deadline: value(deadline),
    description,
    publishedDate: value(published),
    source: value(source),
    website: value(web),
    isActive: Boolean(title),
  }
}

/** Build the search URL. `q` is the board's keyword parameter; `page` is 1-indexed. */
export function buildSearchUrl(query: string, page: number): string {
  const params = new URLSearchParams()
  params.set("q", query)
  if (page > 1) params.set("page", String(page))
  return `${SEARCH_URL}?${params.toString()}`
}

/** Whether a search page reported no matches. */
export function isNoResultsPage(html: string): boolean {
  return /No Active job found/i.test(html)
}
