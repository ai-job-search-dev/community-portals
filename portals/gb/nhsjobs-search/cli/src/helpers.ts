// Data sources (both public, no authentication, no API key):
//   search: NHS Jobs public XML feed  https://www.jobs.nhs.uk/api/v1/search_xml
//           (NHSBSA "Self-Serve Job Adverts API": "intended that this end point can be
//           used by website developers wishing to embed results within their own pages
//           or make use of the data in some other way")
//   detail: the public, server-rendered advert page
//           https://www.jobs.nhs.uk/candidate/jobadvert/<reference>
// Both are parsed with regex: the XML is flat and the advert page carries stable ids.
// Zero runtime dependencies.

export const ORIGIN = "https://www.jobs.nhs.uk"
export const SEARCH_URL = `${ORIGIN}/api/v1/search_xml`
export const DETAIL_URL = `${ORIGIN}/candidate/jobadvert`

/** Fixed page size requested from the feed; --limit caps client-side within a page. */
export const PAGE_SIZE = 20

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

const UA = "Mozilla/5.0 (compatible; nhsjobs-search-cli/1.0)"

/** Delay used between retries; tests swap it out so backoff runs instantly. */
export const retryTiming = {
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
}

/** Only the declared board is ever contacted. */
export function assertBoardUrl(url: string): void {
  const u = new URL(url)
  if (u.protocol !== "https:" || u.hostname !== "www.jobs.nhs.uk") {
    throw new Error(`refusing to fetch ${u.origin}: this portal only talks to ${ORIGIN}`)
  }
}

function retryAfterMs(response: Response): number | null {
  const raw = response.headers.get("retry-after")
  if (!raw) return null
  const secs = Number(raw)
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 30000)
  const when = Date.parse(raw)
  return Number.isFinite(when) ? Math.min(Math.max(when - Date.now(), 0), 30000) : null
}

/**
 * GET with exponential backoff (and jitter) on 429/5xx, honouring Retry-After.
 * Returns "" on a 404. Six retries after the first attempt, then it throws.
 */
export async function boardFetch(url: string, accept: string): Promise<string> {
  assertBoardUrl(url)
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "en-GB,en;q=0.9" },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 429 || response.status >= 500) {
      if (attempt === maxRetries) {
        throw new Error(`Request failed: ${response.status} ${response.statusText}`)
      }
      const jitter = Math.floor(Math.random() * 500)
      await retryTiming.sleep(retryAfterMs(response) ?? delay + jitter)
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

/**
 * Convert a Unicode code point to a string. Uses `fromCodePoint` (not
 * `fromCharCode`) so supplementary-plane code points (e.g. emoji, U+1F600)
 * decode correctly, and drops out-of-range values instead of throwing.
 */
function numericEntity(cp: number): string {
  return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    // Numeric character references: decimal (&#233;) and hexadecimal (&#xE9;).
    .replace(/&#(\d+);/g, (_, dec) => numericEntity(parseInt(dec, 10)))
    .replace(/&#[xX]([0-9a-fA-F]+);/g, (_, hex) => numericEntity(parseInt(hex, 16)))
    .replace(/&nbsp;/g, " ")
}

/**
 * Characters a reader of the posting never sees but a model reading this
 * output does: C0/C1 controls other than tab, newline and carriage return, the
 * soft hyphen, bidi marks/embeddings/overrides/isolates, zero-width characters
 * and invisible operators, the BOM, variation selectors, and Unicode tag
 * characters (U+E0000-E007F), which can spell out a whole hidden instruction.
 * Listing text is third-party data, and these arrive raw in a portal's JSON or
 * markup as easily as through a numeric entity.
 */
const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­؜᠎​-‏‪-‮⁠-⁯︀-️﻿\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu

/** Strip INVISIBLE_CHARS from every string in a result, recursively: the CLI's output boundary. */
export function stripInvisible<T>(value: T): T {
  if (typeof value === "string") return value.replace(INVISIBLE_CHARS, "") as T
  if (Array.isArray(value)) return value.map(stripInvisible) as T
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripInvisible(v)])) as T
  }
  return value
}

// Quoted attribute values may hold `>` or a close-tag string; neither ends the tag.
const ATTRS = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

/** Whether an opening tag's attributes keep it from rendering: `hidden`, or an inline style that hides it. */
function isHiddenTag(attrs: string): boolean {
  for (const m of attrs.matchAll(/([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = m[1].toLowerCase()
    const value = m[2] ?? m[3] ?? m[4] ?? ""
    if (name === "hidden") return true
    if (name === "style" && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all)\b/i.test(value)) {
      return true
    }
  }
  return false
}

/**
 * Drop markup a browser never renders - comments (including Word's
 * conditional ones), <script>/<style>/<template> blocks, and elements marked
 * hidden - before tags are stripped. A plain tag strip keeps their text, which
 * hands the model words the posting's reader never saw. CSS-only tricks
 * (off-screen, zero font size) need a renderer and are not caught here.
 */
export function visibleHtml(html: string): string {
  const src = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
  // One pass, collecting what is kept: slicing the string per hidden element
  // would make a page full of them quadratic.
  const open = new RegExp(`<([a-zA-Z][a-zA-Z0-9-]*)(\\s${ATTRS})?>`, "g")
  const kept: string[] = []
  let from = 0
  let m: RegExpExecArray | null
  while ((m = open.exec(src)) !== null) {
    if (!m[2] || !isHiddenTag(m[2])) continue
    const tag = m[1].toLowerCase()
    let end = open.lastIndex
    if (!VOID_TAGS.has(tag)) {
      // Skip to the matching close tag, counting nested same-name elements. An
      // unclosed hidden element runs to the end: failing closed drops visible
      // text, failing open would leak the hidden text.
      // Every tag is matched whole, so a close tag inside a quoted attribute is skipped.
      const same = new RegExp(`<(/?)([a-zA-Z][a-zA-Z0-9-]*)${ATTRS}>`, "g")
      same.lastIndex = end
      end = src.length
      let depth = 1
      let s: RegExpExecArray | null
      while ((s = same.exec(src)) !== null) {
        if (s[2].toLowerCase() !== tag) continue
        if (s[1]) depth--
        else depth++
        if (depth === 0) {
          end = same.lastIndex
          break
        }
      }
    }
    kept.push(src.slice(from, m.index))
    from = end
    open.lastIndex = end
  }
  kept.push(src.slice(from))
  return kept.join("")
}

function stripTags(html: string): string {
  return visibleHtml(html).replace(new RegExp(`<${ATTRS}>`, "g"), " ").replace(/\s+/g, " ").trim()
}

function clean(html: string): string {
  return decodeHtmlEntities(stripTags(html))
}


export { clean, decodeHtmlEntities }

// ------------------------------------------------------------------ search feed (XML)

export interface JobCard {
  /** The advert reference, e.g. "C9201-26-00134" - pass it to `detail`. */
  id: string
  title: string
  company: string | null
  location: string | null
  /** Date the advert was published, YYYY-MM-DD. */
  date: string | null
  url: string
  /** NHS Jobs' internal numeric vacancy id. */
  vacancyId: string | null
  salary: string | null
  /** Closing date, YYYY-MM-DD. */
  closingDate: string | null
  contractType: string | null
  /** The feed's ~150-character description snippet. */
  summary: string | null
}

export interface SearchPage {
  cards: JobCard[]
  total: number | null
  totalPages: number | null
}

function xmlText(chunk: string, tag: string): string | null {
  const m = chunk.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))
  if (!m) return null
  const raw = m[1]
  const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/)
  // Outside CDATA, markup arrives entity-escaped: decode it first so visibleHtml sees the tags.
  const text = clean(cdata ? cdata[1] : decodeHtmlEntities(raw))
  return text || null
}

function isoDay(value: string | null): string | null {
  const m = value?.match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? m[1] : null
}

/** The feed links to beta.jobs.nhs.uk; the live site serves the same path on www. */
export function advertUrl(reference: string): string {
  return `${DETAIL_URL}/${encodeURIComponent(reference)}`
}

/** Parse the search_xml response. One malformed vacancy never breaks the others. */
export function parseSearchXml(xml: string): SearchPage {
  const cards: JobCard[] = []
  for (const chunk of xml.split(/<vacancyDetails>/).slice(1)) {
    const body = chunk.split(/<\/vacancyDetails>/)[0]
    const reference = xmlText(body, "reference")
    const title = xmlText(body, "title")
    if (!reference || !title) continue
    const locations = [...body.matchAll(/<location>([\s\S]*?)<\/location>/g)]
      .map((m) => clean(m[1]))
      .filter(Boolean)
    cards.push({
      id: reference,
      title,
      company: xmlText(body, "employer"),
      location: locations.length ? locations.join("; ") : null,
      date: isoDay(xmlText(body, "postDate")),
      url: advertUrl(reference),
      vacancyId: xmlText(body, "id"),
      salary: xmlText(body, "salary"),
      closingDate: isoDay(xmlText(body, "closeDate")),
      contractType: xmlText(body, "type"),
      summary: xmlText(body, "description"),
    })
  }
  const num = (tag: string) => {
    const v = xmlText(xml, tag)
    return v !== null && /^\d+$/.test(v) ? Number(v) : null
  }
  return { cards, total: num("totalResults"), totalPages: num("totalPages") }
}

// ------------------------------------------------------------------ advert page (HTML)

export type ApplyState = "open" | "closed" | "unknown"

export interface JobDetail {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  url: string
  closingDate: string | null
  payScheme: string | null
  band: string | null
  salary: string | null
  contractType: string | null
  workingPattern: string | null
  employerReference: string | null
  /** Job summary + main duties + about us + responsibilities + person specification, as rendered text. */
  description: string | null
  summary: string | null
  mainDuties: string | null
  aboutUs: string | null
  responsibilities: string | null
  personSpecification: string | null
  applyUrl: string | null
  applyState: ApplyState
  /** false only when the page says the advert is closed. */
  isActive: boolean
}

const MONTHS: Record<string, string> = {
  january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
  july: "07", august: "08", september: "09", october: "10", november: "11", december: "12",
}

/** "29 December 2026" (anywhere in the text) -> "2026-12-29". */
export function parseUkDate(text: string | null): string | null {
  const m = text?.match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/)
  if (!m) return null
  const mm = MONTHS[m[2].toLowerCase()]
  return mm ? `${m[3]}-${mm}-${m[1].padStart(2, "0")}` : null
}

/** Rendered text of an HTML fragment, keeping paragraphs, list items and headings as lines. */
function blockText(html: string): string | null {
  const withBreaks = visibleHtml(html)
    .replace(/\s+/g, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<h[1-6]\b[^>]*>/gi, "\n\n")
    .replace(/<\/(p|li|ul|ol|div|h\d)>/gi, "\n")
  const text = withBreaks
    .split("\n")
    .map((line) => (line.startsWith("- ") ? "- " + clean(line.slice(2)) : clean(line)))
    .filter((line, i, all) => line !== "- " && (line !== "" || (i > 0 && all[i - 1] !== "")))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  return text || null
}

/** HTML from an element with the given id up to the next section boundary. */
function sectionById(html: string, id: string): string | null {
  const open = new RegExp(`<[a-zA-Z][^>]*\\bid="${id}"[^>]*>`).exec(html)
  if (!open) return null
  const start = open.index + open[0].length
  const rest = html.slice(start)
  const stop = rest.search(/<h2\b|<h3\b|<details\b/i)
  return stop === -1 ? rest : rest.slice(0, stop)
}

/** Text of the first <p> after an <h3> whose visible text is `label` (the "Details" list). */
function afterHeading(html: string, label: string): string | null {
  const re = /<h3\b[^>]*>([\s\S]*?)<\/h3>\s*(?:<p\b[^>]*>([\s\S]*?)<\/p>)?/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    if (clean(m[1]).toLowerCase() === label.toLowerCase()) {
      return m[2] !== undefined ? clean(m[2]) || null : null
    }
  }
  return null
}

function textById(html: string, id: string): string | null {
  const m = new RegExp(`<[a-zA-Z][^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)</`).exec(html)
  return m ? clean(m[1]) || null : null
}

/** The first "Person Specification" block, up to the next <h2>. */
function personSpec(html: string): string | null {
  const h2 = /<h2\b[^>]*>\s*Person Specification\s*<\/h2>/i.exec(html)
  if (!h2) return null
  const rest = html.slice(h2.index + h2[0].length)
  const stop = rest.search(/<h2\b|<details\b/i)
  return blockText(stop === -1 ? rest : rest.slice(0, stop))
}

/** Parse a public advert page. The page repeats its sections for mobile; the first copy wins. */
export function parseAdvert(page: string, reference: string): JobDetail {
  const html = visibleHtml(page)
  // visibleHtml fails closed: an unclosed hidden element swallows the rest of the page. Say so
  // rather than return an advert with most fields silently null.
  const end = /<\/(?:body|html)\s*>/i
  if (end.test(page) && !end.test(html)) {
    throw new Error("The advert page has an unclosed hidden element, so its visible text could not be read safely")
  }
  const title = textById(html, "heading") ?? "(untitled)"
  const company = textById(html, "employer_name")
  const town = textById(html, "employer_town")
  const county = textById(html, "employer_county")
  const postcode = textById(html, "employer_postcode")
  const location = [town, county, postcode].filter(Boolean).join(", ") || null

  const closingText = textById(html, "closing_date")
  const summary = blockText(sectionById(html, "job_overview") ?? "")
  const mainDuties = blockText(sectionById(html, "job_description") ?? "")
  const aboutUs = blockText(sectionById(html, "about_organisation") ?? "")
  const responsibilities = blockText(sectionById(html, "job_description_large") ?? "")
  const personSpecification = personSpec(html)

  const parts: string[] = []
  if (summary) parts.push(`Job summary\n${summary}`)
  if (mainDuties) parts.push(`Main duties of the job\n${mainDuties}`)
  if (aboutUs) parts.push(`About us\n${aboutUs}`)
  if (responsibilities) parts.push(`Job responsibilities\n${responsibilities}`)
  if (personSpecification) parts.push(`Person specification\n${personSpecification}`)

  const apply = /<a\b[^>]*\bid="apply[^"]*"[^>]*\bhref="([^"]+)"/i.exec(html)
    ?? /<a\b[^>]*\bhref="([^"]+)"[^>]*\bid="apply[^"]*"/i.exec(html)
  let applyUrl: string | null = null
  if (apply) {
    try {
      const href = new URL(decodeHtmlEntities(apply[1]), ORIGIN)
      applyUrl = href.protocol === "https:" || href.protocol === "http:" ? href.toString() : null
    } catch {
      applyUrl = null
    }
  }
  const top = html.slice(0, Math.max(0, html.search(/\bid="job_overview"/)) || html.length)
  let applyState: ApplyState = "unknown"
  if (/this (?:job|vacancy|advert) (?:is|has) (?:now )?closed|no longer accepting applications/i.test(clean(top))) {
    applyState = "closed"
  } else if (applyUrl) {
    applyState = "open"
  }

  return {
    id: reference,
    title,
    company,
    location,
    date: parseUkDate(afterHeading(html, "Date posted")),
    url: advertUrl(reference),
    closingDate: parseUkDate(closingText),
    payScheme: afterHeading(html, "Pay scheme"),
    band: afterHeading(html, "Band"),
    salary: afterHeading(html, "Salary"),
    contractType: afterHeading(html, "Contract"),
    workingPattern: afterHeading(html, "Working pattern"),
    employerReference: afterHeading(html, "Reference number"),
    description: parts.length ? parts.join("\n\n") : null,
    summary,
    mainDuties,
    aboutUs,
    responsibilities,
    personSpecification,
    applyUrl,
    applyState,
    isActive: applyState !== "closed",
  }
}

// ------------------------------------------------------------------ flag value maps

/** --band value -> feed payBandFilter. Values from the NHS Jobs search form (2026-12-12). */
export const BANDS: Record<string, string> = {
  "2": "BAND_2", "3": "BAND_3", "4": "BAND_4", "5": "BAND_5", "6": "BAND_6", "7": "BAND_7",
  "8a": "BAND_8A", "8b": "BAND_8B", "8c": "BAND_8C", "8d": "BAND_8D", "9": "BAND_9",
  consultant: "CONSULTANT", "doctor-other": "DOCTOR_OTHER", "foundation-doctor": "FOUNDATION_DOCTOR",
  specialist: "SPECIALIST", "specialty-doctor": "SPECIALTY_DOCTOR", "specialty-registrar": "SPECIALTY_REGISTRAR",
  "very-senior-manager": "VERY_SENIOR_MANAGER",
}

/** --staff-group value -> feed staffGroup. */
export const STAFF_GROUPS: Record<string, string> = {
  admin: "ADMINISTRATIVE_AND_CLERICAL",
  "allied-health": "ALLIED_HEALTH_PROF",
  "clinical-services": "CLINICAL_SERVICES",
  estates: "ESTATES_AND_ANCILLARY",
  "healthcare-scientists": "HEALTHCARE_SCIENTISTS",
  medical: "MEDICAL_AND_DENTAL",
  nursing: "NURSING_AND_MIDWIFERY_REGD",
  "scientific-technical": "PROF_SCIENTIFIC_AND_TECHNICAL",
  students: "STUDENTS",
}

/** --contract value -> feed contractType. */
export const CONTRACTS: Record<string, string> = {
  apprenticeship: "Apprenticeship", bank: "Bank", "fixed-term": "Fixed-Term", honorary: "Honorary",
  locum: "Locum", "nhs-reservist": "NHS Reservist", permanent: "Permanent", secondment: "Secondment",
  training: "Training", voluntary: "Voluntary",
}

/** --pattern value -> feed workingPattern (the feed already uses these slugs). */
export const PATTERNS = new Set([
  "annualised-hours", "compressed-hours", "flexible-working", "full-time", "job-share",
  "part-time", "remote-working", "term-time-hours",
])

/** --sort value -> feed sort. */
export const SORTS: Record<string, string> = {
  newest: "publicationDateDesc",
  closing: "closingDate",
  "salary-high": "salaryDesc",
  "salary-low": "salaryAsc",
  distance: "distance",
}

/** --jobage N -> publishedFrom, the date N days before `now` (UTC), YYYY-MM-DD. */
export function publishedFrom(days: number, now: Date = new Date()): string {
  const d = new Date(now.getTime() - days * 86400000)
  return d.toISOString().slice(0, 10)
}
