// Data source: the public search behind https://www.apsjobs.gov.au/s/job-search.
// It is a Salesforce site: every read is a POST to one endpoint naming a method.
// No login, cookie or token is involved.

import { blockText, clean, stripInvisible } from "./html.js"

export const BASE_URL = "https://www.apsjobs.gov.au"
export const ENDPOINT = `${BASE_URL}/s/sfsites/aura?r=1&aura.ApexAction.execute=1`
/** Rows per request, fixed by the board. */
const BOARD_PAGE = 15
/** Rows per --page: up to three requests, made only while more rows are wanted. */
export const PAGE_SIZE = 45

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

/** POST with exponential backoff on 429/5xx. */
async function post(body: URLSearchParams): Promise<string> {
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
    // Includes 404: a missing job is a normal answer, so a 404 means the service itself has moved.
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
  /** The board's "Programs and Initiatives", some of which limit who may apply. */
  initiatives: string | null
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

/** Whether the job is limited to certain applicants, such as current APS employees. */
export const isRestricted = (job: Job): boolean => /identified|affirmative|employees only/i.test(job.initiatives ?? "")

/** Agencies enter links with or without "https://", and sometimes a mailbox instead. */
function applyLink(v: unknown): string | null {
  const entered = typeof v === "string" ? v.trim() : ""
  if (/^[^\s@/:]+@[^\s@/:]+\.[a-z]+$/i.test(entered)) return `mailto:${entered}`
  try {
    const url = new URL(/^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#]|$)/i.test(entered) ? `https://${entered}` : entered)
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
    initiatives: list(raw.positionInitiatives),
  }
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
    applyUrl: applyLink(raw.applicationURL),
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

/**
 * Outside quotes, turn joining punctuation into spaces: the board finds nothing for
 * "data-analyst" and drops matches for "policy & research". Vacancy numbers keep their hyphen.
 */
export function plainQuery(query: string): string {
  return query
    .split(/("[^"]*")/)
    .map((part) => (part.startsWith('"') ? part : part.replace(/\bVN-\d+|(?<=\w)[-/&](?=\w{2})|\s&\s/gi, (m) => (/^VN/i.test(m) ? m : " "))))
    .join("")
    .trim()
}

export interface SearchQuery {
  query?: string
  state?: string
  category?: string
  levels?: string[]
  page: number
  jobage?: number
  limit?: number
}

async function boardPage(q: SearchQuery, offset: number): Promise<{ total: number; rows: unknown[] }> {
  const filter = {
    searchString: q.query === undefined ? null : plainQuery(q.query),
    state: q.state ? [q.state] : null,
    category: q.category ? [q.category] : null,
    classification: q.levels ?? null,
    offset,
    offsetIsLimit: false,
  }
  const { jobListingCount: total, jobListings } = obj(await callBoard("retrieveJobListings", { filter: JSON.stringify(filter) }))
  if (typeof total !== "number" || !Array.isArray(jobListings)) {
    throw new CliError("APSJobs' answer held no job list; its format may have changed", "PARSE_FAILED")
  }
  return { total, rows: jobListings }
}

/** One page of results, and whether more matches exist beyond the ones returned. */
export async function searchJobs(q: SearchQuery): Promise<{ total: number; jobs: Job[]; hasMore: boolean }> {
  // The board's own age filter returns nothing for any value, so age is applied here. Results
  // arrive newest first, so the first job past the cutoff ends the search.
  const since = q.jobage === undefined ? null : cutoffDate(q.jobage)
  const limit = Math.min(q.limit ?? PAGE_SIZE, PAGE_SIZE)
  const start = (q.page - 1) * PAGE_SIZE
  const jobs: Job[] = []
  for (let offset = start; ; offset += BOARD_PAGE) {
    const { total, rows } = await boardPage(q, offset)
    const parsed = rows.map(parseJob).filter((j) => j !== null)
    if (rows.length > 0 && parsed.length === 0) {
      throw new CliError("No readable jobs; APSJobs' format may have changed", "PARSE_FAILED")
    }
    const recent = parsed.filter((j) => !since || (j.date !== null && j.date >= since))
    jobs.push(...recent)
    const pastCutoff = since !== null && parsed.some((j) => j.date !== null && j.date < since)
    const ended = pastCutoff || rows.length === 0 || offset + rows.length >= total
    if (ended || jobs.length >= limit || offset + BOARD_PAGE >= start + PAGE_SIZE) {
      return { total, jobs: stripInvisible(jobs.slice(0, limit)), hasMore: !ended || jobs.length > limit }
    }
  }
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
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(now)
  // Count calendar days, not 24-hour blocks: days are 23 or 25 hours long when daylight saving changes.
  return new Date(Date.parse(today) - Math.min(days, 36500) * 86400000).toISOString().slice(0, 10)
}
