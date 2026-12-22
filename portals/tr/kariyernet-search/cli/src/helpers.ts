// Data source: Kariyer.net public, server-rendered search and job pages. No
// authentication required. Both pages are Nuxt SSR HTML; we parse the rendered
// markup with regex (stable `data-test` anchors), so there are zero runtime
// dependencies. Endpoint and anchor notes live in ../../url-reference.md.

export const BASE_URL = "https://www.kariyer.net"
export const SEARCH_URL = `${BASE_URL}/is-ilanlari`
export const DETAIL_URL = `${BASE_URL}/is-ilani`

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

const UA = "Mozilla/5.0 (compatible; kariyernet-cli/1.0)"

/** Fetch HTML with exponential backoff on 429/5xx. Returns "" on a 404. */
export async function htmlFetch(url: string): Promise<string> {
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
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
    if (response.status === 404 || response.status === 410) return ""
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
  location: string | null
  /** Approximate ISO date (YYYY-MM-DD) derived from the card's relative age. */
  date: string | null
  /** The card's relative age as shown by the portal, e.g. "5 saat", "3 gün". */
  age: string | null
  /** Whole days since the card's date (0 = today), or null when unparseable. */
  ageDays: number | null
  workModel: string | null
  workType: string | null
  sponsored: boolean
  url: string
}

export interface JobDetail {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  url: string
  closingDate: string | null
  updated: string | null
  features: string[]
  criteria: string[]
  benefits: string[]
  applicationCount: string | null
  description: string | null
  isActive: boolean
}

/**
 * Convert a Unicode code point to a string. Uses `fromCodePoint` so
 * supplementary-plane code points decode correctly, and drops out-of-range
 * values instead of throwing.
 */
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
}

/**
 * Characters a reader of the posting never sees but a model reading this
 * output does: C0/C1 controls other than tab, newline and carriage return, the
 * soft hyphen, bidi marks/embeddings/overrides/isolates, zero-width characters
 * and invisible operators, the BOM, variation selectors, and Unicode tag
 * characters (U+E0000-E007F). Listing text is third-party data.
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

function stripTags(html: string): string {
  return replaceTags(visibleHtml(html), " ").replace(/\s+/g, " ").trim()
}

// Kariyer.net renders icons as ligature text inside <i class="kariyer-icons">
// (e.g. "ios_share", "update", "cancel_fill"); drop them before tag stripping.
function dropIcons(html: string): string {
  return html.replace(/<i\b[^>]*class="[^"]*kariyer-icons[^"]*"[^>]*>[\s\S]*?<\/i>/gi, " ")
}

export function clean(html: string): string {
  return decodeHtmlEntities(stripTags(dropIcons(html))).replace(/\s+/g, " ").trim()
}

/**
 * Extract the inner HTML of the first element whose opening tag matches
 * `openPattern`, tracking nesting of that same tag name.
 */
export function extractElement(html: string, tag: string, openPattern: RegExp): string | null {
  const open = openPattern.exec(html)
  if (!open) return null
  let i = open.index + open[0].length
  let depth = 1
  // Every tag is matched whole and by its whole name, so a close tag inside a
  // quoted attribute is skipped and `</div-x>` does not close a <div>.
  const re = new RegExp(`<(/?)(${TAG_NAME})(?:${TAG_SEP}${ATTRS})?${TAG_END}`, "g")
  re.lastIndex = i
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    if (m[2].toLowerCase() !== tag) continue
    if (m[1]) depth--
    else depth++
    if (depth === 0) return html.slice(i, m.index)
  }
  return null
}

function attr(tagSrc: string, name: string): string | null {
  const m = tagSrc.match(new RegExp(`\\s${name}="([^"]*)"`))
  return m ? decodeHtmlEntities(m[1]).trim() || null : null
}

/** Inner HTML of the first element carrying data-test="<dataTest>", whatever its tag. */
function elementOf(src: string, dataTest: string): string | null {
  const open = new RegExp(`<([a-zA-Z][a-zA-Z0-9]*)\\b[^>]*\\sdata-test="${dataTest}"[^>]*>`, "i").exec(src)
  if (!open) return null
  const tag = open[1].toLowerCase()
  if (VOID_TAGS.has(tag)) return ""
  return extractElement(src.slice(open.index), tag, new RegExp(`^<${tag}\\b[^>]*>`, "i"))
}

function textOf(chunk: string, dataTest: string): string | null {
  const inner = elementOf(chunk, dataTest)
  return inner === null ? null : clean(inner) || null
}

/**
 * Parse a relative age as Kariyer.net prints it ("5 saat", "3 gün", "2 hafta",
 * "1 ay", "Bugün", "Dün") into whole days. Returns null when unrecognised.
 */
export function relativeAgeToDays(age: string | null): number | null {
  if (!age) return null
  const a = age.toLocaleLowerCase("tr-TR").trim()
  if (/bugün|yeni/.test(a)) return 0
  if (/dün/.test(a)) return 1
  const m = a.match(/(\d+)\s*\+?\s*(dakika|dk|saat|gün|hafta|ay|yıl)/)
  if (!m) return null
  const n = parseInt(m[1], 10)
  switch (m[2]) {
    case "dakika":
    case "dk":
    case "saat":
      return 0
    case "gün":
      return n
    case "hafta":
      return n * 7
    case "ay":
      return n * 30
    case "yıl":
      return n * 365
  }
  return null
}

export function daysAgoIso(days: number | null, now: Date = new Date()): string | null {
  if (days === null) return null
  const d = new Date(now.getTime() - days * 86400000)
  return d.toISOString().slice(0, 10)
}

/** Job ID from a Kariyer.net posting path or slug ("...-4606587"). */
export function idFromPath(path: string): string | null {
  const m = path.match(/-(\d{5,})\/?(?:[?#].*)?$/) || path.match(/^(\d{5,})$/)
  return m ? m[1] : null
}

/**
 * Parse the search results page. Each card starts at `data-test="ad-card"`;
 * we split on that anchor and parse every chunk independently, so one
 * malformed card cannot break the rest. Sponsored cards repeat across pages,
 * so results are de-duplicated by id.
 */
export function parseJobCards(html: string, now: Date = new Date()): JobCard[] {
  const results: JobCard[] = []
  const seen = new Set<string>()
  const chunks = html.split(/<div data-test="ad-card"/).slice(1)

  for (const chunk of chunks) {
    const openTag = chunk.slice(0, chunk.indexOf(">") + 1)
    const href = chunk.match(/href="(\/is-ilani\/[^"?#]+)"/)
    if (!href) continue
    const path = decodeHtmlEntities(href[1])
    const id = idFromPath(path)
    if (!id || seen.has(id)) continue

    const title = textOf(chunk, "ad-card-title") ?? attr(openTag, "positionName")
    if (!title) continue
    seen.add(id)

    const age = attr(openTag, "time") ?? textOf(chunk, "ad-date-item-date-other")
    const ageDays = relativeAgeToDays(age)

    results.push({
      id,
      title,
      company: textOf(chunk, "subtitle"),
      location: textOf(chunk, "location") ?? attr(openTag, "cityName"),
      date: daysAgoIso(ageDays, now),
      age,
      ageDays,
      workModel: attr(openTag, "workModelText"),
      workType: attr(openTag, "workTypeText"),
      sponsored: /\ssponsor="true"/.test(openTag),
      url: `${BASE_URL}${path}`,
    })
  }
  return results
}

/** Highest page number linked from the pagination block, or null if absent. */
export function parsePageCount(html: string): number | null {
  let max = 0
  for (const m of html.matchAll(/href="\/is-ilanlari[^"]*[?&](?:amp;)?cp=(\d+)"/g)) {
    max = Math.max(max, parseInt(m[1], 10))
  }
  return max > 0 ? max : null
}

/** Parse a single posting page. */
export function parseJobDetail(html: string, id: string, url: string): JobDetail {
  const title = textOf(html, "job-title")
  const company = textOf(html, "company-name")
  const location = textOf(html, "company-location")
  const updated = textOf(html, "updated-date")

  const container = html.match(/<div[^>]*\sclosingDate="([^"]*)"[^>]*\slastPublishDate="([^"]*)"/)
  const closingDate = container ? container[1] || null : null
  const lastPublish = container ? container[2] || null : null

  const all = (dataTest: string): string[] => {
    const out: string[] = []
    const re = new RegExp(`<[a-zA-Z][a-zA-Z0-9]*\\b[^>]*\\sdata-test="${dataTest}"`, "gi")
    let m: RegExpExecArray | null
    while ((m = re.exec(html)) !== null) {
      const t = textOf(html.slice(m.index), dataTest)
      if (t) out.push(t)
    }
    return out
  }

  const appCount = textOf(html, "job-application-count")

  let description: string | null = null
  const descHtml = extractElement(html, "div", /<div[^>]*data-test="qualifications-and-job-description"[^>]*>/i)
  if (descHtml) {
    const withBreaks = visibleHtml(descHtml)
      .replace(/\s+/g, " ")
      .replace(/<\s*br\s*\/?>/gi, "\n")
      // An opening <li> already starts a new line, so </li> adds none.
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<\/(p|ul|ol|div|h\d)>/gi, "\n")
    description =
      withBreaks
        .split("\n")
        .map((l) => (l.startsWith("- ") ? "- " + clean(l.slice(2)) : clean(l)))
        .filter((l) => l !== "-")
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim() || null
  }

  // A live posting carries isActive="true" on the description container.
  const activeAttr = html.match(/<div[^>]*\sisActive="(true|false)"[^>]*\sclosingDate=/)
  const isActive = activeAttr ? activeAttr[1] === "true" : !/ilan(?:ı)? yayından kaldırıl|başvuruya kapat/i.test(html.slice(0, 60000))

  return {
    id,
    title: title ?? "(untitled)",
    company,
    location,
    date: lastPublish,
    url,
    closingDate,
    updated,
    features: all("job-feature-item"),
    criteria: all("alignment-list-value"),
    benefits: all("job-detail-description-benefit"),
    applicationCount: appCount,
    description,
    isActive,
  }
}

/**
 * Kariyer.net city ids (the `ct` query parameter): Turkish licence-plate codes,
 * except Istanbul, which is split into 34 (European side) and 82 (Asian side).
 * Verified live for istanbul, ankara, izmir, kocaeli (2026-12-03).
 */
const CITY_IDS: Record<string, string> = {
  istanbul: "34,82",
  "istanbul-avrupa": "34",
  "istanbul-avr": "34",
  "istanbul-europe": "34",
  "istanbul-anadolu": "82",
  "istanbul-asya": "82",
  "istanbul-asia": "82",
  ankara: "6",
  izmir: "35",
  bursa: "16",
  kocaeli: "41",
  antalya: "7",
  adana: "1",
  konya: "42",
  tekirdag: "59",
  sakarya: "54",
  eskisehir: "26",
  kayseri: "38",
  gaziantep: "27",
  mersin: "33",
}

function fold(s: string): string {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[()]/g, "")
    .trim()
    .replace(/[\s_.]+/g, "-")
}

/**
 * Map --location to the `ct` parameter. Accepts a known city name (Turkish or
 * ASCII spelling), or a comma-separated list of numeric city ids. Returns null
 * for an unknown name so the CLI can reject it instead of silently searching
 * all of Türkiye.
 */
export function locationToCityIds(location: string): string | null {
  const parts = location.split(",").map((p) => p.trim()).filter(Boolean)
  if (parts.length > 0 && parts.every((p) => /^\d{1,3}$/.test(p))) return parts.join(",")
  const ids: string[] = []
  for (const p of parts) {
    const id = CITY_IDS[fold(p)]
    if (!id) return null
    ids.push(id)
  }
  return ids.length ? ids.join(",") : null
}

export const KNOWN_CITIES = Object.keys(CITY_IDS)
