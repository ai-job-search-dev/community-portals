export const BASE_URL = "https://thehub.io"
export const USER_AGENT = "Mozilla/5.0 (compatible; thehub-cli/1.0)"
export type Format = "json" | "table" | "plain"
export type RecordData = Record<string, unknown>

export class CLIError extends Error {
  constructor(message: string, public code = "BAD_RESPONSE") { super(message) }
}
export function writeError(error: unknown): void {
  process.stderr.write(JSON.stringify({
    error: error instanceof Error ? error.message : String(error),
    code: error instanceof CLIError ? error.code : "REQUEST_FAILED",
  }) + "\n")
}
export function object(value: unknown): RecordData {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordData : {}
}
export function text(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null
}
/**
 * The UTC calendar date of an ISO date or timestamp. The written date is
 * validated on its own (2026-02-30 is refused), so a timestamp whose offset
 * crosses midnight UTC ("2026-01-01T00:30:00+02:00" -> 2025-12-31) still parses.
 */
export function date(value: unknown): string | null {
  const raw = text(value)
  const m = raw?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/)
  if (!raw || !m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const written = new Date(Date.UTC(y, mo - 1, d))
  if (written.getUTCFullYear() !== y || written.getUTCMonth() !== mo - 1 || written.getUTCDate() !== d) return null
  const parsed = new Date(raw)
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : null
}
export function normalizeId(input: string): string | null {
  if (/^[a-f0-9]{24}$/i.test(input)) return input.toLowerCase()
  try {
    const url = new URL(input.startsWith("thehub.io/") || input.startsWith("www.thehub.io/") ? `https://${input}` : input)
    if (!['https:', 'http:'].includes(url.protocol) || !['thehub.io', 'www.thehub.io'].includes(url.hostname) || url.username || url.password || url.port) return null
    return url.pathname.match(/^\/jobs\/([a-f0-9]{24})\/?$/i)?.[1].toLowerCase() ?? null
  } catch { return null }
}

export function retryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) return null
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? Math.max(0, parsed - now) : null
}
export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>
export type Getter = (path: string) => Promise<unknown | null>
export async function apiGet(path: string, deps: {
  fetch?: Fetcher; sleep?: (ms: number) => Promise<void>; random?: () => number
} = {}): Promise<unknown | null> {
  const get = deps.fetch ?? fetch
  const sleep = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
  let waited = 0
  for (let attempt = 0; attempt <= 6; attempt++) {
    const response = await get(`${BASE_URL}/api${path}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000), redirect: "error",
    })
    if (response.status === 404) return null
    if (response.status === 429 || response.status >= 500) {
      const wait = Math.max(Math.min(500 * 2 ** attempt, 8000) + Math.floor((deps.random ?? Math.random)() * 500), retryAfterMs(response.headers.get("Retry-After")) ?? 0)
      await response.body?.cancel()
      if (attempt === 6 || waited + wait > 30_000) throw new CLIError(`The Hub returned HTTP ${response.status}; retry budget exhausted. Try later.`, "RATE_OR_SERVER_ERROR")
      await sleep(wait); waited += wait
      continue
    }
    if (!response.ok) throw new CLIError(`The Hub returned HTTP ${response.status}`, "HTTP_ERROR")
    try { return await response.json() }
    catch { throw new CLIError("The Hub returned invalid JSON", "BAD_RESPONSE") }
  }
  throw new CLIError("The Hub request failed")
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…", bull: "•",
  aelig: "æ", AElig: "Æ", oslash: "ø", Oslash: "Ø", aring: "å", Aring: "Å",
  // CSS punctuation and whitespace, so an encoded inline style is recognised as hidden.
  colon: ":", semi: ";", Tab: "\t", NewLine: "\n",
}
export function decodeEntities(value: string): string {
  // Numeric references decode with or without the closing semicolon, as in a
  // browser (`display&#58none` is display:none); named ones need it.
  return value.replace(/&(#x[\da-f]+;?|#\d+;?|[a-z]+;)/gi, (whole, ref: string) => {
    const key = ref.endsWith(";") ? ref.slice(0, -1) : ref
    if (!key.startsWith("#")) return ENTITIES[key] ?? whole
    const cp = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1))
    return cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : ""
  })
}
// ---------------------------------------------------------------------------
// Output hygiene (adapted from linkedin-search, same license). Posting text is
// third-party data, so markup a browser would not render is dropped before
// output: comments, <script>/<style>/<template> blocks, the fallback content of
// <iframe>/<noembed>/<noframes>/<noscript>, a tag left open at the end,
// and elements with the `hidden` attribute or an inline style of display:none,
// visibility:hidden or mso-hide:all (read as a browser reads it: character
// references and escapes decoded first), plus invisible Unicode. This is a best-effort filter, not a renderer: text hidden
// by a class, an external or <style> stylesheet, aria-hidden, zero size,
// off-screen positioning or matching colours is not detected and can remain.

const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­؜᠎​-‏‪-‮⁠-⁯︀-️﻿\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu

/** Strip control, bidi, zero-width, variation-selector and tag characters from every string in a result. */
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

/**
 * Replace each tag left by visibleHtml, and each `<!...>`, `<?...>` or `</...>`
 * a browser reads as a comment. Any other `<` ("< 50k", "<3") is text. A tag
 * with no `>` is matched to the end and kept, so the scan never starts over and
 * takes linear time.
 */
function replaceTags(html: string, by: string): string {
  const tag = new RegExp(`<(?:/?${TAG_NAME}(?:${TAG_SEP}${ATTRS})?|[!?/][^>]*)(>|$)`, "g")
  return html.replace(tag, (whole, end) => (end ? by : whole))
}

export function cleanHtml(value: unknown): string | null {
  const html = text(value)
  if (!html) return null
  const withBreaks = visibleHtml(html)
    .replace(/<br\s*\/?\s*>|<\/(?:p|div|h[1-6]|li|ul|ol)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
  return decodeEntities(replaceTags(withBreaks, "")).replace(/[ \t\r]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim() || null
}

const POSITION_TYPES: Record<string, string> = {
  '5b8e46b3853f039706b6ea73': 'Internship', '62e28180d8cca695ee60c98e': 'Advisory board',
  '5b8e46b3853f039706b6ea72': 'Student', '5b8e46b3853f039706b6ea74': 'Cofounder',
  '5b8e46b3853f039706b6ea70': 'Full-time', '5b8e46b3853f039706b6ea71': 'Part-time',
  '5b8e46b3853f039706b6ea75': 'Freelance',
}
export interface JobResult {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  dateSource: string | null
  url: string
  isRemote: boolean | null
  employmentTypes: string[]
}
export function toResult(value: unknown): JobResult | null {
  const job = object(value), id = text(job.id), title = cleanHtml(job.title)
  if (!id || !/^[a-f0-9]{24}$/i.test(id) || !title) return null
  const loc = object(job.location)
  const published = date(job.publishedAt), created = date(job.createdAt)
  return {
    id, title, company: cleanHtml(object(job.company).name),
    // Location parts are third-party text too, so they go through the same cleaner.
    location: cleanHtml(loc.address) ?? ([cleanHtml(loc.locality), cleanHtml(loc.country)].filter(Boolean).join(", ") || null),
    date: published ?? created, dateSource: published ? "publishedAt" : created ? "createdAt" : null,
    url: `${BASE_URL}/jobs/${id}`, isRemote: typeof job.isRemote === 'boolean' ? job.isRemote : null,
    employmentTypes: Array.isArray(job.jobPositionTypes) ? job.jobPositionTypes.filter((v): v is string => typeof v === 'string').map(v => POSITION_TYPES[v] ?? v) : [],
  }
}
export function toDetail(value: unknown, expectedId: string) {
  const result = toResult(value), job = object(value)
  if (!result || result.id !== expectedId) throw new CLIError("The Hub returned an invalid or mismatched job detail")
  const status = text(job.status)
  return {
    ...result, description: cleanHtml(job.description), status,
    isActive: status === 'ACTIVE' ? true : status ? false : null,
    deadline: date(job.expirationDate), salary: text(job.salary), equity: text(job.equity),
    // The employer's own application link; null when the job is applied for on
    // The Hub itself (its listing page, `url`) or the link is not http(s).
    applyUrl: safeWebUrl(job.link),
  }
}
function safeWebUrl(value: unknown): string | null {
  try { const u = new URL(text(value) ?? ''); return ['https:', 'http:'].includes(u.protocol) ? u.href : null }
  catch { return null }
}
export function renderJobs(jobs: JobResult[], format: 'table' | 'plain'): string {
  if (!jobs.length) return "No results."
  if (format === 'plain') return jobs.map(j => `${j.title}\n${j.company ?? '—'} · ${j.location ?? (j.isRemote ? 'Remote' : '—')}\nDate: ${j.date ?? 'unknown'}\n${j.url}`).join('\n\n')
  return ['TITLE\tCOMPANY\tLOCATION\tDATE\tURL', ...jobs.map(j => [j.title, j.company ?? '—', j.location ?? (j.isRemote ? 'Remote' : '—'), j.date ?? 'unknown', j.url].map(v => v.replace(/[\t\n]/g, ' ')).join('\t'))].join('\n')
}
