// Data source: the JSON API behind the Bundesagentur für Arbeit (BA) Jobsuche
// (www.arbeitsagentur.de/jobsuche). No account needed; the API expects the
// fixed client id header `X-API-Key: jobboerse-jobsuche` that the BA's own web
// app sends. It is a public client id, not a personal credential.
//
// The BA's terms of use (2a Abs. 3, as of 2026-11-10) forbid robots and the
// unauthorised use of programming interfaces to read the portal's content for
// data collection, so this portal ships `enabled: false`. See SKILL.md.

export const API_HOST = "rest.arbeitsagentur.de"
export const API_BASE = `https://${API_HOST}/jobboerse/jobsuche-service`
export const SEARCH_URL = `${API_BASE}/pc/v6/jobs`
/** The detail endpoint takes the base64-encoded reference number. v6 has no detail path (403). */
export const DETAIL_URL = `${API_BASE}/pc/v4/jobdetails`
/** Public page of a posting, for the `url` field. Never fetched by this CLI. */
export const WEB_DETAIL_URL = "https://www.arbeitsagentur.de/jobsuche/jobdetail"
export const PAGE_SIZE = 25

const UA = "Mozilla/5.0 (compatible; arbeitsagentur-search-cli/1.0)"
const API_KEY = "jobboerse-jobsuche"

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

/**
 * Refuse any URL that is not https on the API host. The CLI builds every URL
 * itself, so this is a guard against a future edit that lets a posting's own
 * link (externeURL, allianzpartnerUrl) reach fetch.
 */
export function assertApiUrl(url: string): URL {
  const parsed = new URL(url)
  if (parsed.protocol !== "https:" || parsed.hostname !== API_HOST || parsed.username || parsed.password) {
    throw new Error(`refusing to request ${parsed.origin}: only https://${API_HOST} is allowed`)
  }
  return parsed
}

/**
 * GET JSON from the BA API with exponential backoff and jitter on 429/5xx.
 * Returns null on 404. Redirects are not followed: the API answers directly,
 * and a redirect would be the one way a request could leave the API host.
 */
export async function apiFetch(url: string): Promise<unknown | null> {
  assertApiUrl(url)
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "application/json",
        "X-API-Key": API_KEY,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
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
    if (response.status === 404) return null
    if (response.status >= 300 && response.status < 400) {
      throw new Error(`Request failed: unexpected redirect (${response.status}) - not followed`)
    }
    if (!response.ok) {
      throw new Error(`Request failed: ${response.status} ${response.statusText}`)
    }
    return response.json()
  }
  throw new Error("Request failed after max retries")
}

// ---------------------------------------------------------------------------
// Output hygiene (copied from linkedin-search, the portal contract's reference)
// ---------------------------------------------------------------------------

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
    // Last, so "&amp;lt;" becomes the literal text "&lt;" and is not decoded twice.
    .replace(/&amp;/g, "&")
}

/**
 * Characters a reader of the posting never sees but a model reading this
 * output does: C0/C1 controls other than tab, newline and carriage return, the
 * soft hyphen, bidi marks/embeddings/overrides/isolates, zero-width characters
 * and invisible operators, the BOM, variation selectors, and Unicode tag
 * characters (U+E0000-E007F).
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
 *
 * BA descriptions are Markdown, but employers paste HTML into them, and
 * Markdown renderers pass inline HTML through: a hidden span would reach the
 * model as plain words.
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
 * Text in angle brackets that Markdown does not read as a tag: an address
 * (`<name@firma.de>`, `<https://firma.de>`, `<www.firma.de>`) or `<m/w/d>`.
 */
function isBracketedText(tag: string): boolean {
  return /^<[a-zA-Z][^\s<>"'=]*>$/.test(tag) && /[@.]|\/[^>]/.test(tag)
}

/**
 * visibleHtml for a field that can be plain text or Markdown. There, an
 * unclosed `<` before a word is prose ("Gehalt <ab 4.000 EUR"), where in HTML it is a tag left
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
 * Turn a BA description (Markdown, sometimes with inline HTML or entities)
 * into readable text: hidden markup removed, real tags stripped, entities
 * decoded, paragraph breaks kept. Only tag-shaped text (`<p>`, `</li>`,
 * `<br/>`) is stripped, so plain "<" in prose ("< 5 Jahre", "<ab 4.000 EUR",
 * "<name@firma.de>") survives.
 */
export function cleanDescription(raw: string): string {
  const text = visibleProse(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|ul|ol|div|h\d)\s*>/gi, "\n")
    // One match takes an unclosed `<ab ...` to the end, so the scan is linear.
    .replace(new RegExp(`</?${TAG_NAME}(?:${TAG_SEP}${ATTRS})?(>|$)`, "g"), (tag, end) => (end && !isBracketedText(tag) ? "" : tag))
  return decodeHtmlEntities(text)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

// ---------------------------------------------------------------------------
// Reference numbers and URLs
// ---------------------------------------------------------------------------

/**
 * BA reference numbers: "<partner>-<id>-<suffix>", e.g. 10001-1003552327-S,
 * 12265-350002_JB5305083-S, and partner ids with their own hyphens, even
 * doubled ones (12951-42498840-1da2-4bfa--S, seen live 2026-12-01).
 */
const REFNR = /^\d{3,6}-[A-Za-z0-9_.][A-Za-z0-9_.-]*-[A-Z]$/

/**
 * Accept a bare reference number or a BA job-detail page URL
 * (www.arbeitsagentur.de/jobsuche/jobdetail/<refnr>). Any other host is
 * rejected, so a partner board's link cannot be mistaken for a BA posting.
 */
export function normalizeRef(input: string): string | null {
  const trimmed = input.trim()
  if (REFNR.test(trimmed)) return trimmed
  const hasScheme = /^https?:\/\//i.test(trimmed)
  if (!hasScheme && !/^(?:www\.)?arbeitsagentur\.de\//i.test(trimmed)) return null
  let parsed: URL
  try {
    parsed = new URL(hasScheme ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }
  if (!/^(?:www\.)?arbeitsagentur\.de$/i.test(parsed.hostname) || parsed.username || parsed.password) return null
  const m = parsed.pathname.match(/^\/jobsuche\/jobdetail\/([^/]+)\/?$/)
  if (!m) return null
  let ref: string
  try {
    ref = decodeURIComponent(m[1])
  } catch {
    return null
  }
  return REFNR.test(ref) ? ref : null
}

export function detailUrl(ref: string): string {
  return `${DETAIL_URL}/${encodeURIComponent(Buffer.from(ref, "utf8").toString("base64"))}`
}

export function webUrl(ref: string): string {
  return `${WEB_DETAIL_URL}/${encodeURIComponent(ref)}`
}

// ---------------------------------------------------------------------------
// Flag mappings
// ---------------------------------------------------------------------------

/**
 * The API's `veroeffentlichtseit` only honours 0, 1, 7, 14 and 28 (days). Any
 * other value is silently ignored and returns every posting (verified live
 * 2026-12-01: 3, 10, 30 all gave the unfiltered total). Map a requested age to
 * the smallest bucket that covers it; the CLI then trims the rest by date.
 * Returns null past 28 days: no bucket, client-side trimming only.
 */
export function jobageBucket(days: number): number | null {
  for (const bucket of [0, 1, 7, 14, 28]) {
    if (days <= bucket) return bucket
  }
  return null
}

/** `--worktime` values to the API's `arbeitszeit` codes. */
export const WORKTIME: Record<string, string> = {
  full: "vz",
  part: "tz",
  shift: "snw",
  minijob: "mj",
}

/** `--type` values to the API's `angebotsart` codes. */
export const OFFER_TYPE: Record<string, string> = {
  job: "1",
  "self-employed": "2",
  apprenticeship: "4",
  internship: "34",
}

// ---------------------------------------------------------------------------
// Response mapping
// ---------------------------------------------------------------------------

export interface JobResult {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  url: string
  firstPublished: string | null
  startDate: string | null
  workTime: string | null
  contract: string | null
  salaryMin: number | null
  salaryMax: number | null
  remotePossible: boolean | null
  offerType: string | null
  /** Set when the posting lives on a partner board; its full text is there, not at the BA. */
  externalUrl: string | null
}

export interface JobDetail extends JobResult {
  description: string | null
  temporaryAgency: boolean | null
  partner: string | null
}

type Raw = Record<string, unknown>

/** Own keys only: a lookup table must not answer "constructor" or "toString". */
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null
}

function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null
}

function obj(v: unknown): Raw | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : null
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep, c) => sep + c.toUpperCase())
}

/** "22297 Hamburg", plus "(+2 more)" when a posting lists several workplaces. */
export function formatLocation(locations: unknown): string | null {
  if (!Array.isArray(locations) || locations.length === 0) return null
  const parts = locations
    .map((l) => obj(obj(l)?.adresse))
    .filter((a): a is Raw => a !== null)
    .map((a) => {
      const place = [str(a.plz), str(a.ort)].filter(Boolean).join(" ")
      const land = str(a.land)
      return land && land !== "DEUTSCHLAND" && place ? `${place} (${titleCase(land)})` : place || null
    })
    .filter((p): p is string => !!p)
  if (parts.length === 0) return null
  return parts.length === 1 ? parts[0] : `${parts[0]} (+${parts.length - 1} more)`
}

function workTime(e: Raw): string | null {
  const kinds: string[] = []
  if (e.arbeitszeitVollzeit === true) kinds.push("full-time")
  if (
    e.arbeitszeitTeilzeitVormittag === true ||
    e.arbeitszeitTeilzeitNachmittag === true ||
    e.arbeitszeitTeilzeitAbend === true ||
    e.arbeitszeitTeilzeitFlexibel === true
  ) {
    kinds.push("part-time")
  }
  if (e.arbeitszeitSchichtNachtWochenende === true) kinds.push("shift/night/weekend")
  if (e.istGeringfuegigeBeschaeftigung === true) kinds.push("minijob")
  return kinds.length ? kinds.join(", ") : null
}

const CONTRACT: Record<string, string> = {
  UNBEFRISTET: "permanent",
  BEFRISTET: "fixed-term",
}

export function mapResult(e: Raw): JobResult | null {
  const id = str(e.referenznummer)
  const title = str(e.stellenangebotsTitel)
  if (!id || !title) return null
  const contract = str(e.vertragsdauer)
  return {
    id,
    title,
    company: str(e.firma),
    location: formatLocation(e.stellenlokationen),
    date: str(obj(e.veroeffentlichungszeitraum)?.von) ?? str(e.datumErsteVeroeffentlichung),
    url: webUrl(id),
    firstPublished: str(e.datumErsteVeroeffentlichung),
    startDate: str(obj(e.eintrittszeitraum)?.von),
    workTime: workTime(e),
    contract: contract && own(CONTRACT, contract) ? CONTRACT[contract] : null,
    salaryMin: num(e.gehaltsspanneVon),
    salaryMax: num(e.gehaltsspanneBis),
    remotePossible: bool(e.homeofficemoeglich),
    offerType: str(e.stellenangebotsart),
    externalUrl: str(e.externeURL),
  }
}

/** One malformed entry must not break the rest: map each independently. */
export function mapResults(list: unknown): JobResult[] {
  if (!Array.isArray(list)) return []
  const out: JobResult[] = []
  for (const entry of list) {
    const e = obj(entry)
    if (!e) continue
    const mapped = mapResult(e)
    if (mapped) out.push(mapped)
  }
  return out
}

export function mapDetail(e: Raw): JobDetail | null {
  const base = mapResult(e)
  if (!base) return null
  const desc = str(e.stellenangebotsBeschreibung)
  return {
    ...base,
    description: desc ? cleanDescription(desc) || null : null,
    temporaryAgency: bool(e.istArbeitnehmerUeberlassung),
    partner: str(e.allianzpartnerName),
  }
}

export function formatSalary(job: Pick<JobResult, "salaryMin" | "salaryMax">): string | null {
  const fmt = (n: number) => `${Math.round(n).toLocaleString("de-DE")} €`
  if (job.salaryMin !== null && job.salaryMax !== null) return `${fmt(job.salaryMin)} - ${fmt(job.salaryMax)}`
  if (job.salaryMin !== null) return `from ${fmt(job.salaryMin)}`
  if (job.salaryMax !== null) return `up to ${fmt(job.salaryMax)}`
  return null
}
