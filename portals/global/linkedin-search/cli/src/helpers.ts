// Data source: LinkedIn public "jobs-guest" endpoints. No authentication required.
// Search returns an HTML list of job cards; detail returns a single job's HTML.
// We parse both with regex (the markup is shallow and stable; a full DOM parser
// is unnecessary and node-html-parser has known nesting bugs on LinkedIn cards).

export const SEARCH_URL =
  "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search"
export const DETAIL_URL =
  "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting"

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

const UA = "Mozilla/5.0 (compatible; linkedin-search-cli/1.0)"

/** Fetch HTML with exponential backoff on 429/5xx. Returns "" on a 404. */
export async function htmlFetch(url: string): Promise<string> {
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "X-Requested-With": "XMLHttpRequest",
      },
      redirect: "follow",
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
  companyUrl: string | null
  location: string | null
  date: string | null
  url: string
}

export interface JobDetail extends JobCard {
  description: string | null
  seniority: string | null
  employmentType: string | null
  jobFunction: string | null
  industries: string | null
  /** false when applyState is "closed" or "likely-closed"; see applyState. */
  isActive: boolean
  /**
   * "closed": the top card renders LinkedIn's closed banner.
   * "open": the top card renders an Apply button.
   * "likely-closed": a job top card rendered, but with neither banner nor
   *   Apply button. LinkedIn does not always show the closed banner to
   *   guests; then a missing Apply button is the remaining signal.
   * "unknown": no job top card at all (consent wall, markup drift).
   */
  applyState: ApplyState
  /** LinkedIn's own relative age text, e.g. "4 weeks ago" / "Reposted 2 days ago". */
  postedAgo: string | null
  /** Lower-bound age in days parsed from postedAgo (week = 7, month = 30). */
  postedDaysAgo: number | null
}

export type ApplyState = "open" | "closed" | "likely-closed" | "unknown"

const AGE_UNIT_DAYS: Record<string, number> = {
  second: 0, minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365,
}

/** Parse "3 weeks ago" / "Reposted 1 day ago" into a lower-bound day count. */
export function parsePostedAgo(text: string | null): number | null {
  if (!text) return null
  const m = text.match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i)
  if (!m) return null
  return Number(m[1]) * AGE_UNIT_DAYS[m[2].toLowerCase()]
}

/**
 * Extract the inner HTML of a <div> identified by a CSS class name, correctly
 * handling nested <div> elements by tracking tag depth.
 */
export function extractDivContent(html: string, className: string): string | null {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const openRe = new RegExp(`<div[^>]*class="[^"]*${escaped}[^"]*"[^>]*>`, 'i')
  const open = openRe.exec(html)
  if (!open) return null

  let i = open.index + open[0].length
  let depth = 1

  while (depth > 0 && i < html.length) {
    const nextOpen = html.indexOf('<div', i)
    const nextClose = html.indexOf('</div>', i)

    if (nextClose === -1) return null

    if (nextOpen !== -1 && nextOpen < nextClose) {
      depth++
      i = nextOpen + 4
    } else {
      depth--
      i = nextClose + 6
    }
  }

  return html.slice(open.index + open[0].length, i - 6)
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

function clean(html: string): string {
  return decodeHtmlEntities(stripTags(html))
}

/** Parse the job ID out of a LinkedIn job-view URL or URN. */
function idFromUrl(url: string): string | null {
  const m = url.match(/-(\d{6,})(?:\?|$)/) || url.match(/(\d{6,})/)
  return m ? m[1] : null
}

/**
 * Parse the search response: a flat list of <li> job cards. We split on the
 * job-posting URN and parse each chunk independently so one malformed card
 * cannot break the rest.
 */
export function parseJobCards(html: string): JobCard[] {
  const results: JobCard[] = []
  const chunks = html.split(/data-entity-urn="urn:li:jobPosting:/).slice(1)

  for (const chunk of chunks) {
    const idMatch = chunk.match(/^(\d+)/)
    if (!idMatch) continue
    const id = idMatch[1]

    // Full link + title (title lives in the sr-only span or the <h3> title).
    const linkMatch = chunk.match(/class="base-card__full-link[^"]*"[^>]*href="([^"]+)"/i)
    const url = linkMatch ? decodeHtmlEntities(linkMatch[1]).split("?")[0] : ""

    let title: string | null = null
    const h3 = chunk.match(/class="base-search-card__title"[^>]*>([\s\S]*?)<\/h3>/i)
    if (h3) title = clean(h3[1])
    if (!title) {
      const sr = chunk.match(/class="sr-only"[^>]*>([\s\S]*?)<\/span>/i)
      if (sr) title = clean(sr[1])
    }
    if (!title) continue

    // Company (subtitle <h4> with optional inner <a>).
    let company: string | null = null
    let companyUrl: string | null = null
    const sub = chunk.match(/class="base-search-card__subtitle"[^>]*>([\s\S]*?)<\/h4>/i)
    if (sub) {
      const a = sub[1].match(/href="([^"]+)"/i)
      if (a) companyUrl = decodeHtmlEntities(a[1]).split("?")[0]
      company = clean(sub[1]) || null
    }

    // Location + date.
    const loc = chunk.match(/class="job-search-card__location"[^>]*>([\s\S]*?)<\/span>/i)
    const location = loc ? clean(loc[1]) || null : null
    const dt = chunk.match(/class="job-search-card__listdate[^"]*"[^>]*datetime="([^"]+)"/i)
    const date = dt ? dt[1] : null

    results.push({
      id,
      title,
      company,
      companyUrl,
      location,
      date,
      url: url || `https://www.linkedin.com/jobs/view/${id}`,
    })
  }

  return results
}

/** Parse the single-job detail page. */
export function parseJobDetail(html: string, id: string): JobDetail {
  const title = html.match(
    /class="(?:top-card-layout__title|topcard__title)[^"]*"[^>]*>([\s\S]*?)<\/h[12]>/i,
  )?.[1]
  const orgMatch = html.match(
    /class="topcard__org-name-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
  )
  const company = orgMatch ? clean(orgMatch[2]) || null : null
  const companyUrl = orgMatch ? decodeHtmlEntities(orgMatch[1]).split("?")[0] : null

  const locMatch = html.match(
    /class="topcard__flavor topcard__flavor--bullet"[^>]*>([\s\S]*?)<\/span>/i,
  )
  const location = locMatch ? clean(locMatch[1]) || null : null

  // Rich description block. Keep paragraph/line breaks as newlines.
  let description: string | null = null
  const descHtml =
    extractDivContent(html, "show-more-less-html__markup") ??
    extractDivContent(html, "description__text")
  if (descHtml) {
    // Hidden markup goes before the line split: a hidden element can span the
    // breaks, and cleaning line by line would only see half of it.
    const withBreaks = visibleHtml(descHtml)
      .replace(/\s+/g, " ")
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/(p|li|ul|ol|div|h\d)>/gi, "\n")
    // Clean each rendered line separately: stripTags collapses whitespace,
    // so applying it to the whole description erased these boundaries.
    description = withBreaks.split("\n").map(clean).join("\n").replace(/\n{3,}/g, "\n\n").trim() || null
  }

  // Job-criteria items: subheader label -> text value.
  const criteria: Record<string, string> = {}
  const itemRe =
    /class="description__job-criteria-subheader"[^>]*>([\s\S]*?)<\/h3>[\s\S]*?class="description__job-criteria-text[^"]*"[^>]*>([\s\S]*?)<\/span>/gi
  let cm: RegExpExecArray | null
  while ((cm = itemRe.exec(html)) !== null) {
    criteria[clean(cm[1]).toLowerCase()] = clean(cm[2])
  }

  // Closed-state detection, scoped to the top card. A closed posting renders
  //   <figure class="closed-job closed-job__flavor topcard__flavor-row">
  //     <figcaption ...>No longer accepting applications</figcaption>
  //   </figure>
  // there; that class and its visible text are the only banner markers real
  // closed pages carry (verified against live guest pages, 2026-08-09). The search
  // stops where the description markup begins: recruiter boilerplate quotes
  // these phrases, and a false CLOSED talks a user out of a live job.
  // Absence of the banner is absence of evidence, not proof the posting is
  // open - markup drift or a consent-walled response also renders no banner -
  // so the checks below decide; isActive: true means "open" or "unknown".
  // Match the description class as a token anywhere in the class list, as
  // extractDivContent does: a class placed before it must not push the
  // boundary off and turn the whole page (description included) into topcard.
  const descStart = html.search(/class="[^"]*\b(?:show-more-less-html__markup|description__text)\b/i)
  const topcard = descStart === -1 ? html : html.slice(0, descStart)
  // Closed guest pages checked 2026-11-18 showed no banner but had dropped the
  // Apply button; posting 4345841651 still showed the banner on 2026-12-08,
  // so the banner is not always shown. An open posting carries one of:
  //   onsite (Easy Apply): <button class="apply-button ..." data-tracking-control-name="public_jobs_apply-link-onsite">
  //   offsite (employer ATS): <button class="sign-up-modal__outlet ..." data-modal="job-details-topcard-apply-modal">
  //     plus "public_jobs_apply-link-offsite_..." tracking names in the sign-in modal.
  let applyState: ApplyState
  if (/closed-job__flavor|no longer accepting applications/i.test(topcard)) applyState = "closed"
  else if (/class="[^"]*\bapply-button\b(?!_)|topcard-apply-modal|apply-link-(?:offsite|onsite)/i.test(topcard)) applyState = "open"
  else if (/class="(?:top-card-layout__title|topcard__title)/i.test(topcard)) applyState = "likely-closed"
  else applyState = "unknown"
  const isActive = applyState === "open" || applyState === "unknown"

  const agoMatch = topcard.match(/class="posted-time-ago__text[^"]*"[^>]*>([\s\S]*?)<\/span>/i)
  const postedAgo = agoMatch ? clean(agoMatch[1]) || null : null

  return {
    id,
    title: title ? clean(title) : "(untitled)",
    company,
    companyUrl,
    location,
    date: null,
    url: `https://www.linkedin.com/jobs/view/${id}`,
    description,
    seniority: criteria["seniority level"] ?? null,
    employmentType: criteria["employment type"] ?? null,
    jobFunction: criteria["job function"] ?? null,
    industries: criteria["industries"] ?? null,
    isActive,
    applyState,
    postedAgo,
    postedDaysAgo: parsePostedAgo(postedAgo),
  }
}

/** Convert a job-age in days to LinkedIn's f_TPR seconds value. */
export function jobageToTPR(days: number): string | null {
  if (!days || days <= 0 || days >= 9999) return null
  return `r${days * 86400}`
}

/** Convert a job-age in minutes to LinkedIn's f_TPR seconds value (sub-day precision). */
export function minutesToTPR(minutes: number): string | null {
  if (!minutes || minutes <= 0) return null
  return `r${minutes * 60}`
}

/** Workplace-type flag: on-site=1, remote=2, hybrid=3. */
export function workTypeFlag(mode: string | undefined): string | null {
  switch ((mode || "").toLowerCase()) {
    case "remote":
      return "2"
    case "hybrid":
      return "3"
    case "onsite":
    case "on-site":
      return "1"
    default:
      return null
  }
}
