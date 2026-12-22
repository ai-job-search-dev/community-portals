// Data source: bulldogjob.pl public job pages. No authentication required.
// The site is a Next.js app: every list and detail page embeds its data as JSON in
// <script id="__NEXT_DATA__"> (props.pageProps), so we parse that JSON instead of the
// HTML markup. Listings live in pageProps.jobs; a detail page's full posting lives in
// pageProps.__APOLLO_STATE__ under a "Job:<id>" key.

export const BASE_URL = "https://bulldogjob.pl"
export const LIST_URL = `${BASE_URL}/companies/jobs`
/** The portal serves up to 50 offers per list page (perPage in its own Apollo query). */
export const PAGE_SIZE = 50

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

export class PortalError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
  }
}

const UA = "Mozilla/5.0 (compatible; bulldogjob-cli/1.0)"

/** Fetch HTML with exponential backoff on 429/5xx. Returns "" on a 404. */
export async function htmlFetch(url: string): Promise<string> {
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pl,en;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 429 || response.status >= 500) {
      if (attempt === maxRetries) {
        const msg = `Request failed: ${response.status} ${response.statusText}`
        throw response.status === 429 ? new PortalError(msg, "RATE_LIMITED") : new Error(msg)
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


/**
 * Convert a Unicode code point to a string. Uses `fromCodePoint` (not
 * `fromCharCode`) so supplementary-plane code points (e.g. emoji, U+1F600)
 * decode correctly, and drops out-of-range values instead of throwing.
 */
function numericEntity(cp: number): string {
  return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

/**
 * Decode HTML entities in a single pass, so `&amp;lt;` becomes the literal text
 * `&lt;` rather than being decoded a second time into `<`. Numeric references
 * are decimal (&#233;) or hexadecimal (&#xE9;); an out-of-range value is dropped
 * rather than thrown.
 */
function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:(amp|lt|gt|quot|apos|nbsp)|#(\d+)|#[xX]([0-9a-fA-F]+));/g, (_match, name, dec, hex) => {
    if (name) return NAMED_ENTITIES[name]!
    return numericEntity(dec !== undefined ? parseInt(dec, 10) : parseInt(hex, 16))
  })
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

function stripTags(html: string): string {
  return visibleHtml(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
}

function clean(html: string): string {
  return decodeHtmlEntities(stripTags(html))
}


// ---------------------------------------------------------------------------
// bulldogjob-specific parsing
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>

function isObj(v: unknown): v is Json {
  return v !== null && typeof v === "object" && !Array.isArray(v)
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

/** Pull props.pageProps out of the embedded __NEXT_DATA__ JSON. Throws PARSE_FAILED if the markup changed. */
export function extractPageProps(html: string): Json {
  const open = html.indexOf('<script id="__NEXT_DATA__"')
  const start = open === -1 ? -1 : html.indexOf(">", open)
  const end = start === -1 ? -1 : html.indexOf("</script>", start)
  if (end === -1) throw new PortalError("__NEXT_DATA__ block not found - bulldogjob markup changed", "PARSE_FAILED")
  let data: unknown
  try {
    data = JSON.parse(html.slice(start + 1, end))
  } catch {
    throw new PortalError("__NEXT_DATA__ is not valid JSON - bulldogjob markup changed", "PARSE_FAILED")
  }
  const props = isObj(data) && isObj(data.props) ? data.props : null
  const pageProps = props && isObj(props.pageProps) ? props.pageProps : null
  if (!pageProps) throw new PortalError("pageProps missing from __NEXT_DATA__ - bulldogjob markup changed", "PARSE_FAILED")
  return pageProps
}

export interface JobCard {
  id: string
  title: string
  company: string | null
  location: string | null
  /** Publication day (YYYY-MM-DD). Null on list pages; filled by --dates / --jobage from the detail page. */
  date: string | null
  postedAt: string | null
  url: string
  remote: boolean
  level: string | null
  employmentType: string | null
  contracts: string[]
  salary: string | null
  tags: string[]
}

export const jobUrl = (id: string): string => `${LIST_URL}/${id}`

function salaryText(v: unknown, show: unknown): string | null {
  if (show === false || !isObj(v) || v.hidden === true) return null
  const money = str(v.money)
  return money ? [money, str(v.currency)].filter(Boolean).join(" ") : null
}

function contractsOf(j: Json): string[] {
  const out: string[] = []
  if (j.contractB2b === true) out.push("B2B")
  if (j.contractEmployment === true) out.push("employment")
  if (j.contractOther) out.push("other")
  return out
}

/** Parse one list-page job. Returns null when the entry lacks an id or title. */
export function parseCard(raw: unknown): JobCard | null {
  if (!isObj(raw)) return null
  const id = str(raw.id)
  const title = str(raw.position)
  if (!id || !title) return null
  const remote = raw.remote === true
  const city = str(raw.city)
  return {
    id,
    title,
    company: isObj(raw.company) ? str(raw.company.name) : null,
    location: city ?? (remote ? "Remote" : null),
    date: null,
    postedAt: null,
    url: jobUrl(id),
    remote,
    level: str(raw.experienceLevel),
    employmentType: str(raw.employmentType),
    contracts: contractsOf(raw),
    salary: salaryText(raw.denominatedSalaryLong, raw.showSalary),
    tags: Array.isArray(raw.technologyTags) ? raw.technologyTags.filter((t): t is string => typeof t === "string") : [],
  }
}

/** Parse a list page: each job independently, so one malformed entry cannot break the rest. */
export function parseSearch(html: string): { total: number; cards: JobCard[]; rawCount: number } {
  const pp = extractPageProps(html)
  const jobs = Array.isArray(pp.jobs) ? pp.jobs : null
  if (!jobs) throw new PortalError("pageProps.jobs missing - bulldogjob markup changed", "PARSE_FAILED")
  const cards: JobCard[] = []
  for (const raw of jobs) {
    try {
      const card = parseCard(raw)
      if (card) cards.push(card)
    } catch {
      // skip the malformed entry
    }
  }
  const total = typeof pp.totalCount === "number" ? pp.totalCount : cards.length
  return { total, cards, rawCount: jobs.length }
}

export interface JobDetail extends JobCard {
  description: string | null
  deadline: string | null
  workModes: string[]
  workFrom: string[]
  locations: string[]
  minExperienceYears: number | null
  isActive: boolean
}

/** HTML fragment -> readable text, paragraph/list breaks kept as newlines. */
export function htmlToText(html: string): string {
  const withBreaks = visibleHtml(html)
    .replace(/\s+/g, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|ul|ol|div|h\d|tr)>/gi, "\n")
  return withBreaks.split("\n").map(clean).join("\n").replace(/\n{3,}/g, "\n\n").trim()
}

function salaryDetail(j: Json): string | null {
  for (const key of ["b2bSalary", "employmentSalary", "otherSalary"]) {
    const v = j[key]
    if (isObj(v) && v.hidden !== true) {
      const money = str(v.money)
      if (money) {
        const label = key === "b2bSalary" ? "B2B" : key === "employmentSalary" ? "employment" : "other"
        return `${money} ${str(v.currency) ?? ""}`.trim() + ` (${label})`
      }
    }
  }
  return null
}

/** Parse a detail page from its Apollo state. Throws PARSE_FAILED when no Job entry is present. */
export function parseDetail(html: string, id: string): JobDetail {
  const pp = extractPageProps(html)
  const apollo = isObj(pp.__APOLLO_STATE__) ? pp.__APOLLO_STATE__ : null
  // Prefer the entry for the requested offer: the Apollo state may hold other Job
  // entries (related offers), and the first one is not necessarily this one. The
  // key is `Job:<id>`, `Job:<leading number>`, or - when a bare number redirected to
  // the canonical page - `Job:<number>-<slug>`. Only when none is present and the
  // state holds a single Job entry is that one used; with several, refuse.
  const wanted = /^\d+/.exec(id)?.[0]
  const jobKeys = apollo ? Object.keys(apollo).filter((k) => k.startsWith("Job:")) : []
  const exact =
    [`Job:${id}`, ...(wanted ? [`Job:${wanted}`] : [])].find((k) => jobKeys.includes(k)) ??
    (wanted ? jobKeys.find((k) => k.startsWith(`Job:${wanted}-`)) : undefined)
  const key = exact ?? (jobKeys.length === 1 ? jobKeys[0] : undefined)
  const job = apollo && key && isObj(apollo[key]) ? (apollo[key] as Json) : null
  if (!apollo || !job) throw new PortalError("Job entry missing from detail page - bulldogjob markup changed", "PARSE_FAILED")

  const companyRef = isObj(job.company) ? str(job.company.__ref) : null
  const companyObj = companyRef && isObj(apollo[companyRef]) ? (apollo[companyRef] as Json) : null
  const company = companyObj ? str(companyObj.name) : null

  const locations: string[] = []
  if (Array.isArray(job.locations)) {
    for (const l of job.locations) {
      const loc = isObj(l) && isObj(l.location) ? l.location : null
      const city = loc ? (str(loc.cityEn) ?? str(loc.cityPl)) : null
      if (city && !locations.includes(city)) locations.push(city)
    }
  }
  const workModes = Array.isArray(job.workModes) ? job.workModes.filter((x): x is string => typeof x === "string") : []
  const remote = job.remote === true || workModes.includes("full-remote") || workModes.includes("remote")

  const parts: string[] = []
  const salary = salaryDetail(job)
  for (const field of ["details", "requirements", "offer"]) {
    const v = str(job[field])
    if (v) parts.push(htmlToText(v))
  }
  const description = parts.filter(Boolean).join("\n\n") || null

  const published = str(job.publishedAt)
  const ends = str(job.endsAt)
  const date = published ? published.slice(0, 10) : null
  const endsMs = ends ? Date.parse(ends) : NaN
  const isActive = str(job.state) === "published" && !(Number.isFinite(endsMs) && endsMs < Date.now())
  const jobId = str(job.id) ?? id

  return {
    id: jobId,
    title: str(job.position) ?? "(untitled)",
    company,
    location: locations.length ? locations.join(", ") : remote ? "Remote" : null,
    date,
    postedAt: published && Number.isFinite(Date.parse(published)) ? new Date(published).toISOString() : null,
    url: jobUrl(jobId),
    remote,
    level: str(job.experienceLevel),
    employmentType: str(job.employmentType),
    contracts: contractsOf(job),
    salary,
    tags: Array.isArray(job.technologyTags) ? job.technologyTags.filter((t): t is string => typeof t === "string") : [],
    description,
    deadline: ends ? ends.slice(0, 10) : null,
    workModes,
    workFrom: Array.isArray(job.workFrom) ? job.workFrom.filter((x): x is string => typeof x === "string") : [],
    locations,
    minExperienceYears: typeof job.minExperienceInYears === "number" ? job.minExperienceInYears : null,
    isActive,
  }
}

// ---------------------------------------------------------------------------
// Filters -> list URL
// ---------------------------------------------------------------------------

/** City slugs the portal's own city filter offers (pageProps.jobsLocations). "Remote" is one of them. */
export const CITIES = [
  "Remote", "Warszawa", "Kraków", "Wrocław", "Gdańsk", "Łódź", "Poznań", "Katowice", "Białystok", "Rzeszów", "Lublin",
]
export const LEVELS = ["junior", "medium", "senior", "lead"]

/** Lowercase and strip diacritics (ł -> l too) for case/diacritic-insensitive matching. */
export const fold = (s: string): string =>
  s.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[̀-ͯ]/g, "")

/** Case- and diacritic-insensitive city match ("krakow" -> "Kraków"); null when the portal has no such city filter. */
export function normalizeCity(input: string): string | null {
  return CITIES.find((c) => fold(c) === fold(input.trim())) ?? null
}

export interface ListFilters {
  skill?: string
  role?: string
  level?: string
  city?: string
  page?: number
}

/** Build the list URL: filters are path segments of the form /<key>,<value>. */
export function buildListUrl(f: ListFilters): string {
  const seg: string[] = []
  const add = (k: string, v: string | undefined) => {
    if (v) seg.push(`${k},${encodeURIComponent(v)}`)
  }
  add("skills", f.skill)
  add("role", f.role)
  add("experienceLevel", f.level)
  add("city", f.city)
  if (f.page && f.page > 1) add("page", String(f.page))
  return seg.length ? `${LIST_URL}/s/${seg.join("/")}` : LIST_URL
}
