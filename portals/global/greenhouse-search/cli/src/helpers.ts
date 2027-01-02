// Data source: Greenhouse's public Job Board API (https://boards-api.greenhouse.io/v1/boards).
// No authentication required. robots.txt only disallows /embed/; /v1/boards/ is allowed.

export const API_ORIGIN = "https://boards-api.greenhouse.io"
const BOARD_TOKEN_RE = /^[a-zA-Z0-9_-]{1,100}$/
const JOB_ID_RE = /^[0-9]{1,20}$/
const API_LIST_PATH_RE = /^\/v1\/boards\/[a-zA-Z0-9_-]{1,100}\/jobs$/
const API_DETAIL_PATH_RE = /^\/v1\/boards\/[a-zA-Z0-9_-]{1,100}\/jobs\/[0-9]{1,20}$/
const MAX_REDIRECTS = 5
const UA = "greenhouse-search/1.0 (personal job-search tool, low volume)"

const PUBLIC_BOARD_HOSTS = new Set([
  "job-boards.greenhouse.io",
  "job-boards.eu.greenhouse.io",
  "boards.greenhouse.io",
  "boards.eu.greenhouse.io",
])

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
])

const RAW_TEXT_DROP_TAGS = new Set(["script", "style"])
const NESTED_DROP_TAGS = new Set(["noscript", "template"])
const BLOCK_CLOSE_TAGS = new Set([
  "p", "div", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6",
  "li", "ul", "ol", "tr", "blockquote",
])

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error: stripControl(error), code: stripControl(code) }) + "\n")
}

export function isValidBoardToken(token: string): boolean {
  return BOARD_TOKEN_RE.test(token)
}

export function isValidJobId(id: string): boolean {
  return JOB_ID_RE.test(id)
}

export function buildJobsListUrl(boardToken: string, includeContent = true): string {
  if (!isValidBoardToken(boardToken)) {
    throw new Error(`Invalid Greenhouse board token: "${stripControl(boardToken)}"`)
  }
  const suffix = includeContent ? "?content=true" : ""
  return `${API_ORIGIN}/v1/boards/${boardToken}/jobs${suffix}`
}

export function buildJobDetailUrl(boardToken: string, jobId: string): string {
  if (!isValidBoardToken(boardToken)) {
    throw new Error(`Invalid Greenhouse board token: "${stripControl(boardToken)}"`)
  }
  if (!isValidJobId(jobId)) {
    throw new Error(`Invalid Greenhouse job ID: "${stripControl(jobId)}"`)
  }
  return `${API_ORIGIN}/v1/boards/${boardToken}/jobs/${jobId}`
}

/**
 * True only for https://boards-api.greenhouse.io/v1/boards/<token>/jobs (with optional ?content=true)
 * or https://boards-api.greenhouse.io/v1/boards/<token>/jobs/{id} (with no query string).
 */
export function isAllowedApiUrl(input: string): boolean {
  try {
    const u = new URL(input)
    if (u.protocol !== "https:" || u.hostname !== "boards-api.greenhouse.io" || u.port !== "") {
      return false
    }
    if (u.username || u.password) return false
    if (API_LIST_PATH_RE.test(u.pathname)) {
      return u.search === "" || u.search === "?content=true"
    }
    if (API_DETAIL_PATH_RE.test(u.pathname)) {
      return u.search === ""
    }
    return false
  } catch {
    return false
  }
}

export function nextRedirectUrl(current: string, location: string | null): string {
  if (!location) throw new Error("Redirect without a Location header")
  const next = new URL(location, current).href
  if (!isAllowedApiUrl(next)) {
    throw new Error("Refusing redirect outside Greenhouse public Job Board API")
  }
  return next
}

export interface JobRef {
  boardToken: string
  jobId: string
}

/** Parse a Greenhouse job URL, "<board>/<id>", or numeric "<id>" (with fallbackCompany). */
export function parseJobRef(input: string, fallbackCompany?: string): JobRef {
  const trimmed = input.trim()
  if (!trimmed) {
    throw new Error("Job URL or ID cannot be empty")
  }

  if (JOB_ID_RE.test(trimmed)) {
    if (!fallbackCompany) {
      throw new Error("Numeric job ID requires --company <board-token> (or pass the full Greenhouse job URL)")
    }
    if (!isValidBoardToken(fallbackCompany)) {
      throw new Error(`Invalid Greenhouse board token: "${stripControl(fallbackCompany)}"`)
    }
    return { boardToken: fallbackCompany, jobId: trimmed }
  }

  const slashMatch = /^([a-zA-Z0-9_-]{1,100})\/([0-9]{1,20})$/.exec(trimmed)
  if (slashMatch) {
    return { boardToken: slashMatch[1], jobId: slashMatch[2] }
  }

  let u: URL
  try {
    u = new URL(trimmed)
  } catch {
    throw new Error("Expected a Greenhouse job URL (https://job-boards.greenhouse.io/<board>/jobs/<id>), <board>/<id>, or numeric ID with --company")
  }

  if (u.protocol !== "https:" || !PUBLIC_BOARD_HOSTS.has(u.hostname)) {
    throw new Error("URL must be an https Greenhouse job board link (job-boards.greenhouse.io or boards.greenhouse.io)")
  }

  const pathMatch = /^\/([a-zA-Z0-9_-]{1,100})\/jobs\/([0-9]{1,20})(?:\/)?$/.exec(u.pathname)
  if (!pathMatch) {
    throw new Error("Could not extract <board>/jobs/<id> from Greenhouse URL")
  }
  return { boardToken: pathMatch[1], jobId: pathMatch[2] }
}

// Covers soft hyphen, combining grapheme joiner, Arabic letter mark, Hangul/Mongolian fillers,
// zero-width/bidi controls, BOM, variation selectors, and Unicode Tag characters (U+E0000-E007F).
const INVISIBLE_CHARS_RE =
  /[\u00ad\u034f\u061c\u115f\u1160\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu

/** Strip terminal control characters (ESC, C0, C1, DEL) and invisible/tag formatting characters. */
export function stripControl(text: string, keepNewlines = false): string {
  const noInvisible = text.replace(INVISIBLE_CHARS_RE, "")
  return keepNewlines
    ? noInvisible.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")
    : noInvisible.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
}

export function oneLine(text: string): string {
  return stripControl(text, false).replace(/\s+/g, " ").trim()
}

export function cleanDeep<T>(value: T, keepNewlines = false): T {
  if (typeof value === "string") return stripControl(value, keepNewlines) as T
  if (Array.isArray(value)) return value.map((v) => cleanDeep(v, keepNewlines)) as T
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [stripControl(k), cleanDeep(v, keepNewlines)]),
    ) as T
  }
  return value
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
  bull: "*",
}

/** Decode HTML entities in a single pass so double-escaped sequences stay literal. */
export function decodeEntitiesOnce(text: string): string {
  return text.replace(/&(?:#x([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([a-zA-Z]{2,12}));/g, (m, hex, dec, name) => {
    if (hex) {
      const cp = Number.parseInt(hex, 16)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m
    }
    if (dec) {
      const cp = Number.parseInt(dec, 10)
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m
    }
    const lower = String(name).toLowerCase()
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : m
  })
}

/** Parse an HTML tag's raw attribute slice into a lowercase name -> value map. */
function parseTagAttrs(raw: string): Map<string, string> {
  const map = new Map<string, string>()
  let i = 0
  const n = raw.length
  while (i < n) {
    while (i < n && /[\s/]/.test(raw[i])) i++
    if (i >= n) break
    const nameStart = i
    while (i < n && !/[\s=/>]/.test(raw[i])) i++
    const name = raw.slice(nameStart, i).toLowerCase()
    if (!name) {
      i++
      continue
    }
    while (i < n && /\s/.test(raw[i])) i++
    let value = ""
    if (i < n && raw[i] === "=") {
      i++
      while (i < n && /\s/.test(raw[i])) i++
      if (i < n && (raw[i] === '"' || raw[i] === "'")) {
        const quote = raw[i++]
        const valStart = i
        while (i < n && raw[i] !== quote) i++
        value = raw.slice(valStart, i)
        if (i < n) i++
      } else {
        const valStart = i
        while (i < n && !/[\s/>]/.test(raw[i])) i++
        value = raw.slice(valStart, i)
      }
    }
    if (!map.has(name)) map.set(name, decodeEntitiesOnce(value))
  }
  return map
}

function isHiddenStyle(style: string): boolean {
  const cleaned = style.replace(/\/\*[\s\S]*?\*\//g, "")
  for (const decl of cleaned.split(";")) {
    const colon = decl.indexOf(":")
    if (colon === -1) continue
    const prop = decl.slice(0, colon).trim().toLowerCase()
    const val = decl
      .slice(colon + 1)
      .replace(/!important\s*$/i, "")
      .trim()
      .toLowerCase()
    if ((prop === "display" && val === "none") || (prop === "visibility" && val === "hidden")) {
      return true
    }
  }
  return false
}

function isHiddenAttrs(rawAttrs: string): boolean {
  if (!rawAttrs) return false
  const attrs = parseTagAttrs(rawAttrs)
  if (attrs.has("hidden")) return true
  const ariaHidden = attrs.get("aria-hidden")
  if (ariaHidden !== undefined && ariaHidden.trim().toLowerCase() === "true") return true
  const style = attrs.get("style")
  if (style !== undefined && isHiddenStyle(style)) return true
  return false
}

/** Find the closing `>` of a tag in O(k) time, respecting quoted attribute values. */
function findTagEnd(html: string, start: number): number {
  let quote: string | null = null
  for (let i = start; i < html.length; i++) {
    const ch = html[i]
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === ">") {
      return i
    }
  }
  return -1
}

/** Find the index immediately after a raw-text element's closing tag (e.g. `</script>`). */
function skipRawTextElement(html: string, lowerHtml: string, start: number, tag: string): number {
  const needle = `</${tag}`
  let pos = start
  while (pos < lowerHtml.length) {
    const idx = lowerHtml.indexOf(needle, pos)
    if (idx === -1) return html.length
    const afterName = idx + needle.length
    const nextCh = lowerHtml[afterName]
    if (nextCh === ">" || (nextCh !== undefined && /[\s/]/.test(nextCh))) {
      const gt = html.indexOf(">", afterName)
      return gt === -1 ? html.length : gt + 1
    }
    pos = afterName
  }
  return html.length
}

/**
 * Linear O(n), depth-aware HTML-to-plain-text converter for Greenhouse's `content` field.
 * Strips comments, raw-text script/style bodies, noscript/template, and hidden subtrees
 * (including nested same-name tags) in a single pass while preserving prose comparisons like `< 2 years`.
 */
export function htmlToPlainText(raw: string): string {
  if (!raw) return ""
  const html = /&(lt|#60|#x3c);/i.test(raw) && !/<[a-z!/]/i.test(raw) ? decodeEntitiesOnce(raw) : raw
  const lowerHtml = html.toLowerCase()

  const out: string[] = []
  // Stack of active hidden/dropped container tags; each entry tracks tag name and nested depth.
  const hiddenStack: Array<{ tag: string; depth: number }> = []
  let i = 0
  const n = html.length

  while (i < n) {
    const lt = html.indexOf("<", i)
    if (lt === -1) {
      if (hiddenStack.length === 0) out.push(html.slice(i))
      break
    }

    if (lt > i && hiddenStack.length === 0) {
      out.push(html.slice(i, lt))
    }

    // HTML comment: <!-- ... -->
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4)
      i = end === -1 ? n : end + 3
      continue
    }

    // Only treat `<` as a tag when followed by `[a-zA-Z]`, `/[a-zA-Z]`, or `!` (e.g. DOCTYPE).
    const next = html[lt + 1]
    const isClosing = next === "/" && /[a-zA-Z]/.test(html[lt + 2] ?? "")
    const isOpening = /[a-zA-Z]/.test(next ?? "")
    const isDecl = next === "!"

    if (!isClosing && !isOpening && !isDecl) {
      if (hiddenStack.length === 0) out.push("<")
      i = lt + 1
      continue
    }

    const gt = findTagEnd(html, lt + 1)
    if (gt === -1) {
      if (hiddenStack.length === 0) out.push(html.slice(lt))
      break
    }

    if (isDecl) {
      i = gt + 1
      continue
    }

    const inside = html.slice(lt + 1, gt)
    if (isClosing) {
      const nameMatch = /^\/([a-zA-Z][a-zA-Z0-9:-]*)/.exec(inside)
      const tag = nameMatch ? nameMatch[1].toLowerCase() : ""
      if (hiddenStack.length > 0) {
        const top = hiddenStack[hiddenStack.length - 1]
        if (top.tag === tag) {
          top.depth -= 1
          if (top.depth <= 0) hiddenStack.pop()
        }
      } else if (BLOCK_CLOSE_TAGS.has(tag)) {
        out.push("\n")
      }
      i = gt + 1
      continue
    }

    const openMatch = /^([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*)$/.exec(inside)
    if (!openMatch) {
      if (hiddenStack.length === 0) out.push("<")
      i = lt + 1
      continue
    }

    const tag = openMatch[1].toLowerCase()
    const rest = openMatch[2]
    // HTML only self-closes void elements; a trailing `/>` on a non-void tag still opens it.
    const selfClosing = VOID_TAGS.has(tag)

    // Handle raw-text elements (script/style) by scanning directly to their closing tag
    // so literal `<script>` strings inside a script body never corrupt tag nesting.
    if (RAW_TEXT_DROP_TAGS.has(tag)) {
      i = skipRawTextElement(html, lowerHtml, gt + 1, tag)
      continue
    }

    if (hiddenStack.length > 0) {
      const top = hiddenStack[hiddenStack.length - 1]
      if (!selfClosing && top.tag === tag) {
        top.depth += 1
      }
      i = gt + 1
      continue
    }

    if (NESTED_DROP_TAGS.has(tag) || isHiddenAttrs(rest)) {
      if (!selfClosing) {
        hiddenStack.push({ tag, depth: 1 })
      }
      i = gt + 1
      continue
    }

    if (tag === "br") {
      out.push("\n")
    } else if (tag === "li") {
      out.push("\n- ")
    }

    i = gt + 1
  }

  const decoded = decodeEntitiesOnce(out.join(""))
  return stripControl(decoded, true)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export async function fetchApiJson<T>(
  startUrl: string,
  opts: { fetchFn?: FetchLike; baseDelayMs?: number } = {},
): Promise<T> {
  const doFetch: FetchLike = opts.fetchFn ?? ((u, init) => fetch(u, init))
  let url = startUrl
  if (!isAllowedApiUrl(url)) {
    throw new Error("Refusing to request a URL outside Greenhouse public Job Board API")
  }
  const maxRetries = 4
  const base = opts.baseDelayMs ?? 400
  let delay = base
  let retries = 0
  let redirects = 0

  for (;;) {
    const response = await doFetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    })

    if (response.status >= 300 && response.status < 400 && response.status !== 304) {
      if (++redirects > MAX_REDIRECTS) throw new Error("Too many redirects")
      url = nextRedirectUrl(url, response.headers.get("location"))
      continue
    }

    if (response.status === 429 || response.status >= 500) {
      if (retries++ >= maxRetries) {
        throw new Error(`Greenhouse API failed: ${response.status} ${response.statusText}`)
      }
      const jitter = Math.floor(Math.random() * base)
      await new Promise((r) => setTimeout(r, delay + jitter))
      delay = Math.min(delay * 2, base * 16)
      continue
    }

    if (response.status === 404) {
      throw new Error("Not found (404): verify the Greenhouse board token and job ID")
    }
    if (!response.ok) {
      throw new Error(`Greenhouse API error: ${response.status} ${response.statusText}`)
    }

    return (await response.json()) as T
  }
}
