export const BASE_URL = "https://openingsfirst.com"
export const HOST = "openingsfirst.com"
export const USER_AGENT = "Mozilla/5.0 (compatible; openingsfirst-cli/1.0; +https://github.com/ai-job-search-dev/community-portals)"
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

// robots.txt (checked 05.12.2026) disallows these prefixes; the CLI never requests them.
// `/jobs?` is the site's free-text search, so no request carries a query string at all.
export const DISALLOWED = ["/api/", "/dashboard", "/account", "/digest/", "/login/", "/auth/", "/pay", "/billing",
  "/unsubscribe/", "/onboarding", "/webhooks/", "/jobs?", "/apply/", "/start/preview", "/myjobs/", "/join", "/seen", "/heard", "/r/"]
export function allowedPath(path: string): boolean {
  // Plain slug paths only: no query, fragment, dot segments, backslashes or percent-encoding
  // (so `/%61pi/` cannot stand in for `/api/` after a redirect).
  if (!/^\/[A-Za-z0-9\/_-]*$/.test(path) || path.includes("//")) return false
  return !DISALLOWED.some(p => path.startsWith(p))
}

/** Lowercase URL slug as the site builds it: "Seattle, Washington" -> "seattle-washington", "C++" -> "c-plus-plus". */
export function slug(value: string): string {
  return value.toLowerCase().replace(/\+/g, " plus ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
}

export function retryAfterMs(value: string | null, now = Date.now()): number | null {
  if (!value) return null
  if (/^\d+$/.test(value.trim())) return Number(value) * 1000
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? Math.max(0, parsed - now) : null
}
export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>
export interface Page { html: string; path: string }
export type Getter = (path: string) => Promise<Page | null>
/**
 * GET one public page and return its HTML and final path, or null on 404/410 (gone or closed).
 * Redirects are followed by hand, at most 3 hops and only within openingsfirst.com
 * paths robots.txt allows (job IDs redirect to their canonical slug URL).
 */
export async function pageGet(path: string, deps: {
  fetch?: Fetcher; sleep?: (ms: number) => Promise<void>; random?: () => number
} = {}): Promise<Page | null> {
  const get = deps.fetch ?? fetch
  const sleep = deps.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)))
  let waited = 0, hops = 0, current = path
  for (let attempt = 0; attempt <= 6; attempt++) {
    if (!allowedPath(current)) throw new CLIError(`Refusing to request ${current}: not a public path robots.txt allows`, "DISALLOWED_PATH")
    const response = await get(`${BASE_URL}${current}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
      signal: AbortSignal.timeout(15_000), redirect: "manual",
    })
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel()
      const location = response.headers.get("Location")
      let next: URL | null = null
      try { next = location ? new URL(location, BASE_URL) : null } catch { next = null }
      if (!next || next.hostname !== HOST || next.protocol !== "https:" || ++hops > 3) throw new CLIError("OpeningsFirst redirected outside its public pages", "BAD_REDIRECT")
      current = next.pathname + next.search
      attempt--
      continue
    }
    if (response.status === 404 || response.status === 410) { await response.body?.cancel(); return null }
    if (response.status === 429 || response.status >= 500) {
      const wait = Math.max(Math.min(500 * 2 ** attempt, 8000) + Math.floor((deps.random ?? Math.random)() * 500), retryAfterMs(response.headers.get("Retry-After")) ?? 0)
      await response.body?.cancel()
      if (attempt === 6 || waited + wait > 30_000) throw new CLIError(`OpeningsFirst returned HTTP ${response.status}; retry budget exhausted. Try later.`, "RATE_OR_SERVER_ERROR")
      await sleep(wait); waited += wait
      continue
    }
    if (!response.ok) throw new CLIError(`OpeningsFirst returned HTTP ${response.status}`, "HTTP_ERROR")
    return { html: await response.text(), path: current }
  }
  throw new CLIError("OpeningsFirst request failed")
}

/** Every JSON-LD block on a page, parsed; unparsable blocks are skipped. */
export function jsonLd(html: string): RecordData[] {
  const out: RecordData[] = []
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const value = JSON.parse(m[1])
      for (const v of Array.isArray(value) ? value : [value]) if (v && typeof v === "object") out.push(v as RecordData)
    } catch { /* skip */ }
  }
  return out
}

/** A UTC calendar date; invalid dates (2026-02-30) are refused. */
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

/** Job ID from a bare number or an openingsfirst.com/job/<id>[/<slug>] URL; anything else is null. */
export function normalizeId(input: string): string | null {
  if (/^\d{1,12}$/.test(input)) return input
  try {
    const url = new URL(/^(www\.)?openingsfirst\.com\//.test(input) ? `https://${input}` : input)
    if (!["https:", "http:"].includes(url.protocol) || !["openingsfirst.com", "www.openingsfirst.com"].includes(url.hostname) || url.username || url.password || url.port) return null
    return url.pathname.match(/^\/job\/(\d{1,12})(?:\/[a-z0-9-]*)?\/?$/i)?.[1] ?? null
  } catch { return null }
}

// ---------------------------------------------------------------------------
// Entity decoding and output hygiene below are copied from thehub-search (itself
// adapted from linkedin-search), same MIT license.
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
    if (!key.startsWith("#")) return Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : whole
    const cp = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1))
    return cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : ""
  })
}
// ---------------------------------------------------------------------------
// Output hygiene (adapted from linkedin-search, same license). Posting text is
// third-party data, so markup a browser would not render is dropped before
// output: comments, <script>/<style>/<template> blocks, and elements with the
// `hidden` attribute or an inline style of display:none, visibility:hidden or
// mso-hide:all (character references in the style are decoded first), plus
// invisible Unicode. This is a best-effort filter, not a renderer: text hidden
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

// Quoted attribute values may hold `>` or a close-tag string; neither ends the tag.
const ATTRS = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

function isHiddenTag(attrs: string): boolean {
  for (const m of attrs.matchAll(/([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = m[1].toLowerCase()
    // Browsers decode character references in attribute values before the CSS
    // is parsed, so `display&#58;none` hides exactly like `display:none`.
    const value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "")
    if (name === "hidden") return true
    if (name === "style" && /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all)\b/i.test(value)) return true
  }
  return false
}

/**
 * Drop markup a browser never renders (comments, <script>/<style>/<template>
 * blocks, elements marked hidden or styled display:none) before tags are
 * stripped. An unclosed hidden element runs to the end: failing closed drops
 * visible text, failing open would leak hidden text.
 */
export function visibleHtml(html: string): string {
  const src = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    // ATTRS: a `>` or `</script>` inside a quoted attribute does not end the opening tag.
    .replace(new RegExp(String.raw`<(script|style|template)\b${ATTRS}>[\s\S]*?(?:<\/\1\s*>|$)`, "gi"), "")
  const open = new RegExp(`<([a-zA-Z][a-zA-Z0-9-]*)(\\s${ATTRS})?>`, "g")
  const kept: string[] = []
  let from = 0
  let m: RegExpExecArray | null
  while ((m = open.exec(src)) !== null) {
    if (!m[2] || !isHiddenTag(m[2])) continue
    const tag = m[1].toLowerCase()
    let end = open.lastIndex
    if (!VOID_TAGS.has(tag)) {
      // Browsers ignore a self-closing slash on a non-void element: count it like any opener.
      const same = new RegExp(`<(/?)([a-zA-Z][a-zA-Z0-9-]*)${ATTRS}>`, "g")
      same.lastIndex = end
      end = src.length
      let depth = 1
      let s: RegExpExecArray | null
      while ((s = same.exec(src)) !== null) {
        if (s[2].toLowerCase() !== tag) continue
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

export function cleanHtml(value: unknown): string | null {
  const html = text(value)
  if (!html) return null
  const stripped = visibleHtml(html)
    .replace(/<br\s*\/?\s*>|<\/(?:p|div|h[1-6]|li|ul|ol)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ").replace(new RegExp(`<${ATTRS}>`, "g"), "")
  return decodeEntities(stripped).replace(/[ \t\r]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim() || null
}


export interface JobResult {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  url: string
  ageDays: number | null
  seniority: string | null
  experience: string | null
  pay: string | null
  summary: string | null
  skills: string[]
}

function cell(row: string, cls: string): string | null {
  const m = row.match(new RegExp(`<td class="${cls}(?: [^"]*)?"[^>]*>([\\s\\S]*?)</td>`))
  if (!m) return null
  const v = cleanHtml(m[1])
  return v && v !== "–" && v !== "-" ? v : null
}

/** Parse the job rows of a public list page (or company page). Each row is followed by a hidden quick-look row. */
export function parseRows(html: string, now = Date.now()): { jobs: JobResult[]; malformed: number } {
  const jobs: JobResult[] = []
  let malformed = 0
  const parts = html.split(/<tr class="lr"/).slice(1)
  for (const part of parts) {
    const end = part.search(/<tr class="lr"|<\/tbody>/)
    const chunk = end >= 0 ? part.slice(0, end) : part
    const row = chunk.slice(0, chunk.indexOf("</tr>") + 5)
    const link = row.match(/<td class="c-role"[^>]*>\s*<a href="(\/job\/(\d{1,12})\/[a-z0-9-]*)">([\s\S]*?)<\/a>/i)
    const title = link ? cleanHtml(link[3]) : null
    if (!link || !title) { malformed++; continue }
    const age = row.match(/<time title="posted (today|yesterday|(\d+) days? ago)"/)
    const ageDays = age ? (age[1] === "today" ? 0 : age[1] === "yesterday" ? 1 : Number(age[2])) : null
    const sub = row.match(/<span class="c-sub">([\s\S]*?)<\/span>/)
    const what = chunk.match(/<p class="ql-what">([\s\S]*?)<\/p>/)
    const sk = chunk.match(/<p class="ql-sk">([\s\S]*?)<\/p>/)
    jobs.push({
      id: link[2], title, company: cell(row, "c-co"), location: cell(row, "c-loc"),
      date: ageDays === null ? null : new Date(now - ageDays * 86_400_000).toISOString().slice(0, 10),
      url: `${BASE_URL}${link[1]}`, ageDays,
      seniority: sub ? cleanHtml(sub[1]) : null, experience: cell(row, "c-exp"), pay: cell(row, "c-pay"),
      summary: what ? cleanHtml(what[1]) : null,
      skills: sk ? [...sk[1].matchAll(/<span>([\s\S]*?)<\/span>/g)].map(s => cleanHtml(s[1])).filter((s): s is string => !!s) : [],
    })
  }
  return { jobs, malformed }
}

export interface JobDetail {
  id: string; title: string; company: string | null; companySite: string | null; location: string | null
  date: string | null; validThrough: string | null; employmentType: string | null
  experienceMonths: number | null; salary: string | null; description: string | null; url: string
}
function place(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value
  const a = object(object(first).address)
  const parts = [text(a.addressLocality), text(a.addressRegion), text(a.addressCountry)].filter(Boolean)
  return parts.length ? cleanHtml(parts.join(", ")) : null
}
function salary(value: unknown): string | null {
  const s = object(value), v = object(s.value)
  const cur = text(s.currency) ?? ""
  const lo = typeof v.minValue === "number" ? v.minValue : typeof v.value === "number" ? v.value : null
  const hi = typeof v.maxValue === "number" ? v.maxValue : null
  if (lo === null) return null
  return `${cur} ${lo.toLocaleString("en-US")}${hi && hi !== lo ? `–${hi.toLocaleString("en-US")}` : ""}${text(v.unitText) ? ` per ${text(v.unitText)!.toLowerCase()}` : ""}`.trim()
}
export function toDetail(html: string, expectedId: string): JobDetail {
  const job = jsonLd(html).find(d => d["@type"] === "JobPosting")
  if (!job) throw new CLIError("The job page has no JobPosting data (it may be closed)", "NOT_FOUND")
  const url = text(job.url), title = cleanHtml(job.title)
  const id = url ? normalizeId(url) : null
  if (!title || id !== expectedId) throw new CLIError("OpeningsFirst returned an invalid or mismatched job page")
  const org = object(job.hiringOrganization), exp = object(job.experienceRequirements)
  return {
    id, title, company: cleanHtml(org.name), companySite: text(org.sameAs), location: place(job.jobLocation),
    date: date(job.datePosted), validThrough: date(job.validThrough),
    employmentType: Array.isArray(job.employmentType) ? job.employmentType.join(", ") : text(job.employmentType),
    experienceMonths: typeof exp.monthsOfExperience === "number" ? exp.monthsOfExperience : null,
    salary: salary(job.baseSalary), description: cleanHtml(job.description), url: url!,
  }
}

export function renderJobs(jobs: JobResult[], format: "table" | "plain"): string {
  if (!jobs.length) return "No results."
  if (format === "plain") return jobs.map(j => `${j.title}\n${j.company ?? "—"} · ${j.location ?? "—"}${j.pay ? ` · ${j.pay}` : ""}\nPosted: ${j.date ?? "unknown"}\n${j.url}`).join("\n\n")
  return ["TITLE\tCOMPANY\tLOCATION\tPAY\tDATE\tURL", ...jobs.map(j => [j.title, j.company ?? "—", j.location ?? "—", j.pay ?? "—", j.date ?? "unknown", j.url].map(v => v.replace(/[\t\n]/g, " ")).join("\t"))].join("\n")
}
