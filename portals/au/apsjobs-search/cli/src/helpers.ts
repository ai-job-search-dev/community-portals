// Data source: the public search behind https://www.apsjobs.gov.au/s/job-search.
// It is a Salesforce site: every read is a POST to one endpoint naming a method.
// No login, cookie or token is involved.

import { clean, stripInvisible, visibleHtml } from "./html.js"

export const BASE_URL = "https://www.apsjobs.gov.au"
export const ENDPOINT = `${BASE_URL}/s/sfsites/aura?r=1&aura.ApexAction.execute=1`
/** Fixed by the board. */
export const PAGE_SIZE = 15

const UA = "Mozilla/5.0 (compatible; apsjobs-cli/1.0)"

export function writeError(error: string, code: string): void {
  process.stderr.write(JSON.stringify({ error, code }) + "\n")
}

export class CliError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
  }
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v !== null && typeof v === "object" ? (v as Raw) : {})
const text = (v: unknown): string | null => (typeof v === "string" ? clean(v) || null : null)

/** The only two methods this CLI calls. Both read; the site's page-view counter is never touched. */
type Method = "retrieveJobListings" | "getJobDetails"

/** POST with exponential backoff on 429/5xx. Returns null on a 404. */
async function post(body: URLSearchParams): Promise<string | null> {
  const maxRetries = 6
  let delay = 500
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "User-Agent": UA, Accept: "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    })
    if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, delay + Math.floor(Math.random() * 500)))
      delay = Math.min(delay * 2, 8000)
      continue
    }
    if (response.status === 404) return null
    if (!response.ok) throw new CliError(`APSJobs answered ${response.status} ${response.statusText}`, "REQUEST_FAILED")
    return response.text()
  }
}

/** Call one method and return its result, or null when the board has no such job. */
async function callBoard(method: Method, params: Raw): Promise<unknown> {
  const action = {
    id: "1;a",
    descriptor: "aura://ApexActionController/ACTION$execute",
    callingDescriptor: "UNKNOWN",
    params: { namespace: "", classname: "aps_jobSearchController", method, params, cacheable: false, isContinuation: false },
  }
  const answer = await post(
    new URLSearchParams({
      message: JSON.stringify({ actions: [action] }),
      "aura.context": JSON.stringify({ mode: "PROD", fwuid: "", app: "siteforce:communityApp", loaded: {}, dn: [], globals: {}, uad: true }),
      "aura.pageURI": "/s/job-search",
      "aura.token": "null",
    }),
  )
  if (answer === null) return null
  let result: Raw
  try {
    const { actions } = obj(JSON.parse(answer))
    result = obj(Array.isArray(actions) ? actions[0] : null)
  } catch {
    throw new CliError("APSJobs did not answer with JSON; the site may be down or changed", "PARSE_FAILED")
  }
  if (result.state === "SUCCESS") return obj(result.returnValue).returnValue
  const message = text(obj(Array.isArray(result.error) ? result.error[0] : null).message)
  if (message === "JOB_NOT_FOUND") return null
  throw new CliError(`APSJobs refused the request: ${message ?? "no reason given"}`, "BOARD_ERROR")
}

export interface Job {
  id: string
  title: string
  company: string | null
  location: string | null
  date: string | null
  url: string
  classification: string | null
  salary: string | null
  employmentType: string | null
  category: string | null
  deadline: string | null
  vacancyNumber: string | null
}

export interface JobDetail extends Job {
  officeArrangement: string | null
  contact: string | null
  applyUrl: string | null
  description: string | null
}

const isoDate = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

/** The board separates multiple values with ";". */
const list = (v: unknown): string | null => text(v)?.split(";").map((s) => s.trim()).filter(Boolean).join("; ") || null

function salary(raw: Raw): string | null {
  const amounts = [raw.jobSalaryFrom, raw.jobSalaryTo].filter((n): n is number => typeof n === "number" && n > 0)
  return [...new Set(amounts)].map((n) => `$${Math.round(n).toLocaleString("en-AU")}`).join(" - ") || null
}

function webUrl(v: unknown): string | null {
  try {
    const url = new URL(String(v))
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null
  } catch {
    return null
  }
}

/** Null when the entry has no usable id or title, so one bad entry cannot break the rest. */
export function parseJob(value: unknown): Job | null {
  const raw = obj(value)
  const id = typeof raw.jobId === "string" ? normalizeId(raw.jobId) : null
  const title = text(raw.jobName)
  if (!id || !title) return null
  return {
    id,
    title,
    company: text(raw.departmentName),
    location: text(raw.jobLocation),
    date: isoDate(raw.jobPostedDate),
    url: `${BASE_URL}/s/job-details?Id=${id}`,
    classification: list(raw.jobClassification),
    salary: salary(raw),
    employmentType: [list(raw.jobType), list(raw.jobStatus)].filter(Boolean).join(", ") || null,
    category: list(raw.jobCategory),
    deadline: isoDate(raw.jobCloseDate),
    vacancyNumber: text(raw.vacancyNumber),
  }
}

/** Rich text to plain text, keeping paragraphs and list items on their own lines. */
export function blockText(html: unknown): string {
  if (typeof html !== "string") return ""
  return visibleHtml(html)
    .replace(/\s+/g, " ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>|<\/(p|li|ul|ol|div|h\d)>/gi, "\n")
    .split("\n")
    .map(clean)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

export function parseDetail(value: unknown): JobDetail | null {
  const job = parseJob(value)
  if (!job) return null
  const raw = obj(value)
  const sections: [string, unknown][] = [
    ["About the role", raw.jobDescription],
    ["Duties", raw.jobDuties],
    ["Eligibility and requirements", raw.jobEligibilityRequirements],
    ["Notes", raw.jobNotes],
  ]
  const description = sections
    .map(([heading, html]) => [heading, blockText(html)])
    .filter(([, body]) => body)
    .map(([heading, body]) => `${heading}\n\n${body}`)
    .join("\n\n")
  return stripInvisible({
    ...job,
    officeArrangement: list(raw.officeArrangement),
    contact: [raw.jobContact, raw.jobContactPhone, raw.jobContactEmail].map(text).filter(Boolean).join(", ") || null,
    applyUrl: webUrl(raw.applicationURL),
    description: description || null,
  })
}

/** An 18-character job id, bare or in the Id parameter of an APSJobs job link. */
export function normalizeId(input: string): string | null {
  let id = input.trim()
  if (/^https?:\/\//i.test(id)) {
    let url: URL
    try {
      url = new URL(id)
    } catch {
      return null
    }
    if (!/^(www\.)?apsjobs\.gov\.au$/i.test(url.hostname) || url.pathname.replace(/\/$/, "") !== "/s/job-details") return null
    id = url.searchParams.get("Id") ?? url.searchParams.get("id") ?? ""
  }
  return /^a05[A-Za-z0-9]{15}$/.test(id) ? id : null
}

export interface SearchQuery {
  query?: string
  state?: string
  category?: string
  levels?: string[]
  page: number
}

export async function searchJobs(q: SearchQuery): Promise<{ total: number; jobs: Job[] }> {
  const filter = {
    searchString: q.query ?? null,
    state: q.state ? [q.state] : null,
    category: q.category ? [q.category] : null,
    classification: q.levels ?? null,
    offset: (q.page - 1) * PAGE_SIZE,
    offsetIsLimit: false,
  }
  const { jobListingCount: total, jobListings } = obj(await callBoard("retrieveJobListings", { filter: JSON.stringify(filter) }))
  if (typeof total !== "number" || !Array.isArray(jobListings)) {
    throw new CliError("APSJobs' answer held no job list; its format may have changed", "PARSE_FAILED")
  }
  const jobs = jobListings.map(parseJob).filter((j) => j !== null)
  if (jobListings.length > 0 && jobs.length === 0) {
    throw new CliError("No readable jobs; APSJobs' format may have changed", "PARSE_FAILED")
  }
  return { total, jobs: stripInvisible(jobs) }
}

export async function fetchJob(id: string): Promise<JobDetail | null> {
  const raw = await callBoard("getJobDetails", { jobId: id })
  if (raw === null) return null
  const job = parseDetail(raw)
  if (!job) throw new CliError("The job loaded but could not be read; APSJobs' format may have changed", "PARSE_FAILED")
  return job
}

/** Today's date in Canberra minus N days, as YYYY-MM-DD. */
export function cutoffDate(days: number, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(new Date(now.getTime() - days * 86400000))
}
