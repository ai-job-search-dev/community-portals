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
// /images/, /sort/ and /user/. The only paths this CLI requests are
// /search.php and /job_details.php, both outside those prefixes, and refuses
// redirects so it never lands anywhere else.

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
      redirect: "error",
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
  source: string | null
  website: string | null
  isActive: boolean
}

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
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201d",
  ldquo: "\u201c",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
}

export function decodeHtmlEntities(text: string): string {
  // One pass, so `&amp;lt;` stays the literal `&lt;` instead of becoming `<`.
  return text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z]+));/g, (entity, dec, hex, name) =>
    dec ? numericEntity(parseInt(dec, 10)) : hex ? numericEntity(parseInt(hex, 16)) : (NAMED_ENTITIES[name.toLowerCase()] ?? entity),
  )
}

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

const NEVER_RENDERED = new Set(["script", "style", "template", "noscript", "iframe", "noembed", "noframes"])
const VOID_ELEMENTS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])
const MAX_HIDDEN_DEPTH = 256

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

/**
 * Drop a tag left open at the end of the input, and everything after it, as a
 * browser does. It expects visibleHtml's output, where a `<` in text is escaped,
 * so every `<` starts a tag.
 */
function dropOpenTag(html: string): string {
  const tag = new RegExp(`</?${TAG_NAME}(?:${TAG_SEP}${ATTRS})?(>|$)`, "g")
  for (const m of html.matchAll(tag)) {
    if (m[1] === "") return html.slice(0, m.index)
  }
  return html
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

/**
 * Drop markup a browser never renders - comments, <script>/<style>/<template>
 * blocks, <noscript>/<iframe>/<noembed>/<noframes> fallback content, and
 * elements hidden by the `hidden` attribute or by inline
 * `display:none`/`visibility:hidden`/`mso-hide:all` - before tags are stripped.
 * A plain tag strip keeps their text, which hands the model words the
 * posting's reader never saw. An unclosed hidden element drops the rest of the
 * page.
 *
 * Bun's built-in HTMLRewriter tokenizes to the HTML spec, so odd attribute
 * syntax cannot smuggle a hidden element past it the way it can past a regex.
 * It does not build a browser's element tree, though, so wherever it may
 * disagree with a browser about where a hidden region ends, this fails closed
 * and drops the rest of the page: an element inside the region closed by a
 * different end tag (which includes valid markup that leaves end tags out,
 * like `<ul hidden><li>a<li>b</ul>`), a non-void element in or opening the
 * region that it reads as empty (`<svg/><section hidden/>`,
 * `<section hidden><svg/><section/>`), or nesting deeper than MAX_HIDDEN_DEPTH.
 * No live board page carries hidden elements, so in practice only injected
 * markup reaches that path. HTMLRewriter hands back attribute values
 * undecoded, so isHidingStyle reads a style as a browser does: Word's
 * `font-family:&quot;Calibri&quot;` does not hide.
 *
 * HTMLRewriter copies a tag left open at the end to the output without calling
 * a handler, so dropOpenTag removes it afterwards. To tell that tag from text, a
 * `<` in text (`<textarea>` content, or a stray one in prose) is escaped first.
 *
 * `aria-hidden` is intentionally not treated as hidden: it removes text from
 * the accessibility tree, not from the page.
 */
export function visibleHtml(html: string): string {
  let open = 0
  let failedClosed = false
  let skipped = 0
  const visible = new HTMLRewriter()
    .on("*", {
      element(el) {
        const tag = el.tagName
        if (failedClosed) {
          // Only the outermost element is removed, since removing every nested one is quadratic in lol-html.
          if (skipped > 0) return
          el.remove()
          if (el.canHaveContent) {
            skipped++
            el.onEndTag(() => void skipped--)
          }
          return
        }
        const style = el.getAttribute("style")
        const hidden =
          NEVER_RENDERED.has(tag) ||
          el.hasAttribute("hidden") ||
          (style !== null && isHidingStyle(style))
        if (open === 0 && !hidden) return
        if (open === 0) el.remove()
        if (!el.canHaveContent) {
          if (!VOID_ELEMENTS.has(tag)) failedClosed = true
          return
        }
        if (open >= MAX_HIDDEN_DEPTH) {
          failedClosed = true
          return
        }
        open++
        el.onEndTag((end) => {
          open--
          if (end.name.toLowerCase() !== tag) failedClosed = true
        })
      },
    })
    .onDocument({
      comments: (c) => void c.remove(),
      text: (t) => {
        if (open > 0 || failedClosed) t.remove()
        else if (t.text.includes("<")) t.replace(t.text.replace(/</g, "&lt;"), { html: true })
      },
    })
    .transform(html)
  return dropOpenTag(visible)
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
      date: posting ? cleanText(posting[1]) || null : null,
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

/** A missing id still prints the field labels, with the next label where the title would be. */
function isFieldLabel(line: string): boolean {
  return line.endsWith(":")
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
    source: null,
    website: null,
    isActive: false,
  }
  if (!html) return base

  const lines = textLines(html)
  const pos = fieldAfter(lines, "Position:")
  if (pos < 0) return base

  const title = pos + 1 < lines.length ? lines[pos + 1] : ""
  if (!title || isFieldLabel(title)) return base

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
    source: value(source),
    website: value(web),
    isActive: true,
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
