// Data source: Kuntarekry.fi, the job board of Finnish municipalities,
// wellbeing services counties and their companies. No authentication.
//   search:  GET /fi/tyopaikat/?format=json&includeTotal=1&limit=N&desc=...  -> {jobs, total}
//   filters: GET /fi/api/filters-data/                                      -> names and ids
//   detail:  GET /fi/tyopaikat/<slug>/                                       -> HTML + JSON-LD
// robots.txt (checked 25.11.2026): "User-agent: * / Allow: /". See url-reference.md.

export const BASE_URL = "https://kuntarekry.fi"
export const USER_AGENT = "Mozilla/5.0 (compatible; kuntarekry-cli/1.0)"
export const PAGE_SIZE_MAX = 48 // the board ignores larger `limit` values (measured 25.11.2026)
export const PAGE_MAX = 999 // /sivu1000/ and up redirect to the HTML site (measured 25.11.2026)

export type Format = "json" | "table" | "plain"

export class CLIError extends Error {
  constructor(message: string, public code = "REQUEST_FAILED") {
    super(message)
  }
}

export function writeError(error: unknown): void {
  process.stderr.write(JSON.stringify({
    error: error instanceof Error ? error.message : String(error),
    code: error instanceof CLIError ? error.code : "REQUEST_FAILED",
  }) + "\n")
}

export function retryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) return null
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? Math.max(0, parsed - now) : null
}

/**
 * GET a Kuntarekry path. Backs off with jitter on 429/5xx (at most 6 retries,
 * honouring Retry-After within a 30 s budget), returns null on 404, refuses
 * redirects (so a response can never come from another host), and times out
 * after 15 s.
 */
export async function kuntarekryGet(path: string, accept: "json" | "html"): Promise<string | null> {
  if (!path.startsWith("/")) throw new CLIError(`Refusing a non-path request: ${path}`, "BAD_ARG")
  const url = BASE_URL + path
  let delay = 500
  let waited = 0
  for (let attempt = 0; attempt <= 6; attempt++) {
    let response: Response
    try {
      response = await fetch(url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: accept === "json" ? "application/json, text/plain;q=0.9, */*;q=0.1" : "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          "Accept-Language": "fi,en;q=0.8",
        },
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      })
    } catch (error) {
      const name = error instanceof Error ? error.name : ""
      if (name === "TimeoutError" || name === "AbortError") {
        throw new CLIError("Kuntarekry did not answer within 15 seconds", "TIMEOUT")
      }
      throw new CLIError(`Request to Kuntarekry failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (response.status === 404) {
      await response.body?.cancel()
      return null
    }
    if (response.status === 429 || response.status >= 500) {
      await response.body?.cancel()
      const backoff = delay + Math.floor(Math.random() * 500)
      const wait = Math.max(backoff, retryAfterMs(response.headers.get("Retry-After")) ?? 0)
      if (attempt === 6 || waited + wait > 30_000) {
        throw new CLIError(`Kuntarekry returned HTTP ${response.status}; retry budget exhausted, try again later`, "RATE_OR_SERVER_ERROR")
      }
      await new Promise((resolve) => setTimeout(resolve, wait))
      waited += wait
      delay = Math.min(delay * 2, 8000)
      continue
    }
    if (!response.ok) throw new CLIError(`Kuntarekry returned HTTP ${response.status}`, "HTTP_ERROR")
    return response.text()
  }
  throw new CLIError("Kuntarekry request failed after retries")
}

// ---------------------------------------------------------------------------
// Output hygiene (adapted from linkedin-search, same license). Listing text is
// third-party data, so markup a browser would not render is dropped before
// output: comments, <script>/<style>/<template> blocks, the fallback content of
// <iframe>/<noembed>/<noframes>/<noscript>, a tag left open at the end of HTML,
// and elements with the `hidden` attribute or an inline style of display:none,
// visibility:hidden or mso-hide:all (read as a browser reads it: character
// references and escapes decoded first), plus invisible Unicode. This is a best-effort filter, not a renderer: text hidden
// by a class, an external or <style> stylesheet, aria-hidden, zero size,
// off-screen positioning or matching colours is not detected and can remain.

const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­؜᠎​-‏‪-‮⁠-⁯︀-️﻿\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu

/** Strip invisible characters from every string in a result, recursively: the CLI's output boundary. */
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

function numericEntity(cp: number): string {
  return cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : ""
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  hellip: "…", bull: "•", euro: "€", auml: "ä", Auml: "Ä", ouml: "ö", Ouml: "Ö", aring: "å", Aring: "Å",
  // CSS punctuation and whitespace, so an encoded inline style is recognised as hidden.
  colon: ":", semi: ";", Tab: "\t", NewLine: "\n",
}

export function decodeEntities(text: string): string {
  // Numeric references decode with or without the closing semicolon, as in a
  // browser (`display&#58none` is display:none); named ones need it.
  return text.replace(/&(#[xX][0-9a-fA-F]+;?|#\d+;?|[a-zA-Z]+;)/g, (whole, ref: string) => {
    const key = ref.endsWith(";") ? ref.slice(0, -1) : ref
    if (key[0] !== "#") return NAMED[key] ?? whole
    return key[1] === "x" || key[1] === "X" ? numericEntity(parseInt(key.slice(2), 16)) : numericEntity(parseInt(key.slice(1), 10))
  })
}

/**
 * Text in angle brackets that Markdown does not read as a tag: an address
 * (`<name@firma.de>`, `<https://firma.de>`, `<www.firma.de>`) or `<m/w/d>`.
 */
function isBracketedText(tag: string): boolean {
  return /^<[a-zA-Z][^\s<>"'=]*>$/.test(tag) && /[@.]|\/[^>]/.test(tag)
}

/**
 * visibleHtml for a field that can be plain text or Markdown. There, an
 * unclosed `<` before a word is prose ("Sairaanhoitaja <osa-aikainen"), where in HTML it is a tag left
 * open, dropped with everything after it. When in doubt the field is HTML, so
 * that nothing hidden gets through: it reads as prose only if it has no comment,
 * no whole tag and nothing hidden, and the open tag has no quoted value.
 */
export function visibleProse(raw: string): string {
  if (raw.includes("<!--")) return visibleHtml(raw)
  const tag = new RegExp(`</?${TAG_NAME}(${TAG_SEP}${ATTRS})?(>|$)`, "g")
  for (const m of raw.matchAll(tag)) {
    if (m[2] === ">" && isBracketedText(m[0])) continue
    const attrs = m[1] ?? ""
    if (m[2] === ">" || /=[\t\n\f\r ]*["']/.test(attrs) || isHiddenTag(attrs)) break
    const before = raw.slice(0, m.index)
    if (visibleHtml(before) === before) return raw
    break
  }
  return visibleHtml(raw)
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

/** Visible text of an HTML fragment, keeping paragraph and list breaks. */
export function htmlToText(html: string, visible = visibleHtml): string {
  const withBreaks = visible(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/(?:p|div|h[1-6]|ul|ol|tr|section)\s*>/gi, "\n")
  return decodeEntities(replaceTags(withBreaks, ""))
    .replace(/[ \t\r\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** One-line visible text: for titles and short fields, which can be plain text. */
export function inlineText(html: string | null | undefined): string | null {
  if (typeof html !== "string") return null
  const text = htmlToText(html, visibleProse).replace(/\s+/g, " ").trim()
  return text || null
}

// ---------------------------------------------------------------------------
// Dates. The board writes Finnish dates ("23.11.2026", "6.1.2027").

export function finnishDate(value: unknown): string | null {
  if (typeof value !== "string") return null
  const m = value.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/)
  if (!m) return null
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

/** Today's date in Finland (Europe/Helsinki), so "posted today" means the board's today. */
export function helsinkiToday(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

/** Wall-clock time in Finland as "HH:MM" (24-hour). */
export function helsinkiClock(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now)
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Results

export interface JobResult {
  id: string
  title: string
  company: string | null
  unit: string | null
  location: string | null
  region: string | null
  date: string | null
  deadline: string | null
  employmentType: string | null
  profession: string | null
  jobKey: string | null
  url: string
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null
}

const SLUG = /^[a-z0-9](?:[a-z0-9.-]{0,250}[a-z0-9])?$/

/** The employer: the first segment of the profit centre ("Hämeenkyrön kunta, elinympäristöpalvelut"). */
function employer(profitCenter: string | null, organisation: string | null): string | null {
  const first = profitCenter?.split(",")[0]?.trim()
  return first || organisation
}

/** Map one row of the board's JSON list to the portal contract; null when it lacks an id, title or URL. */
export function toResult(raw: unknown): JobResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const job = raw as Record<string, unknown>
  const slug = str(job.name)
  const path = str(job.url)
  const title = inlineText(str(job.title))
  if (!slug || !SLUG.test(slug) || !title || !path || path !== `/fi/tyopaikat/${slug}/`) return null
  const profitCenter = inlineText(str(job.profit_center))
  const organisation = inlineText(str(job.organisation_title))
  const company = employer(profitCenter, organisation)
  const tags = Array.isArray(job.location_tags) ? job.location_tags.map((t) => inlineText(str(t))).filter((t): t is string => !!t) : []
  const region = inlineText(str(job.region))
  return {
    id: slug,
    title,
    company,
    unit: organisation && organisation !== company ? organisation : null,
    location: tags.length ? tags.join(", ") : region,
    region,
    date: finnishDate(job.publication_date),
    deadline: finnishDate(job.publication_end),
    employmentType: inlineText(str(job.employment_type)),
    profession: inlineText(str(job.profession)),
    jobKey: inlineText(str(job.ext_id)),
    url: BASE_URL + path,
  }
}

/** Accept a slug, a /fi/tyopaikat/<slug>/ path, or a kuntarekry.fi job URL; return the slug. */
export function normalizeJobRef(input: string): string | null {
  const value = input.trim()
  if (SLUG.test(value)) return value
  let url: URL
  try {
    url = new URL(value.startsWith("/") ? BASE_URL + value : /^(www\.)?kuntarekry\.fi\//i.test(value) ? `https://${value}` : value)
  } catch {
    return null
  }
  if (!["https:", "http:"].includes(url.protocol) || !["kuntarekry.fi", "www.kuntarekry.fi"].includes(url.hostname.toLowerCase())) return null
  if (url.username || url.password || url.port) return null
  const slug = url.pathname.match(/^\/(?:fi|sv|en)\/[a-z-]+\/([a-z0-9.-]+)\/?$/i)?.[1]?.toLowerCase()
  return slug && SLUG.test(slug) ? slug : null
}

export function renderJobs(jobs: JobResult[], format: "table" | "plain"): string {
  if (!jobs.length) return "No results."
  if (format === "plain") {
    return jobs.map((j) => [
      j.title,
      `${j.company ?? "—"} · ${j.location ?? "—"}`,
      `Posted: ${j.date ?? "unknown"} · Apply by: ${j.deadline ?? "unknown"}${j.employmentType ? ` · ${j.employmentType}` : ""}`,
      j.url,
    ].join("\n")).join("\n\n")
  }
  const cell = (v: string | null) => (v ?? "—").replace(/[\t\n]+/g, " ")
  return [
    "TITLE\tEMPLOYER\tLOCATION\tPOSTED\tDEADLINE\tURL",
    ...jobs.map((j) => [j.title, j.company, j.location, j.date, j.deadline, j.url].map(cell).join("\t")),
  ].join("\n")
}
