export const ORIGIN = 'https://roleweek.com'
/**
 * Names this portal, never the person: RoleWeek's answers put it on their links as `utm_source`, so the site can
 * count the visits that come from here.
 */
export const TAG = 'mcp-ai-job-search'
/** RoleWeek's search for programs, listed in https://roleweek.com/llms.txt: read-only, no sign-in. */
export const SEARCH_PATH = `/api/mcp?src=${TAG}`
/** A role's own page. Search and role pages are the only addresses this CLI can request. */
const ROLE_PATH = /^\/job\/([a-z0-9][a-z0-9-]{2,220})\/$/
const USER_AGENT = 'Mozilla/5.0 (compatible; roleweek-cli/1.0)'

export class CLIError extends Error {
  constructor(message: string, public code: string) { super(message) }
}
export function writeError(error: unknown): void {
  process.stderr.write(JSON.stringify({
    error: stripInvisible(error instanceof Error ? error.message : String(error)),
    code: error instanceof CLIError ? error.code : 'UNEXPECTED',
  }) + '\n')
}

export type RecordData = Record<string, unknown>
export function object(value: unknown): RecordData {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordData : {}
}
/** What a reader can see of a text, without the blanks around it; null when that is nothing. */
export function text(value: unknown): string | null {
  return typeof value === 'string' ? stripInvisible(value).trim() || null : null
}
/** A text for one line of output: no line of it can pass for a line of this CLI. */
export function line(value: unknown): string | null {
  return text(value)?.replace(/\s+/g, ' ') ?? null
}
/** A web address as the site gives it; `javascript:` and the like are none. */
export function webAddress(value: unknown): string | null {
  const address = line(value)
  return address && /^https?:\/\/[^\s/]/i.test(address) ? address : null
}

// ---------------------------------------------------------------- requests
export type Fetcher = (input: string, init: RequestInit) => Promise<Response>
export interface Deps {
  fetch?: Fetcher
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => number
}

const MAX_RETRIES = 6
const MAX_WAIT_MS = 30_000
const TIMEOUT_MS = 20_000
/** The most one answer may hold, unpacked. A role's page has about 120 KB, a search under 10 KB. */
const MAX_BYTES = 3_000_000

export function retryAfterMs(value: string | null, now: number): number {
  if (!value) return 0
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000
  const at = Date.parse(value)
  return Number.isFinite(at) ? Math.max(0, at - now) : 0
}

/** The body of an answer, read piece by piece: past MAX_BYTES it is refused and the rest is not fetched. */
async function bodyOf(answer: Response): Promise<string> {
  const letters = new TextDecoder()
  let body = '', size = 0
  for await (const piece of answer.body ?? []) {
    size += piece.byteLength
    if (size > MAX_BYTES) throw new CLIError(`RoleWeek's answer is larger than ${MAX_BYTES / 1_000_000} MB, far more than a search or a role's page holds, so it was not read to its end`, 'BAD_RESPONSE')
    body += letters.decode(piece, { stream: true })
  }
  return body + letters.decode()
}

/**
 * One request to roleweek.com and its whole body. 429 and 5xx are tried again with exponential backoff, jitter and
 * Retry-After, for at most 6 retries and 30 seconds of waiting. Redirects come back as they are, never followed here.
 */
async function send(path: string, init: { method: string; accept: string; body?: string }, deps: Deps):
    Promise<{ status: number; location: string | null; body: string }> {
  const get = deps.fetch ?? ((input, options) => fetch(input, options))
  const sleep = deps.sleep ?? (ms => new Promise<void>(done => setTimeout(done, ms)))
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: init.accept }
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'
  let waited = 0
  for (let attempt = 0; ; attempt++) {
    let status: number, body: string, answer: Response
    try {
      answer = await get(ORIGIN + path, {
        method: init.method, headers, body: init.body, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      status = answer.status
      body = await bodyOf(answer)
    } catch (error) {
      if (error instanceof CLIError) throw error
      throw new CLIError(`RoleWeek could not be reached: ${error instanceof Error ? error.message : String(error)}`, 'REQUEST_FAILED')
    }
    if (status !== 429 && status < 500) return { status, location: answer.headers.get('Location'), body }
    const backoff = Math.min(500 * 2 ** attempt, 8000) + Math.floor((deps.random ?? Math.random)() * 500)
    const wait = Math.max(backoff, retryAfterMs(answer.headers.get('Retry-After'), (deps.now ?? Date.now)()))
    if (attempt === MAX_RETRIES || waited + wait > MAX_WAIT_MS) {
      throw new CLIError(`RoleWeek answered HTTP ${status} and did not recover in time; try again later`, 'RATE_OR_SERVER_ERROR')
    }
    await sleep(wait)
    waited += wait
  }
}

/** The text of one `search_jobs` answer. An address that moved, or an answer in another shape, is an error, never "no results". */
export async function searchAnswer(args: RecordData, deps: Deps = {}): Promise<string> {
  const { status, body } = await send(SEARCH_PATH, {
    method: 'POST', accept: 'application/json',
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_jobs', arguments: args } }),
  }, deps)
  if (status !== 200) throw new CLIError(`RoleWeek's search answered HTTP ${status}; its address may have changed`, 'HTTP_ERROR')
  let answer: RecordData
  try { answer = object(JSON.parse(body)) } catch { throw new CLIError("RoleWeek's search did not answer in JSON", 'BAD_RESPONSE') }
  const result = object(answer.result)
  const said = text(object(Array.isArray(result.content) ? result.content[0] : null).text)
  if (!said) throw new CLIError(text(object(answer.error).message) ?? "RoleWeek's search answered without a text", 'BAD_RESPONSE')
  if (result.isError) throw new CLIError(said, said.startsWith('RoleWeek does not cover ') ? 'UNKNOWN_PLACE' : 'SEARCH_FAILED')
  return said
}

/**
 * A role's page and the id it answers to, or null when it is gone (404, 410). At most 3 redirects are followed by hand,
 * and only to another role page on https://roleweek.com without a query.
 */
export async function rolePage(id: string, deps: Deps = {}): Promise<{ html: string; id: string } | null> {
  let path = `/job/${id}/`
  for (let hop = 0; hop <= 3; hop++) {
    const { status, location, body } = await send(path, { method: 'GET', accept: 'text/html' }, deps)
    if (status === 404 || status === 410) return null
    if (status >= 300 && status < 400) {
      let next: URL | null = null
      try { next = location ? new URL(location, ORIGIN) : null } catch { /* refused below */ }
      if (!next || next.href !== ORIGIN + next.pathname || !ROLE_PATH.test(next.pathname)) {
        throw new CLIError('RoleWeek sent this role to an address that is no role page', 'BAD_REDIRECT')
      }
      path = next.pathname
      continue
    }
    if (status !== 200) throw new CLIError(`RoleWeek answered HTTP ${status} for this role`, 'HTTP_ERROR')
    return { html: body, id: path.match(ROLE_PATH)?.[1] ?? id }
  }
  throw new CLIError('RoleWeek redirected this role too often', 'BAD_REDIRECT')
}

/** The id in a search result, or in a roleweek.com/job/<id>/ address; null for anything else. */
export function roleId(input: string): string | null {
  const value = input.trim()
  if (ROLE_PATH.test(`/job/${value}/`)) return value
  try {
    const url = new URL(value.startsWith('roleweek.com/') ? `https://${value}` : value)
    if (url.origin !== ORIGIN || url.username || url.password) return null
    return url.pathname.replace(/\/*$/, '/').match(ROLE_PATH)?.[1] ?? null
  } catch { return null }
}
export function roleUrl(id: string): string {
  return `${ORIGIN}/job/${id}/?utm_source=${TAG}`
}

// ---------------------------------------------------------------- dates
/** The calendar day RoleWeek shows for a posting: the US Pacific day, or the day itself when the employer gave only a date. */
export function postedDay(value: unknown): string | null {
  const raw = text(value)
  const m = raw?.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z)?$/)
  if (!raw || !m) return null
  const day = `${m[1]}-${m[2]}-${m[3]}`
  const at = new Date(raw)
  // `new Date("2026-02-30")` is refused or moved on to March, depending on the engine: neither is a posting date
  if (!Number.isFinite(at.getTime()) || at.toISOString().slice(0, 10) !== day) return null
  if (!m[4] || m[4] === '00:00:00') return day
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

// ---------------------------------------------------------------- page data and text
/** Every JSON-LD node on a page, arrays and `@graph` opened up; a block that is not JSON is skipped. */
export function jsonLd(html: string): RecordData[] {
  const out: RecordData[] = []
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)) {
    let value: unknown
    try { value = JSON.parse(m[1] ?? '') } catch { continue }
    for (const node of Array.isArray(value) ? value : [value]) {
      const graph = object(node)['@graph']
      for (const inner of Array.isArray(graph) ? graph : [node]) out.push(object(inner))
    }
  }
  return out
}
export function isType(node: RecordData, type: string): boolean {
  const t = node['@type']
  return Array.isArray(t) ? t.includes(type) : t === type
}

// Hidden markup and invisible characters: visibleHtml and stripInvisible are linkedin-search's (this repository, MIT),
// with these additions: a style is read with its character references decoded, as a browser reads it; the text inside
// <noscript> and frames goes too, and everything after a tag that never ends; removals repeat until nothing changes.
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  hellip: '…', bull: '•', middot: '·', eacute: 'é', Eacute: 'É', egrave: 'è', agrave: 'à', ccedil: 'ç', colon: ':', semi: ';', Tab: '\t', NewLine: '\n',
}
/** One pass, so `&amp;lt;` becomes `&lt;` and stays that way; a name this table does not hold is left as it is. */
export function decodeEntities(value: string): string {
  return value.replace(/&(?:#(\d+);?|#[xX]([\da-fA-F]+);?|([a-zA-Z]+);)/g, (whole, dec?: string, hex?: string, name?: string) => {
    if (name) return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] ?? whole : whole
    const point = dec ? Number(dec) : parseInt(hex ?? '', 16)
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : ''
  })
}

const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu
/** Strip control, bidi, zero-width, variation-selector and tag characters from every string in a result: the output boundary. */
export function stripInvisible<T>(value: T): T {
  if (typeof value === 'string') return value.replace(INVISIBLE_CHARS, '') as T
  if (Array.isArray(value)) return value.map(stripInvisible) as T
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripInvisible(v)])) as T
  }
  return value
}

// Quoted attribute values may hold `>` or a close-tag string; neither ends the tag.
const ATTRS = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`
const NEVER_SHOWN = new RegExp(`<(script|style|template|noscript|iframe|noembed|noframes)\\b${ATTRS}>[\\s\\S]*?(?:</\\1\\b[^>]*>|$)`, 'gi')
/** A tag with any stray `<` and `/` right before it, so that removing it leaves nothing that opens another. */
const ANY_TAG = new RegExp(`<[</]*[a-zA-Z]${ATTRS}>`, 'g')
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

/** Whether an opening tag's attributes keep it from rendering: `hidden`, or an inline style that hides it. */
function isHiddenTag(attrs: string): boolean {
  for (const m of attrs.matchAll(/([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = (m[1] ?? '').toLowerCase()
    const value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
    if (name === 'hidden') return true
    if (name === 'style' && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all)\b/i.test(value)) return true
  }
  return false
}

/**
 * Where the element opened just before `from` ends: `inner` before its own close tag, `end` past it; the end of the text when it has none.
 * Every tag on the way is read whole, so a close tag inside a quoted attribute ends nothing, and a tag that never ends holds all the rest.
 * What stands in a <textarea> or <title> is text, tags and all: only its own close tag ends it, be it this element or one inside.
 */
function elementEnd(html: string, tag: string, from: number): { inner: number; end: number } {
  const textOnly = /^(?:textarea|title)$/i
  const closeOf = (name: string, start: number) => {
    const at = html.slice(start).search(new RegExp(`</${name}(?=[\\s/>])`, 'i'))
    return at < 0 ? html.length : start + at
  }
  if (textOnly.test(tag)) from = closeOf(tag, from)
  const same = new RegExp(`<(/?)([a-zA-Z][^\\s/>]*)(?:${ATTRS}(>)|[\\s\\S]*$)`, 'g')
  same.lastIndex = from
  let depth = 1
  for (let m = same.exec(html); m; m = same.exec(html)) {
    if (!m[3]) break
    if (!m[1] && textOnly.test(m[2] ?? '')) same.lastIndex = closeOf(m[2] ?? '', same.lastIndex)
    if ((m[2] ?? '').toLowerCase() !== tag.toLowerCase()) continue
    depth += m[1] ? -1 : 1
    if (depth === 0) return { inner: m.index, end: same.lastIndex }
  }
  return { inner: html.length, end: html.length }
}

/** Remove every match, again and again until nothing changes: what stands around a match can never close up into a new one. */
function without(value: string, pattern: RegExp): string {
  for (let before = ''; before !== value;) {
    before = value
    value = value.replace(pattern, '')
  }
  return value
}

/**
 * Drop markup a browser never renders (comments, <script>, <style>, <template>, the fallback text of <noscript> and
 * frames, elements marked `hidden` or styled away) before the tags go. An unclosed hidden element runs to the end:
 * better to lose text than to leak hidden text.
 */
export function visibleHtml(html: string): string {
  const src = without(without(html, /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*>/g), NEVER_SHOWN)
  const open = new RegExp(`<([a-zA-Z][^\\s/>]*)(\\s${ATTRS})?>`, 'g')
  let kept = '', from = 0
  for (let m = open.exec(src); m; m = open.exec(src)) {
    if (!m[2] || !isHiddenTag(m[2])) continue
    const tag = (m[1] ?? '').toLowerCase()
    kept += src.slice(from, m.index)
    from = VOID_TAGS.has(tag) ? open.lastIndex : elementEnd(src, tag, open.lastIndex).end
    open.lastIndex = from
  }
  return kept + src.slice(from)
}

/**
 * HTML to readable text: what a reader sees, one line per paragraph, list item or table row, entities decoded once, and
 * no line break but "\n". Invisible characters go last: a form feed taken out of `<p\fhidden>` would make a tag that shows.
 */
export function cleanHtml(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const lines = visibleHtml(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/<\/(?:p|div)\s*>\s*(?=<\/li\s*>)/gi, ' ')
    .replace(new RegExp(`<li\\b${ATTRS}>(?:\\s*<(?:p|div)\\b${ATTRS}>)?`, 'gi'), '\n• ')
    .replace(new RegExp(`<(?:h[1-6]|hr)\\b${ATTRS}>|</(?:p|div|h[1-6]|ul|ol|table|pre)\\s*>`, 'gi'), '\n\n')
    .replace(/<br\s*\/?\s*>|<\/tr\s*>/gi, '\n')
    .replace(/<\/t[dh]\s*>/gi, ' ')
  const bare = without(lines, ANY_TAG)
  const unfinished = bare.search(/<\/?[a-zA-Z]/)
  return stripInvisible(decodeEntities(unfinished < 0 ? bare : bare.slice(0, unfinished))).replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim() || null
}

/** The inside of the first element that opens with `opening`, for the parts of a page JSON-LD does not carry. */
export function inside(html: string, opening: RegExp): string | null {
  const m = opening.exec(html)
  const tag = m?.[0].match(/^<([a-z][a-z0-9]*)/i)?.[1]
  if (!m || !tag) return null
  const from = m.index + m[0].length
  return html.slice(from, elementEnd(html, tag, from).inner)
}
