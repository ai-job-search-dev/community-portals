// Data source: the official RSS feed of all current ACT Government vacancies,
// plus the public posting pages it links to. No authentication required.

import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { clean, stripInvisible, visibleHtml } from "./html.js"

export { stripInvisible }

export const BASE_URL = "https://www.jobs.act.gov.au"
export const FEED_URL = `${BASE_URL}/rss/subscribe?search_page_449671_submit_button=all`

const UA = "Mozilla/5.0 (compatible; actgov-cli/1.0)"
/** The feed declares <ttl>15</ttl>, so one download serves every search for 15 minutes. */
const FEED_TTL_MS = 15 * 60 * 1000

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

/** GET with exponential backoff on 429/5xx. Returns "" on a 404. */
export async function textFetch(url: string): Promise<string> {
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": UA, "Accept-Language": "en-AU,en;q=0.9" },
      signal: AbortSignal.timeout(20000),
    })
    if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, delay + Math.floor(Math.random() * 500)))
      delay = Math.min(delay * 2, 8000)
      continue
    }
    if (response.status === 404) return ""
    if (!response.ok) throw new Error(`Request failed: ${response.status} ${response.statusText}`)
    return response.text()
  }
}

/** The feed, from the local cache when it is under 15 minutes old. */
export async function fetchFeed(): Promise<string> {
  const dir = join(tmpdir(), "actgov-search")
  const file = join(dir, "feed.xml")
  try {
    if (Date.now() - statSync(file).mtimeMs < FEED_TTL_MS) return readFileSync(file, "utf8")
  } catch {
    // Not cached yet.
  }
  const xml = await textFetch(FEED_URL)
  if (!xml.includes("<rss")) throw new Error("The ACT Government feed did not return RSS")
  try {
    mkdirSync(dir, { recursive: true })
    // Write then rename: parallel searches must never read a half-written feed.
    const partial = `${file}.${process.pid}`
    writeFileSync(partial, xml)
    renameSync(partial, file)
  } catch {
    // The cache only saves requests; a search works without it.
  }
  return xml
}

export interface Job {
  id: string
  title: string
  company: string | null
  location: string
  date: string | null
  url: string
  classification: string | null
  salary: string | null
  employmentType: string | null
  deadline: string | null
}

export interface JobDetail extends Job {
  description: string | null
}

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
]

/** "22 December 2026" or "Tue, 22 Dec 2026 00:00:00 +1100" to 2026-12-22, keeping Canberra's calendar day. */
export function toIsoDate(text: string | null | undefined): string | null {
  const m = text?.match(/(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})/)
  if (!m) return null
  const month = MONTHS.findIndex((name) => name.startsWith(m[2].toLowerCase()))
  return month === -1 ? null : `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`
}

/** "digital-canberra/temporary/73102" from a posting URL or an id; null for anything else. */
export function normalizeId(input: string): string | null {
  let path = input.trim()
  if (/^https?:\/\//i.test(path)) {
    let url: URL
    try {
      url = new URL(path)
    } catch {
      return null
    }
    if (!/^(www\.)?jobs\.act\.gov\.au$/i.test(url.hostname) || !url.pathname.startsWith("/jobs/")) return null
    path = url.pathname.slice("/jobs/".length)
  }
  path = path.split("#")[0].replace(/\/$/, "")
  return /^[a-z0-9-]+\/[a-z0-9-]+\/[^/?\s]+$/i.test(path) && !path.includes("..") ? path : null
}

function agencyFromId(id: string): string {
  const words = id.split("/")[0].split("-")
  return words.map((w) => (w === "and" || w === "of" ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ")
}

/** Parse the feed one <item> at a time, so a malformed item cannot break the rest. */
export function parseFeed(xml: string): Job[] {
  const jobs = new Map<string, Job>()
  for (const chunk of xml.split("<item>").slice(1)) {
    const tag = (name: string) => clean(chunk.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? "")
    const id = normalizeId(tag("link"))
    // The feed's <title> is the classification and pay; the job's name opens <description>.
    const body = tag("description").match(/^(.*?) -- \[(.*?)\] -- (.*)$/)
    if (!id || !body) continue
    const [classification, ...pay] = tag("title").split(" -- ")
    jobs.set(id, {
      id,
      title: body[1],
      company: `ACT Government - ${agencyFromId(id)}`,
      location: "Canberra, ACT",
      date: toIsoDate(tag("pubDate")),
      url: `${BASE_URL}/jobs/${id}`,
      classification: classification || null,
      salary: pay.join(" ") || null,
      employmentType: body[2] || null,
      deadline: body[3].match(/Closing date: (\d{4}-\d{2}-\d{2})/)?.[1] ?? null,
    })
  }
  return [...jobs.values()]
}

/** Every word of the query must start a word in the title, classification or agency. */
export function matchesQuery(job: Job, query: string): boolean {
  const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const haystack = words(`${job.title} ${job.classification ?? ""} ${job.company ?? ""}`)
  // Whole-word for short terms: "it" must not match "item".
  return words(query).every((q) => haystack.some((w) => (q.length < 4 ? w === q : w.startsWith(q))))
}

/** IT work, by ACTPS classification or by the job's name. */
export function isIct(job: Job): boolean {
  return (
    /information technology|\bICT\b/i.test(job.classification ?? "") ||
    /\bIT\b/.test(job.title) ||
    /\b(ICT|service ?desk|help ?desk|desktop|systems? (support|admin\w*|officer)|applications? support|cyber|software|network (engineer|admin\w*|officer)|technical support|digital support)\b/i.test(job.title)
  )
}

/** Today's date in Canberra minus N days, as YYYY-MM-DD. */
export function cutoffDate(days: number, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date(now.getTime() - days * 86400000))
}

/** Parse one posting page. Returns null when the page holds no posting. */
export function parseDetail(html: string, id: string): JobDetail | null {
  const start = html.search(/<div[^>]*\bid="main"/)
  if (start === -1) return null
  const footer = html.indexOf("<footer", start)
  const main = visibleHtml(html.slice(start, footer === -1 ? undefined : footer))
  const heading = main.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1]
  const details = main.search(/<strong>\s*Details:/i)
  if (!heading || details === -1) return null

  const field = (label: string) =>
    clean(main.match(new RegExp(`<strong>\\s*${label}:?\\s*</strong>([\\s\\S]*?)(?:<br|</p>)`, "i"))?.[1] ?? "") || null
  const [title, employmentType] = heading.split(/<br\s*\/?>/i).map(clean)
  const directorate = field("Directorate")
  const documents = main.indexOf('position-documents', details)
  const description = main
    .slice(details, documents === -1 ? undefined : main.lastIndexOf("<div", documents))
    .replace(/\s+/g, " ")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>|<\/(p|li|ul|ol|div|h\d)>/gi, "\n")
    .split("\n")
    .map(clean)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()

  return {
    id,
    title,
    company: `ACT Government - ${directorate ?? agencyFromId(id)}`,
    location: "Canberra, ACT",
    date: toIsoDate(field("Advertised \\(Gazettal date\\)")),
    url: `${BASE_URL}/jobs/${id}`,
    classification: field("Classification"),
    salary: field("Salary"),
    employmentType: employmentType || null,
    deadline: toIsoDate(main.match(/Closes:\s*([^<]+)/i)?.[1]),
    description: description || null,
  }
}
