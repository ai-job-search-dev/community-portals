// Data source: Djinni's public job board (https://djinni.co/jobs/). No authentication
// required. The search page is server-rendered HTML with one card per posting
// (<div id="job-item-<id>">) plus a JSON-LD array of schema.org JobPosting objects,
// which carries what the cards leave out (posting date, employment type, category).
// A detail page carries one JobPosting JSON-LD block and the rendered description.
// Both are parsed with regex: the markup is shallow and a DOM library is unnecessary.

export const BASE_URL = "https://djinni.co"
export const SEARCH_URL = `${BASE_URL}/jobs/`

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

const UA = "Mozilla/5.0 (compatible; djinni-cli/1.0)"

/**
 * A 3xx seen with `followRedirects: false`. The message shows only the target's
 * host and path (max 100 chars): `new URL()` drops the query and percent-encodes
 * the rest, and the ASCII filter is a backstop.
 */
export class RedirectError extends Error {
  /** The redirect target resolved against djinni.co, or null when absent or unparseable. */
  readonly target: URL | null

  constructor(location: string | null) {
    let target: URL | null = null
    try {
      if (location) target = new URL(location, BASE_URL)
    } catch {
      target = null
    }
    const shown = target
      ? (target.host === "djinni.co" ? "" : target.host) + target.pathname.replace(/[^\x21-\x7e]/g, "").slice(0, 100)
      : "an unknown location"
    super(`Djinni redirected the request to ${shown}`)
    this.target = target
  }

  /** Djinni's answer to a page past the last one: the bare, unfiltered /jobs/. */
  get isEndOfResults(): boolean {
    return this.target?.origin === BASE_URL && this.target.pathname === "/jobs/" && this.target.search === ""
  }
}

/** Fetch HTML with exponential backoff on 429/5xx. Returns "" on a 404; with `followRedirects: false`, a 3xx throws `RedirectError`. */
export async function htmlFetch(url: string, { followRedirects = true } = {}): Promise<string> {
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        // Outside Ukraine Djinni serves English unless asked; the parser reads Ukrainian labels.
        "Accept-Language": "uk,en;q=0.8",
      },
      redirect: followRedirects ? "follow" : "manual",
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
    if (response.status >= 300 && response.status < 400) throw new RedirectError(response.headers.get("location"))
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
  date: string | null
  url: string
  /**
   * true when Djinni marks the posting remote-only (JSON-LD jobLocationType
   * TELECOMMUTE). false covers office and hybrid roles, and also roles that
   * offer remote as one option among several: `--employment remote` returns
   * those too, so check `detail`'s `workplace` before ruling one out.
   */
  remoteOnly: boolean | null
  /** Office cities (or countries, where no city is given) from the posting's JSON-LD. */
  offices: string[]
  employmentType: string | null
  experienceYears: number | null
  /** Required English level, e.g. "B1". */
  english: string | null
  /** Public salary as shown, e.g. "до $6000" ("up to $6000"). null when the salary is private. */
  salary: string | null
  /** Djinni's relative pay level for private salaries, "$" (below average) to "$$$$" (top). */
  salaryTier: string | null
  category: string | null
}

export interface JobDetail extends JobCard {
  /** The sidebar's work-format label as shown, e.g. "Тільки віддалено" or "Офіс, Віддалена робота, Гібридний формат роботи". */
  workplace: string | null
  /** Every language requirement as shown, e.g. ["Англійська B1 – Середній", "Українська Носій мови"]. */
  languages: string[]
  validThrough: string | null
  description: string | null
}

/**
 * Djinni's category names ("primary keywords"), as listed in the channel of its
 * public RSS feed on 2026-10-30. The search page silently ignores a name it does
 * not know and returns every posting on the board, so the CLI only sends a name
 * from this list. A category Djinni adds later is rejected until it is added
 * here: failing closed beats an unfiltered result that looks filtered.
 */
export const CATEGORIES = [
  "2D Animation", "2D Artist", "3D Animation", "3D Artist", "Accountant", "Account Manager",
  "Advertising", "Affiliate Manager", "Android", "Angular", "Architect", "Artist",
  "ASIC / Chip Design", "ASP.NET", "Avionics", "Blazor", "Business Analyst",
  "Business Development", "C++", "CAD Designer", "CBDO", "CCO", "CEO", "CFO", "CIO", "C Lang",
  "CMO", "Content Design", "Content Manager", "Content Marketing", "Content Writing", "COO",
  "CPO", "CPP", "Creative and Gaming", "CSO", "CTO", "Data Analyst", "Data Analytics",
  "Data Engineer", "Data Science", "DefTech", "Delivery Manager", "Design", "Development",
  "DevOps", "Digital Marketing", "Digital Marketing Manager", "Dotnet Cloud", "Dotnet Desktop",
  "Dotnet Mobile", "Dotnet Web", "Drupal", "Electrical Engineering", "Electronics / PCB Design",
  "Electronic Warfare", "Elixir", "Embedded", "Engineering / CAD Design", "Engineering Manager",
  "ERP", "Finance Manager", "Finances", "Financial Analyst", "FinOps", "Firmware Engineer",
  "Flutter", "FPGA Engineer", "Fullstack", "Game Design", "Game Developer", "Golang",
  "Graphic Design", "Hardware", "Hardware Engineer", "Hardware & Engineering", "Head Chief", "HR",
  "Illustrator", "Industrial Design", "Information Security", "Interviewer", "iOS", "Java",
  "JavaScript", "Kotlin", "Laravel", "Lead", "Leadership", "Lead Generation", "Level Design",
  "Magento", "Management", "Marketing", "Marketing Analyst", "Marketing and Sales", "Markup",
  "MAUI", "Mechanical Engineering", "Media Buying", "Military Software / C4ISR", "ML AI",
  "Motion Design", "MS Dynamics", ".NET", ".NET Gamedev", "No Code", "Node.js", "Odoo",
  "Operations", "Other", "other_group", "Other non-tech", "Other tech", "Penetration Tester",
  "Performance Marketing", "PHP", "PPC", "PR Manager", "Product Design", "Product Manager",
  "Product Owner", "Project Manager", "Python", "QA", "QA Automation", "QA Hardware / Embedded",
  "Quality Assurance", "React.js", "React Native", "Recruiter", "RF Engineer", "Robotics Engineer",
  "Ruby", "Rust", "Sales", "Salesforce", "Sales Leadership", "Sales Manager", "SAP", "Scala",
  "Scrum Master", "Security", "Security Analyst", "SEO", "Social Media", "SQL", "Support",
  "Svelte", "Symfony", "Sysadmin", "Talent Acquisition", "Technical Writing",
  "UAV / Drone Engineer", "UAV / Drone Pilot", "UI UX", "Unity", "Unity Developer",
  "Unreal Developer", "UX Research", "VFX Artist", "Video Editor", "Vue.js", "Weapons Systems",
  "Web Analyst", "WinForms", "WordPress", "WPF", "Xamarin", "Yii",
]

/** Case-insensitive match against CATEGORIES, returning Djinni's own spelling. */
export function normalizeCategory(input: string): string | null {
  const wanted = input.trim().toLowerCase()
  return CATEGORIES.find((c) => c.toLowerCase() === wanted) ?? null
}

/** Categories whose letters contain the input's, for an unknown-category error ("React" -> "React.js"). */
export function suggestCategories(input: string): string[] {
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]/g, "")
  const wanted = squash(input)
  if (!wanted) return []
  return CATEGORIES.filter((c) => squash(c).includes(wanted)).slice(0, 8)
}

/**
 * City slugs from the search form's location filter (2026-10-30). Validated
 * client-side for the same reason as CATEGORIES: a dropped filter must never
 * pass for an applied one.
 */
export const CITIES = [
  "kyiv", "vinnytsia", "dnipro", "ivano-frankivsk", "zhytomyr", "zaporizhzhia", "lviv",
  "mykolaiv", "odesa", "kropyvnytskyi", "lutsk", "poltava", "rivne", "sumy", "ternopil",
  "kherson", "kharkiv", "khmelnytskyi", "cherkasy", "chernihiv", "chernivtsi", "uzhhorod",
]

/** --employment values, sent as-is in the `employment` parameter. */
export const EMPLOYMENT = new Set(["remote", "parttime", "office"])

/** --search-type values -> Djinni's `search_type` parameter. */
export const SEARCH_TYPES: Record<string, string> = {
  basic: "basic-search",
  "full-text": "full-text",
  fulltext: "full-text",
  title: "title-only",
}

/** --region values -> Djinni's `region` parameter (the countries a posting accepts candidates from). */
export function normalizeRegion(input: string): string | null {
  const regions: Record<string, string> = {
    worldwide: "worldwide",
    ukraine: "UKR",
    ukr: "UKR",
    eu: "eu",
    europe: "eu",
    other: "other",
  }
  const key = input.trim().toLowerCase()
  return Object.hasOwn(regions, key) ? regions[key] : null
}

/**
 * Extract the inner HTML of a <div> identified by a CSS class name, correctly
 * handling nested <div> elements by tracking tag depth. Whole tags are matched,
 * so a `</div>` inside a quoted attribute value does not end the element.
 */
export function extractDivContent(html: string, className: string): string | null {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const openRe = new RegExp(`<div[^>]*class="[^"]*${escaped}[^"]*"[^>]*>`, "i")
  const open = openRe.exec(html)
  if (!open) return null

  const start = open.index + open[0].length
  // Every tag is matched in order, not just divs: searching for the next `</div`
  // alone would find one inside another tag's attribute value.
  // By whole name, so `</div_x>` does not close a <div>.
  const tags = new RegExp(`<(/?)(${TAG_NAME})(?:[\\s/]${ATTRS})?${TAG_END}`, "g")
  tags.lastIndex = start
  let depth = 1
  let m: RegExpExecArray | null
  while ((m = tags.exec(html)) !== null) {
    if (m[2].toLowerCase() !== "div") continue
    depth += m[1] ? -1 : 1
    if (depth === 0) return html.slice(start, m.index)
  }
  return null
}

// The text-sanitising helpers below (numericEntity through stripTags) are
// adapted from the linkedin-search portal CLI (MIT), originally in
// ai-job-search-dev/ai-job-search and now in ai-job-search-dev/community-portals
// at portals/global/linkedin-search; synced with its hidden-text fixes.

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

function stripTags(html: string): string {
  // Only `<` followed by a tag name opens a tag, as in a browser: `C++ < 3` is text.
  return visibleHtml(html).replace(new RegExp(`</?[a-zA-Z]${ATTRS}${TAG_END}`, "g"), " ").replace(/\s+/g, " ").trim()
}

function clean(html: string): string {
  // Collapse again after decoding: &nbsp; only becomes whitespace here, and
  // Djinni descriptions use it for blank spacer lines.
  return decodeHtmlEntities(stripTags(html)).replace(/\s+/g, " ").trim()
}

const WHOLE_TAG = new RegExp(`<(/?)(${TAG_NAME})(?:[\\s/]${ATTRS})?${TAG_END}`, "g")
const BLOCK_TAG = /^(?:p|li|ul|ol|div|h\d)$/
const TAG_OR_NEWLINE = new RegExp(`${WHOLE_TAG.source}|\\r?\\n`, "g")

/**
 * Turn text line breaks into <br>, leaving tags whole: a <br> inserted inside
 * `<div\nhidden>` would split the tag and hide its `hidden` attribute.
 */
function newlinesToBreaks(text: string): string {
  return text.replace(TAG_OR_NEWLINE, (m) => (m[0] === "<" ? m : "<br>"))
}

/** Render description HTML as text, keeping paragraph and line breaks as newlines. */
function descriptionText(html: string): string | null {
  // Hidden markup goes before the line split: a hidden element can span the
  // breaks, and cleaning line by line would only see half of it.
  // Whole tags are matched, so a `</p>` inside a quoted attribute value is not a break.
  const withBreaks = visibleHtml(html)
    .replace(/\s+/g, " ")
    .replace(WHOLE_TAG, (tag, close: string, name: string) => {
      const n = name.toLowerCase()
      return n === "br" || (close && BLOCK_TAG.test(n)) ? "\n" : tag
    })
  // Clean each rendered line separately: stripTags collapses whitespace,
  // so applying it to the whole description erased these boundaries.
  return withBreaks.split("\n").map(clean).join("\n").replace(/\n{3,}/g, "\n\n").trim() || null
}

/** The subset of a schema.org JobPosting this CLI reads. Every field is untrusted input. */
interface LdPosting {
  identifier?: unknown
  title?: unknown
  url?: unknown
  datePosted?: unknown
  validThrough?: unknown
  employmentType?: unknown
  jobLocationType?: unknown
  category?: unknown
  description?: unknown
  experienceRequirements?: { monthsOfExperience?: unknown } | null
  hiringOrganization?: { name?: unknown } | null
  jobLocation?: unknown
}

/** Every JobPosting in the page's JSON-LD blocks. A block that fails to parse is skipped, not fatal. */
function jsonLdPostings(html: string): LdPosting[] {
  const out: LdPosting[] = []
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown
    try {
      data = JSON.parse(m[1])
    } catch {
      continue
    }
    for (const item of Array.isArray(data) ? data : [data]) {
      if (item && typeof item === "object" && (item as Record<string, unknown>)["@type"] === "JobPosting") {
        out.push(item as LdPosting)
      }
    }
  }
  return out
}

/**
 * A posting's id as a digit string, or "" when it has none. Djinni writes a
 * bare number; schema.org also allows a string or a PropertyValue object
 * (`{"@type":"PropertyValue","value":853476}`), so those shapes are read too.
 * Anything else is "" and matches no id: an unreadable identifier must never
 * let one posting stand in for another.
 */
function ldId(posting: LdPosting): string {
  let raw: unknown = posting.identifier
  if (raw && typeof raw === "object" && !Array.isArray(raw)) raw = (raw as { value?: unknown }).value
  const id = typeof raw === "number" || typeof raw === "string" ? String(raw).trim() : ""
  return /^\d+$/.test(id) ? id : ""
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim() : null
}

/** JSON-LD text shown in place of the page's own markup: sanitised like that markup, since it can carry the same hidden elements. */
function ldText(value: unknown): string | null {
  return typeof value === "string" ? clean(value) || null : null
}

/**
 * The page's own text, or the JSON-LD copy only when the page's markup is
 * literally empty: markup that is all hidden renders as nothing, and Djinni's
 * JSON-LD repeats the text as plain text, hidden part included.
 */
function pageOrLd(html: string | undefined, ldValue: unknown): string | null {
  return html?.trim() ? clean(html) || null : ldText(ldValue)
}

/** "2026-10-30T14:43:11.372863" -> "2026-10-30". */
function isoDay(value: unknown): string | null {
  return str(value)?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null
}

const DJINNI_HOST = /(^|\.)djinni\.co$/i

/** A posting URL from JSON-LD, kept only when it points at a djinni.co job page. */
function djinniJobUrl(value: unknown): string | null {
  const s = str(value)
  if (!s) return null
  try {
    const u = new URL(s)
    return u.protocol === "https:" && DJINNI_HOST.test(u.hostname) && u.pathname.startsWith("/jobs/") ? u.toString() : null
  } catch {
    return null
  }
}

/** Cities from JSON-LD jobLocation (one Place or a list), or the country where a Place names no city. */
function officeNames(jobLocation: unknown): string[] {
  const places = Array.isArray(jobLocation) ? jobLocation : jobLocation ? [jobLocation] : []
  const names: string[] = []
  for (const place of places) {
    const address = (place as { address?: Record<string, unknown> } | null)?.address
    if (!address || typeof address !== "object") continue
    const raw = address.addressLocality
    const cities = (Array.isArray(raw) ? raw : [raw]).map(ldText).filter((c): c is string => c !== null)
    const country = ldText(address.addressCountry)
    for (const name of cities.length ? cities : country ? [country] : []) {
      if (!names.includes(name)) names.push(name)
    }
  }
  return names
}

function ldFields(ld: LdPosting | undefined) {
  const months = ld?.experienceRequirements?.monthsOfExperience
  const type = ld?.employmentType
  return {
    date: isoDay(ld?.datePosted),
    remoteOnly: ld ? ld.jobLocationType === "TELECOMMUTE" : null,
    offices: officeNames(ld?.jobLocation),
    employmentType: Array.isArray(type)
      ? type.map(ldText).filter((t): t is string => t !== null).join(", ") || null
      : ldText(type),
    experienceYears: typeof months === "number" && Number.isFinite(months) && months >= 0 ? Math.round((months / 12) * 10) / 10 : null,
    category: ldText(ld?.category),
  }
}

const ENGLISH_LABEL = /^(?:Англійська|English)(?:\s|$|[-–—:])/i
// Detail-sidebar labels: "Українська Носій мови", "Англійська B1 – Середній".
const LANGUAGE_LABEL = /^\p{Lu}\p{Ll}+\s+(?:[ABC][12]\b|Носій мови|Native)/u
const WORKPLACE_LABEL = /Офіс|Віддален|Гібрид|Office|Remote|Hybrid/i

/** "Англійська - B1" (search card) or "Англійська B1 – Середній" (detail sidebar) -> "B1". */
export function englishLevel(text: string | null | undefined): string | null {
  if (!text || !ENGLISH_LABEL.test(text)) return null
  const rest = text.replace(/^(?:Англійська|English)\s*[-–—:]?\s*/i, "").trim()
  if (!rest) return null
  return rest.match(/^([ABC][12])\b/)?.[1] ?? rest
}

/** Public salary ("до $6000") and/or Djinni's relative tier ("$$$") from a header fragment. */
function salaryFields(header: string): { salary: string | null; salaryTier: string | null } {
  // Search cards use <strong class="text-success">, posting pages a bare <span>.
  const pub = header.match(/<(strong|span) class="text-success[^"]*"[^>]*>([\s\S]*?)<\/\1>/i)
  const tier = header.match(/<span class="text-body-tertiary[^"]*"[^>]*>\s*(\$+)\s*<\/span>/i)
  return { salary: pub ? clean(pub[2]) || null : null, salaryTier: tier ? tier[1] : null }
}

/** The match count from the "Всі" tab (`<span class="nav-dj-tabs__count">75</span>`), or null. */
export function parseTotal(html: string): number | null {
  const tab = html.match(/<a\s[^>]*data-cy="jobs-tab-all"[^>]*>([\s\S]*?)<\/a>/i)?.[1]
  const count = tab?.match(/<span class="[^"]*\bnav-dj-tabs__count\b[^"]*"[^>]*>\s*([\d\s\u00a0\u202f]+?)\s*<\/span>/i)?.[1]
  return count ? parseInt(count.replace(/\D/g, ""), 10) : null
}

/** Drop every <script>, up to where a browser ends it. */
function dropScripts(html: string): string {
  const open = new RegExp(`<script(?:${TAG_SEP}${ATTRS})?${TAG_END}`, "gi")
  const kept: string[] = []
  let from = 0
  let m: RegExpExecArray | null
  while ((m = open.exec(html)) !== null) {
    kept.push(html.slice(from, m.index))
    from = rawTextEnd(html, "script", open.lastIndex)
    open.lastIndex = from
  }
  kept.push(html.slice(from))
  return kept.join("")
}

/** The search page's <main>, which holds the cards, the empty-search notice and the pagination. */
function searchMain(html: string): string {
  return dropScripts(html).split(/<\/main>/i)[0]
}

/** Each posting card's markup, from just after its `<div id="job-item-` anchor. */
function cardChunks(html: string): string[] {
  return searchMain(html).split('<div id="job-item-').slice(1)
}

/** Cards on the page, readable or not. */
export function countCards(html: string): number {
  return cardChunks(html).length
}

/** True when the page shows Djinni's "no vacancies for these filters" notice. */
export function isEmptySearch(html: string): boolean {
  return /Немає вакансій за обраними фільтрами/.test(searchMain(html))
}

/** The last page number from the pagination; without pagination, 1 if there are cards, else 0. */
export function parseLastPage(html: string): number {
  const main = searchMain(html)
  const block = main.match(/<ul\s[^>]*class="[^"]*\bpagination\b[^"]*"[^>]*>([\s\S]*?)<\/ul>/i)?.[1]
  const numbers = block ? [...block.matchAll(/class="page-link"[^>]*>\s*(\d+)\s*</gi)].map((m) => parseInt(m[1], 10)) : []
  if (numbers.length > 0) return Math.max(...numbers)
  return countCards(html) > 0 ? 1 : 0
}

export interface SearchParseOptions {
  /** Keep only postings dated within this many days. */
  maxAgeDays?: number
  /** Clock for the age filter, in epoch milliseconds (tests pin it). */
  now?: number
}

/** Parse a search-results page; see parseSearchCards. */
export function parseSearchPage(html: string, opts: SearchParseOptions = {}): JobCard[] {
  return parseSearchCards(html, opts).cards
}

/**
 * Parse a search-results page. Cards are split on their `job-item-<id>` anchor
 * and parsed independently, so one malformed card cannot break the rest; each
 * is joined to its JSON-LD entry by id for the fields the card does not show.
 * `readable` counts the cards that parsed, before the `maxAgeDays` filter, so
 * a caller can tell "all filtered out" from "none could be read" in one pass.
 */
export function parseSearchCards(html: string, opts: SearchParseOptions = {}): { cards: JobCard[]; readable: number } {
  const byId = new Map<string, LdPosting>()
  for (const p of jsonLdPostings(html)) {
    const id = ldId(p)
    if (id) byId.set(id, p)
  }
  const now = opts.now ?? Date.now()

  const results: JobCard[] = []
  let readable = 0
  for (const chunk of cardChunks(html)) {
    const id = chunk.match(/^(\d+)"/)?.[1]
    if (!id) continue
    const ld = byId.get(id)

    // The <header> holds title, company and salary; the row after it holds
    // remote mode, location, experience and English; the teaser comes last.
    const headerEnd = chunk.search(/<\/header>/i)
    const header = headerEnd === -1 ? chunk : chunk.slice(0, headerEnd)
    const descStart = chunk.indexOf('id="job-description-')
    const meta = chunk.slice(headerEnd === -1 ? 0 : headerEnd, descStart === -1 ? undefined : descStart)

    const href = chunk.match(/href="(\/jobs\/\d+-[^"?#]*)"/)?.[1]
    const url = href ? BASE_URL + decodeHtmlEntities(href) : djinniJobUrl(ld?.url)
    if (!url) continue

    const titleHtml = header.match(/class="job-item__position[^"]*"[^>]*>([\s\S]*?)<\/h2>/i)?.[1]
    const title = pageOrLd(titleHtml, ld?.title)
    if (!title) continue
    readable++

    if (opts.maxAgeDays !== undefined) {
      const posted = Date.parse(str(ld?.datePosted) ?? "")
      // An unknown date cannot be shown to be fresh, so it does not pass a freshness filter.
      if (!Number.isFinite(posted) || now - posted > opts.maxAgeDays * 86_400_000) continue
    }

    // Both classes required, so other text-secondary text can't pass as the company.
    const companyHtml = header.match(
      /<\/h2>[\s\S]*?<span class="(?=[^"]*\btext-secondary\b)(?=[^"]*\bfw-medium\b)[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1]
    const locationHtml = meta.match(/class="location-text"[^>]*>([\s\S]*?)<\/span>/i)?.[1]
    const labels = [...meta.matchAll(/<span class="[^"]*\btext-nowrap\b[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)].map((m) => clean(m[1]))

    results.push({
      id,
      title,
      company: pageOrLd(companyHtml, ld?.hiringOrganization?.name),
      location: locationHtml ? clean(locationHtml) || null : null,
      url,
      english: englishLevel(labels.find((t) => ENGLISH_LABEL.test(t))),
      ...salaryFields(header),
      ...ldFields(ld),
    })
  }
  return { cards: results, readable }
}

/** Parse a single posting's page. `fetchedUrl` is the fallback when the page carries no canonical URL. */
export function parseJobDetail(html: string, id: string, fetchedUrl: string): JobDetail | null {
  const postings = jsonLdPostings(html)
  const ld = postings.find((p) => ldId(p) === id)
  const descHtml = extractDivContent(html, "job-post__description")
  // Postings that are all other ids mean another posting's page; neither the
  // structured data nor the description block means no posting page at all.
  if (!ld && (postings.length > 0 || descHtml === null)) return null

  const descIdx = html.search(/class="[^"]*job-post__description/i)
  const header = descIdx === -1 ? html : html.slice(0, descIdx)
  const titleHtml = header.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
  const companyHtml = header.match(/<a\s[^>]*href="https:\/\/djinni\.co\/jobs\/company-[^"]*"[^>]*>([\s\S]*?)<\/a>/i)?.[1]

  const aside = html.match(/<aside\b[\s\S]*?<\/aside>/i)?.[0] ?? ""
  const locationHtml = aside.match(/class="location-text"[^>]*>([\s\S]*?)<\/span>/i)?.[1]
  const labels = [...aside.matchAll(/<strong[^>]*>([\s\S]*?)<\/strong>/gi)].map((m) => clean(m[1]))

  // Fall back to JSON-LD only when the page has no description block or a
  // literally empty one. A block whose content is all hidden renders as
  // nothing, and its JSON-LD copy can repeat the hidden text; a block that
  // opens but never closes (descHtml null, descIdx found) gets no fallback
  // for the same reason.
  // Djinni's JSON-LD descriptions are plain text with \n breaks, but are
  // parsed as HTML so any markup is sanitised like the block's. That fails
  // closed: a `<` followed by a letter (`List<T>`) starts a tag, and one with
  // no `>` after it drops the rest of the description.
  const blockAbsentOrEmpty = descHtml === null ? descIdx === -1 : !descHtml.trim()
  const description = descHtml?.trim()
    ? descriptionText(descHtml)
    : blockAbsentOrEmpty && typeof ld?.description === "string"
      ? descriptionText(newlinesToBreaks(ld.description))
      : null

  return {
    id,
    title: pageOrLd(titleHtml, ld?.title) || "(untitled)",
    company: pageOrLd(companyHtml, ld?.hiringOrganization?.name),
    location: locationHtml ? clean(locationHtml) || null : null,
    url: djinniJobUrl(ld?.url) ?? fetchedUrl,
    english: englishLevel(labels.find((t) => ENGLISH_LABEL.test(t))),
    ...salaryFields(header),
    ...ldFields(ld),
    workplace: labels.find((t) => WORKPLACE_LABEL.test(t)) ?? null,
    languages: labels.filter((t) => LANGUAGE_LABEL.test(t)),
    validThrough: isoDay(ld?.validThrough),
    description,
  }
}

// Djinni needs a slug in a posting's path: /jobs/<id>/ is a 404, while any
// /jobs/<id>-<slug>/ redirects to the canonical slug (verified 2026-10-30).
const PLACEHOLDER_SLUG = "x"

/**
 * Accept a raw job id, an "<id>-<slug>" path segment, or a djinni.co job URL
 * (with or without scheme), and return the id and the path to fetch. A URL on
 * any other host is rejected; host and path are read through real URL parsing,
 * so look-alike hosts (djinni.co.evil.io) and userinfo tricks
 * (djinni.co@evil.io) fall on the reject side.
 */
export function detailTarget(input: string): { id: string; path: string } | null {
  const trimmed = input.trim()
  if (/^\d{4,}$/.test(trimmed)) return { id: trimmed, path: `/jobs/${trimmed}-${PLACEHOLDER_SLUG}/` }
  const segment = trimmed.match(/^(\d{4,})-([^/\\\s?#]+)\/?$/)
  if (segment) return { id: segment[1], path: `/jobs/${segment[1]}-${segment[2]}/` }

  const hasScheme = /^https?:\/\//i.test(trimmed)
  if (hasScheme || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) {
    let parsed: URL
    try {
      parsed = new URL(hasScheme ? trimmed : `https://${trimmed}`)
    } catch {
      return null
    }
    if (!DJINNI_HOST.test(parsed.hostname)) return null
    const m = parsed.pathname.match(/^\/jobs\/(\d{4,})(?:-([^/]+))?\/?$/)
    return m ? { id: m[1], path: `/jobs/${m[1]}-${m[2] ?? PLACEHOLDER_SLUG}/` } : null
  }
  return null
}
