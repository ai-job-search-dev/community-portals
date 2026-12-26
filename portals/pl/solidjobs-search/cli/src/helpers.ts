// Data source: SOLID.Jobs' official public REST API (https://solid.jobs/api-ofert-pracy).
// No account, key or OAuth - only a self-chosen `campaign` identifier the portal
// uses for traffic analytics. Search is one JSON request; the API has no
// single-offer endpoint, so detail reads the offer page's schema.org JobPosting
// JSON-LD block instead (robots.txt allows both).

export const API_BASE = "https://solid.jobs/public-api/offers"
export const SITE_BASE = "https://solid.jobs"
export const CAMPAIGN = "ai-job-search-cli"

export const DIVISIONS = ["IT", "Engineering", "Marketing", "Sales", "HR", "Logistics", "Finances", "Other"]
export const EXPERIENCES = ["Intern", "Junior", "Regular", "Senior"]

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

const UA = "Mozilla/5.0 (compatible; solidjobs-cli/1.0)"

/** An HTTP failure that carries the response body, so a 400 can explain itself. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

/**
 * Fetch with exponential backoff and jitter on 429/5xx. Returns "" on a 404.
 * The API documents 300 requests/minute per IP and a clear 429 beyond that.
 */
export async function fetchText(url: string, accept: string): Promise<string> {
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "pl-PL,pl;q=0.9,en;q=0.8" },
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    })
    if (response.status === 429 || response.status >= 500) {
      if (attempt === maxRetries) {
        throw new HttpError(response.status, `Request failed: ${response.status} ${response.statusText}`)
      }
      const jitter = Math.floor(Math.random() * 500)
      await new Promise((r) => setTimeout(r, delay + jitter))
      delay = Math.min(delay * 2, 8000)
      continue
    }
    if (response.status === 404) return ""
    if (!response.ok) {
      const body = (await response.text()).trim().slice(0, 300)
      throw new HttpError(response.status, `Request failed: ${response.status} ${response.statusText}${body ? ` - ${body}` : ""}`)
    }
    return response.text()
  }
  throw new Error("Request failed after max retries")
}

// ---------------------------------------------------------------- output safety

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

// HTML's whitespace, which is also CSS's. JavaScript's \s takes the no-break
// space and other Unicode spaces too, which HTML and CSS read as ordinary
// characters.
const WS = String.raw`[\t\n\f\r ]`
const TAG_SEP = String.raw`[\t\n\f\r /]`

// A tag's attributes, as the HTML tokenizer reads them. A name starts with any
// character but whitespace, `/` or `>` (`=` included) and runs to whitespace,
// `/`, `>` or `=`. A value follows `=`: quoted, where a quote left open runs to
// the end of the input; unquoted, starting with neither a quote nor whitespace
// and running to whitespace or `>`, quotes included; or missing, right before
// `>` or the end. A quote anywhere else is an ordinary character. Every part
// matches as much as it can, and no two of them can start at the same
// character, so any input has one parse and a failed match (ATTRS before a bare
// `>`) backtracks in linear time.
const ATTR_NAME = String.raw`[^\t\n\f\r />][^\t\n\f\r />=]*(?![^\t\n\f\r />=])`
const ATTR_VALUE = String.raw`"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\t\n\f\r >"'][^\t\n\f\r >]*(?![^\t\n\f\r >])|(?=>|$)`
const ATTRS = String.raw`(?:${WS}|/|${ATTR_NAME}(?:${WS}*=${WS}*(?:${ATTR_VALUE})|(?!${WS}*=)))*`
// A tag ends at `>`, or at the end of the input when it is left open.
const TAG_END = String.raw`(?:>|$)`

// As in the HTML tokenizer, a tag name runs from an ASCII letter up to
// whitespace, `/` or `>`, so `my_el` and `w:p` are names too. A name never
// takes those characters, so where it ends is never in doubt.
const TAG_NAME = String.raw`[a-zA-Z][^\t\n\f\r />]*`

// One attribute and its value, read as ATTRS reads them.
const ATTRIBUTE = new RegExp(String.raw`(${ATTR_NAME})(?:${WS}*=${WS}*(?:"([^"]*)"?|'([^']*)'?|([^\t\n\f\r >]*)))?`, "g")

// Elements whose content is raw text a browser never renders: scripts and
// styles, the fallback inside <iframe>/<noembed>/<noframes>, and <noscript>,
// which shows only with scripting off.
const RAW_TEXT_TAGS = new Set(["script", "style", "iframe", "noembed", "noframes", "noscript"])

/**
 * Where a raw-text element ends: past its close tag, or at the end of the input
 * when it has none. After `<!--` in a script, a nested `<script>` takes the next
 * `</script>` for itself, until `-->`: a browser still reads
 * `<script><!--<script></script>` as script.
 */
function rawTextEnd(html: string, name: string, from: number): number {
  const mark = new RegExp(String.raw`<!--|-->|<(/?)${name}(?=${TAG_SEP}|>)`, "gi")
  mark.lastIndex = from
  let inComment = false
  let nested = false
  let m: RegExpExecArray | null
  while ((m = mark.exec(html)) !== null) {
    if (m[0] === "-->") {
      inComment = nested = false
    } else if (m[0] === "<!--") {
      inComment = name === "script"
      mark.lastIndex -= 2 // the dashes of `<!-->` open and close it
    } else if (m[1] && !nested) {
      const rest = new RegExp(ATTRS + TAG_END, "y")
      rest.lastIndex = mark.lastIndex
      return rest.exec(html) ? rest.lastIndex : html.length
    } else {
      nested = !m[1] && inComment
    }
  }
  return html.length
}

/**
 * Drop comments, raw-text blocks, and a tag left open at the end of the input
 * (a browser drops that tag and everything after it). Whole tags are read in
 * one pass, so `<iframe>` or `<!--` inside a quoted attribute value is text.
 */
function dropNeverRendered(html: string): string {
  const token = new RegExp(String.raw`<!--[\s\S]*?(?:-->|$)|<(/?)(${TAG_NAME})(?:${TAG_SEP}${ATTRS})?(>|$)`, "g")
  const kept: string[] = []
  let from = 0
  let m: RegExpExecArray | null
  while ((m = token.exec(html)) !== null) {
    const name = m[2]?.toLowerCase()
    const closed = m[3] === ">"
    if (name !== undefined && closed && (m[1] || !RAW_TEXT_TAGS.has(name))) continue
    let end = token.lastIndex
    if (name !== undefined && closed) {
      end = rawTextEnd(html, name, end)
      token.lastIndex = end
    }
    kept.push(html.slice(from, m.index))
    from = end
  }
  kept.push(html.slice(from))
  return kept.join("")
}

// Every named character reference that decodes to ASCII. With numeric
// references, these are all a hiding declaration can be spelled with.
const ASCII_REFS = new Map(Object.entries({
  Tab: "\t", NewLine: "\n", excl: "!", quot: '"', QUOT: '"', num: "#", dollar: "$", percnt: "%",
  amp: "&", AMP: "&", apos: "'", lpar: "(", rpar: ")", ast: "*", midast: "*", plus: "+",
  comma: ",", period: ".", sol: "/", colon: ":", semi: ";", lt: "<", LT: "<", equals: "=",
  gt: ">", GT: ">", quest: "?", commat: "@", lsqb: "[", lbrack: "[", bsol: "\\", rsqb: "]",
  rbrack: "]", Hat: "^", lowbar: "_", UnderBar: "_", grave: "`", DiacriticalGrave: "`",
  lcub: "{", lbrace: "{", verbar: "|", vert: "|", VerticalLine: "|", rcub: "}", rbrace: "}",
  fjlig: "fj",
}))

/**
 * Decode the character references in an attribute value that can matter to CSS,
 * as a browser does before CSS reads it. The oldest names also work without
 * their `;`, unless `=` or a letter or digit follows.
 */
function decodeAttrValue(value: string): string {
  const ref = /&(?:#[xX]([0-9a-fA-F]+);?|#([0-9]+);?|([a-zA-Z][a-zA-Z0-9]*);|(quot|QUOT|amp|AMP|lt|LT|gt|GT)(?![a-zA-Z0-9=]))/g
  return value.replace(ref, (whole, hex, dec, name, legacy) => {
    if (name !== undefined || legacy !== undefined) return ASCII_REFS.get(name ?? legacy) ?? whole
    const cp = hex !== undefined ? parseInt(hex, 16) : parseInt(dec, 10)
    return String.fromCodePoint(cp > 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff) ? cp : 0xfffd)
  })
}

/**
 * An inline style as the CSS tokenizer splits it: escapes decoded, each comment
 * read as a space, and strings and unquoted `url(...)` emptied, since nothing
 * inside them starts a declaration. It reads left to right, one character at a
 * time, so that a quote or `/*` counts only where a browser counts it, and so
 * that a long style takes linear time.
 */
function readInlineCss(css: string): string {
  const out: string[] = []
  const escape = /\\(?:([0-9a-fA-F]{1,6})[\t\n ]?|([^\n])|$)/y
  const quoteNext = /[\t\n ]*["']/y
  // The index of the first unescaped `end` (or newline, in a string) from `at` on.
  const skipTo = (end: string, at: number, inString: boolean): number => {
    while (at < css.length && css[at] !== end && !(inString && css[at] === "\n")) at += css[at] === "\\" ? 2 : 1
    return at
  }
  let i = 0
  while (i < css.length) {
    const c = css[i]
    if (c === "\\") {
      // An escaped character is part of a name, whatever it is, so one that
      // cannot spell a hiding declaration becomes a stand-in letter.
      escape.lastIndex = i
      const m = escape.exec(css)
      const cp = m?.[1] ? parseInt(m[1], 16) : (m?.[2]?.charCodeAt(0) ?? 0)
      out.push(!m ? c : cp < 0x80 && /[-_a-zA-Z0-9]/.test(String.fromCharCode(cp)) ? String.fromCharCode(cp) : "\ufffd")
      i = m ? escape.lastIndex : i + 1
    } else if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2)
      out.push(" ")
      i = end < 0 ? css.length : end + 2
    } else if (c === '"' || c === "'") {
      // A newline ends a string too, and is not part of it.
      const end = skipTo(c, i + 1, true)
      out.push('"')
      i = css[end] === c ? end + 1 : end
    } else {
      out.push(c)
      i++
      // `url(` takes everything up to `)`, unless a quoted string follows.
      quoteNext.lastIndex = i
      if (c === "(" && /(?:^|[^-_a-zA-Z0-9#@\u0080-\uffff])url\($/i.test(out.slice(-5).join("")) && !quoteNext.test(css)) {
        i = skipTo(")", i, false)
      }
    }
  }
  return out.join("")
}

// A declaration starts the style or follows `;`, or `}` after an at-rule's
// block. The keyword must end there: `none-block` or `none\9` is another,
// invalid value, which a browser ignores.
const HIDING_STYLE = new RegExp(
  String.raw`(?:^|[;}])${WS}*(?:display${WS}*:${WS}*none|visibility${WS}*:${WS}*hidden|mso-hide${WS}*:${WS}*all)(?![-_a-zA-Z0-9\\]|[^\0-\x7F])`,
  "i",
)

/**
 * Whether an inline style hides its element, read as a browser reads it:
 * character references decoded first, so `display&#58;none` hides, then CSS's
 * newlines (a carriage return or form feed is one) and tokens. Brackets are not
 * tracked, so a hiding declaration inside `(...)` counts, though a browser
 * ignores it: that drops visible text, the safe side.
 */
function isHidingStyle(style: string): boolean {
  const css = decodeAttrValue(style.replace(/\r\n?/g, "\n")).replace(/\r\n?|\f/g, "\n").replace(/\0/g, "\ufffd")
  return HIDING_STYLE.test(readInlineCss(css))
}

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

/** Whether an opening tag's attributes keep it from rendering: `hidden`, or an inline style that hides it. */
function isHiddenTag(attrs: string): boolean {
  for (const m of attrs.matchAll(ATTRIBUTE)) {
    const name = m[1].toLowerCase()
    if (name === "hidden") return true
    if (name === "style" && isHidingStyle(m[2] ?? m[3] ?? m[4] ?? "")) return true
  }
  return false
}

/**
 * Drop markup a browser never renders - comments (including Word's
 * conditional ones), <script>/<style> blocks, the fallback content of
 * <iframe>/<noembed>/<noframes>/<noscript>, <template> content, a tag left
 * open at the end, and elements marked hidden - before tags are stripped. A
 * plain tag strip keeps their text, which hands the model words the posting's
 * reader never saw. CSS-only tricks (off-screen, zero font size) need a
 * renderer and are not caught here.
 */
export function visibleHtml(html: string): string {
  const src = dropNeverRendered(html)
  // One pass, collecting what is kept: slicing the string per hidden element
  // would make a page full of them quadratic. HTML lets `/` separate the name
  // from the first attribute (`<div/hidden>`).
  const open = new RegExp(`<(${TAG_NAME})(${TAG_SEP}${ATTRS})?${TAG_END}`, "g")
  const kept: string[] = []
  let from = 0
  let m: RegExpExecArray | null
  while ((m = open.exec(src)) !== null) {
    const tag = m[1].toLowerCase()
    // <template> content is parsed like any markup but never rendered.
    if (tag !== "template" && !(m[2] && isHiddenTag(m[2]))) continue
    let end = open.lastIndex
    if (!VOID_TAGS.has(tag)) {
      // Skip to the matching close tag, counting nested same-name elements; a
      // `/>` does not close a non-void element. An unclosed hidden element runs
      // to the end: failing closed drops visible text, failing open would leak
      // the hidden text. Every tag is matched whole, so a close tag inside a
      // quoted attribute is skipped, and by its whole name, so `</div_x>` does
      // not close a <div>. Template content is a fragment of its own, so no
      // tag inside it closes the hidden element.
      const same = new RegExp(`<(/?)(${TAG_NAME})(?:${TAG_SEP}${ATTRS})?${TAG_END}`, "g")
      same.lastIndex = end
      end = src.length
      let depth = 1
      let templates = 0
      let s: RegExpExecArray | null
      while ((s = same.exec(src)) !== null) {
        const name = s[2].toLowerCase()
        if (name === "template" && tag !== "template") {
          templates = Math.max(0, templates + (s[1] ? -1 : 1))
          continue
        }
        if (templates > 0 || name !== tag) continue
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

// ---------------------------------------------------------------- text

function numericEntity(cp: number): string {
  return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:(amp|lt|gt|quot|apos|nbsp)|#(\d+)|#[xX]([0-9a-fA-F]+));/g, (_match, name, dec, hex) => {
    if (name) return NAMED_ENTITIES[name]!
    return numericEntity(dec !== undefined ? parseInt(dec, 10) : parseInt(hex, 16))
  })
}

/** HTML description -> readable text, keeping paragraph and list breaks. */
export function htmlToText(html: string): string {
  // Markup a browser never renders (script/style/template, comments, hidden
  // elements) must not reach the output as text.
  let text = visibleHtml(html)
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|li|ul|ol|div|h\d)>/gi, "\n")
  let previous: string
  do {
    previous = text
    // Stray "<" and "/" go with the tag they precede, so a pass never rebuilds a tag for the next one.
    text = text.replace(/<[<\/]*[a-zA-Z](?:[^>"']|"[^"]*"|'[^']*')*>/g, "")
  } while (text !== previous)
  return decodeHtmlEntities(text)
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(?=- )/g, "\n") // list items stay on consecutive lines
    .trim()
}

// ---------------------------------------------------------------- search

export interface Salary {
  from: number | null
  to: number | null
  currency: string | null
  period: string | null
  employmentType: string | null
}

export interface JobResult {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  url: string
  workplaceType: "remote" | "hybrid" | "onsite"
  experienceLevel: string | null
  category: string | null
  subCategory: string | null
  salary: Salary | null
  secondarySalary: Salary | null
  deadline: string | null
  skills: string[]
  languages: string[]
}

interface ApiSalary {
  from?: number | null
  to?: number | null
  currency?: string | null
  period?: string | null
  employmentType?: string | null
}

interface ApiJob {
  title?: string
  category?: string | null
  subCategory?: string | null
  company?: string | null
  salary?: ApiSalary | null
  secondarySalary?: ApiSalary | null
  locations?: string[] | null
  isRemote?: boolean
  isHybrid?: boolean
  url?: string
  experienceLevel?: string | null
  skills?: { name?: string; level?: string }[] | null
  languages?: { name?: string; level?: string }[] | null
  validFrom?: string | null
  validTo?: string | null
}

export interface ApiPage {
  pageIndex: number
  pageSize: number
  totalCount: number
  totalPages: number
  jobs: unknown[]
}

/**
 * The offer's short code: `/o/<code>` is the portal's stable short link. The API
 * appends the campaign as a trailing segment (`/o/<code>/<campaign>`), which is
 * dropped so stored URLs stay campaign-free.
 */
/** An offer short code, as emitted by `search` and accepted by `detail <id>`. */
export const OFFER_CODE = /^[a-z0-9]+$/i

export function codeFromUrl(url: string): string | null {
  const m = url.match(/^https?:\/\/(?:www\.)?solid\.jobs\/o\/([a-z0-9]+)(?:[/?#]|$)/i)
  return m ? m[1] : null
}

function salary(s: ApiSalary | null | undefined): Salary | null {
  if (!s || (s.from == null && s.to == null)) return null
  return {
    from: s.from ?? null,
    to: s.to ?? null,
    currency: s.currency ?? null,
    period: s.period ?? null,
    employmentType: s.employmentType ?? null,
  }
}

function isoDate(v: string | null | undefined): string | null {
  return v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null
}

/**
 * Map one API job. Each job is mapped independently (the API analogue of
 * chunked card parsing), so one malformed entry is skipped, never fatal.
 */
export function parseJob(raw: unknown): JobResult | null {
  if (!raw || typeof raw !== "object") return null
  const j = raw as ApiJob
  const title = typeof j.title === "string" ? decodeHtmlEntities(j.title.trim()) : ""
  const code = typeof j.url === "string" ? codeFromUrl(j.url) : null
  if (!title || !code) return null
  const locations = (Array.isArray(j.locations) ? j.locations : []).filter(
    (l): l is string => typeof l === "string" && l.trim() !== "",
  )
  const workplaceType = j.isRemote ? "remote" : j.isHybrid ? "hybrid" : "onsite"
  return {
    id: code,
    title,
    company: typeof j.company === "string" && j.company.trim() ? decodeHtmlEntities(j.company.trim()) : null,
    location: locations.length ? locations.join(", ") : workplaceType === "remote" ? "Remote" : null,
    date: isoDate(j.validFrom),
    url: `${SITE_BASE}/o/${code}`,
    workplaceType,
    experienceLevel: j.experienceLevel ?? null,
    category: j.category ?? null,
    subCategory: j.subCategory ?? null,
    salary: salary(j.salary),
    secondarySalary: salary(j.secondarySalary),
    deadline: isoDate(j.validTo),
    skills: (Array.isArray(j.skills) ? j.skills : [])
      .map((s) => s?.name)
      .filter((n): n is string => typeof n === "string"),
    languages: (Array.isArray(j.languages) ? j.languages : [])
      .filter((l) => typeof l?.name === "string")
      .map((l) => (l.level ? `${l.name} (${l.level})` : (l.name as string))),
  }
}

export function parseApiPage(body: string): { page: ApiPage; results: JobResult[] } {
  let data: ApiPage
  try {
    data = JSON.parse(body) as ApiPage
  } catch {
    throw new Error("API returned a non-JSON response")
  }
  if (!data || !Array.isArray(data.jobs)) throw new Error("API response has no jobs array")
  const results: JobResult[] = []
  for (const raw of data.jobs) {
    const job = parseJob(raw)
    if (job) results.push(job)
  }
  return { page: data, results }
}

/** Keep jobs published within `days` days. Jobs with no date are kept, never silently dropped. */
export function withinDays(job: { date: string | null }, days: number, now = Date.now()): boolean {
  if (!job.date) return true
  const t = Date.parse(job.date + "T00:00:00Z")
  if (Number.isNaN(t)) return true
  // `date` is day-granular, so compare calendar days: an offer dated on the
  // cutoff's own day may be only hours old and must be kept. Comparing its
  // midnight against now - N*24h dropped yesterday's offers under --jobage 1.
  const cutoffDay = new Date(now - days * 86400_000).toISOString().slice(0, 10)
  return job.date.slice(0, 10) >= cutoffDay
}

export function formatSalary(s: Salary | null): string {
  if (!s) return "—"
  const k = (n: number | null) => (n == null ? "?" : n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n))
  const unit = s.period === "Hour" ? "/h" : s.period === "Month" ? "/m" : ""
  return `${k(s.from)}-${k(s.to)} ${s.currency ?? ""}${unit} ${s.employmentType ?? ""}`.replace(/\s+/g, " ").trim()
}

// ---------------------------------------------------------------- detail

export interface JobDetail {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  url: string
  remote: boolean
  employmentType: string | null
  salary: Salary | null
  deadline: string | null
  experienceMonths: number | null
  skills: string[]
  description: string | null
  isActive: boolean
}

type Json = Record<string, unknown>

function asObj(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null
}

/** Find the schema.org JobPosting among the page's JSON-LD blocks. */
export function extractJobPosting(html: string): Json | null {
  const re = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]) as unknown
      const items = Array.isArray(parsed) ? parsed : [parsed]
      for (const item of items) {
        const o = asObj(item)
        if (o && o["@type"] === "JobPosting") return o
      }
    } catch {
      // one malformed block must not hide the others
    }
  }
  return null
}

/** The offer's own `isExpired` flag from the page's `ng-state` JSON, or null when absent/unreadable. */
export function transferStateExpired(html: string): boolean | null {
  const m = /<script\b[^>]*\bid="ng-state"[^>]*>([\s\S]*?)<\/script>/i.exec(html)
  if (!m) return null
  let root: unknown
  try {
    root = JSON.parse(m[1])
  } catch {
    return null
  }
  const stack: unknown[] = [root]
  while (stack.length) {
    const v = stack.pop()
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push(v[i])
    } else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>
      if (typeof o.isExpired === "boolean") return o.isExpired
      for (const k of Object.keys(o).reverse()) stack.push(o[k])
    }
  }
  return null
}

export function parseJobDetail(html: string, id: string, pageUrl: string, now = Date.now()): JobDetail | null {
  const jp = extractJobPosting(html)
  if (!jp) return null

  const places = Array.isArray(jp.jobLocation) ? jp.jobLocation : jp.jobLocation ? [jp.jobLocation] : []
  const cities = places
    .map((p) => str(asObj(asObj(p)?.address)?.addressLocality))
    .filter((c): c is string => c !== null)
  const remote = jp.jobLocationType === "TELECOMMUTE"

  const base = asObj(jp.baseSalary)
  const value = asObj(base?.value)
  const sal: Salary | null =
    value && (typeof value.minValue === "number" || typeof value.maxValue === "number")
      ? {
          from: typeof value.minValue === "number" ? value.minValue : null,
          to: typeof value.maxValue === "number" ? value.maxValue : null,
          currency: str(base?.currency),
          period: value.unitText === "HOUR" ? "Hour" : value.unitText === "MONTH" ? "Month" : str(value.unitText),
          employmentType: str(jp.employmentType),
        }
      : null

  const exp = asObj(jp.experienceRequirements)
  const desc = str(jp.description)
  const skills = typeof jp.skills === "string" ? jp.skills.split(",").map((s) => s.trim()).filter(Boolean) : []

  // The page's Angular transfer state carries the offer's own expiry flag; a
  // past validThrough is the fallback signal when that flag is absent. The flag
  // is read from the parsed ng-state JSON by key, never by scanning page text:
  // the offer description is employer-controlled and can contain `"isExpired"`.
  const expiredFlag = transferStateExpired(html)
  const deadline = isoDate(str(jp.validThrough))
  // Compare the full validThrough instant. A date-only value runs to the end of
  // that day (UTC); a timestamp is exact, so an offer that closed at 09:00 is
  // not reported active until midnight.
  const rawThrough = str(jp.validThrough)
  let throughMs = rawThrough ? Date.parse(rawThrough) : NaN
  if (rawThrough && /^\d{4}-\d{2}-\d{2}$/.test(rawThrough)) throughMs += 86399999
  const pastDeadline = Number.isFinite(throughMs) && throughMs < now
  const isActive = expiredFlag !== true && !pastDeadline

  return {
    id,
    title: decodeHtmlEntities(str(jp.title) ?? "(untitled)"),
    company: str(asObj(jp.hiringOrganization)?.name),
    location: cities.length ? cities.join(", ") : remote ? "Remote" : null,
    date: isoDate(str(jp.datePosted)),
    url: pageUrl,
    remote,
    employmentType: str(jp.employmentType),
    salary: sal,
    deadline,
    experienceMonths: typeof exp?.monthsOfExperience === "number" ? exp.monthsOfExperience : null,
    skills,
    description: desc ? htmlToText(desc) : null,
    isActive,
  }
}
