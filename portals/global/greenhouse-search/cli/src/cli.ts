#!/usr/bin/env bun
// Self-contained CLI for searching jobs on any company's public Greenhouse Job Board API.
// Zero runtime dependencies; runs anywhere `bun` is installed.

import {
  buildJobDetailUrl,
  buildJobsListUrl,
  cleanDeep,
  fetchApiJson,
  htmlToPlainText,
  oneLine,
  parseJobRef,
  writeError,
  type FetchLike,
} from "./helpers.js"

const HELP = `greenhouse-cli - search jobs on any company's public Greenhouse Job Board API

USAGE
  bun run src/cli.ts search --company <board-token> [flags]
  bun run src/cli.ts detail <url-or-board/id> [--company <board-token>] [--format json|plain]

SEARCH FLAGS
  --company, -c <token>      Required. Greenhouse board token (e.g. "stripe", "deepintent").
  --query, -q <text>         Case-insensitive substring match within title, location, or department.
  --location, -l <text>      Case-insensitive substring match against location.
  --department, -d <text>    Case-insensitive substring match against department name.
  --jobage <days>            Only postings updated within the last N days.
  --limit, -n <n>            Cap number of emitted results after filtering.
  --format, -f <fmt>         json (default) | table | plain.

DETAIL
  <url-or-board/id>          Full Greenhouse job URL, "<board>/<id>", or numeric "<id>" with --company.
  --format, -f <fmt>         json (default) | plain.

EXAMPLES
  bun run src/cli.ts search -c deepintent -q "Software" -l Pune --format table
  bun run src/cli.ts detail "https://job-boards.greenhouse.io/deepintent/jobs/6241731004" --format plain
`

export class ArgError extends Error {
  readonly code: string
  constructor(message: string, code = "BAD_ARGS") {
    super(message)
    this.code = code
  }
}

export interface ParsedArgs {
  help: boolean
  command?: string
  positional: string[]
  format: string
  flags: Record<string, string | number | undefined>
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = []
  const flags: Record<string, string | number | undefined> = {}
  let format = "json"
  let help = false
  let command: string | undefined

  const takeValue = (flag: string, i: number): [string, number] => {
    const val = argv[i + 1]
    if (val === undefined || val.startsWith("-")) {
      throw new ArgError(`Flag ${flag} requires a value`, "MISSING_VALUE")
    }
    return [val, i + 1]
  }

  const takePositiveInt = (flag: string, raw: string): number => {
    if (!/^[0-9]+$/.test(raw)) {
      throw new ArgError(`Flag ${flag} expects a positive integer`, "BAD_NUMBER")
    }
    const n = Number.parseInt(raw, 10)
    if (!Number.isSafeInteger(n) || n <= 0) {
      throw new ArgError(`Flag ${flag} expects a positive integer`, "BAD_NUMBER")
    }
    return n
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "-h" || arg === "--help") {
      help = true
      continue
    }
    if (!command && !arg.startsWith("-")) {
      command = arg
      continue
    }
    switch (arg) {
      case "--company":
      case "-c": {
        const [v, next] = takeValue(arg, i)
        flags.company = v
        i = next
        break
      }
      case "--query":
      case "-q": {
        const [v, next] = takeValue(arg, i)
        flags.query = v
        i = next
        break
      }
      case "--location":
      case "-l": {
        const [v, next] = takeValue(arg, i)
        flags.location = v
        i = next
        break
      }
      case "--department":
      case "-d": {
        const [v, next] = takeValue(arg, i)
        flags.department = v
        i = next
        break
      }
      case "--jobage": {
        const [v, next] = takeValue(arg, i)
        flags.jobage = takePositiveInt(arg, v)
        i = next
        break
      }
      case "--limit":
      case "-n": {
        const [v, next] = takeValue(arg, i)
        flags.limit = takePositiveInt(arg, v)
        i = next
        break
      }
      case "--format":
      case "-f": {
        const [v, next] = takeValue(arg, i)
        format = v
        i = next
        break
      }
      default: {
        if (arg.startsWith("-")) {
          throw new ArgError(`Unknown flag "${arg}"`, "UNKNOWN_FLAG")
        }
        positional.push(arg)
      }
    }
  }

  return { help, command, positional, format, flags }
}

export interface SearchOpts {
  company: string
  query?: string
  location?: string
  department?: string
  jobageDays?: number
  limit?: number
  format: "json" | "table" | "plain"
  fetchFn?: FetchLike
  nowMs?: number
}

interface RawNamedEntity {
  id?: number
  name?: string
  location?: string | null
}

interface RawGreenhouseJob {
  id?: number
  title?: string
  company_name?: string
  location?: { name?: string } | null
  absolute_url?: string
  first_published?: string | null
  updated_at?: string | null
  requisition_id?: string | null
  language?: string | null
  application_deadline?: string | null
  content?: string | null
  departments?: RawNamedEntity[]
  offices?: RawNamedEntity[]
}

export interface SearchJob {
  id: string
  title: string
  company: string
  location: string
  departments: string[]
  url: string
  firstPublished: string | null
  updatedAt: string | null
  requisitionId: string | null
}

function isUsableJob(j: RawGreenhouseJob): j is RawGreenhouseJob & { id: number; title: string; absolute_url: string } {
  return (
    typeof j.id === "number" &&
    Number.isFinite(j.id) &&
    typeof j.title === "string" &&
    oneLine(j.title).length > 0 &&
    typeof j.absolute_url === "string" &&
    /^https?:\/\//i.test(j.absolute_url)
  )
}

function normalizeJob(j: RawGreenhouseJob & { id: number; title: string; absolute_url: string }, fallbackBoard: string): SearchJob {
  const departments = Array.isArray(j.departments)
    ? j.departments.map((d) => (typeof d?.name === "string" ? oneLine(d.name) : "")).filter(Boolean)
    : []
  return {
    id: String(j.id),
    title: oneLine(j.title),
    company: typeof j.company_name === "string" && j.company_name.trim() ? oneLine(j.company_name) : oneLine(fallbackBoard),
    location: typeof j.location?.name === "string" ? oneLine(j.location.name) : "",
    departments,
    url: oneLine(j.absolute_url),
    firstPublished: typeof j.first_published === "string" ? oneLine(j.first_published) : null,
    updatedAt: typeof j.updated_at === "string" ? oneLine(j.updated_at) : null,
    requisitionId: typeof j.requisition_id === "string" && j.requisition_id.trim() ? oneLine(j.requisition_id) : null,
  }
}

export function filterJobs(jobs: SearchJob[], opts: SearchOpts): SearchJob[] {
  const q = opts.query?.trim().toLowerCase()
  const loc = opts.location?.trim().toLowerCase()
  const dept = opts.department?.trim().toLowerCase()
  const now = opts.nowMs ?? Date.now()
  const cutoffMs = opts.jobageDays !== undefined ? now - opts.jobageDays * 86_400_000 : undefined

  const filtered = jobs.filter((job) => {
    if (q) {
      const hay = [job.title, job.location, ...job.departments].join("\0").toLowerCase()
      if (!hay.includes(q)) return false
    }
    if (loc && !job.location.toLowerCase().includes(loc)) return false
    if (dept && !job.departments.some((d) => d.toLowerCase().includes(dept))) return false
    if (cutoffMs !== undefined) {
      const ts = Date.parse(job.updatedAt ?? job.firstPublished ?? "")
      if (!Number.isFinite(ts) || ts < cutoffMs) return false
    }
    return true
  })

  filtered.sort((a, b) => {
    const ta = Date.parse(a.updatedAt ?? a.firstPublished ?? "") || 0
    const tb = Date.parse(b.updatedAt ?? b.firstPublished ?? "") || 0
    return tb - ta
  })

  return opts.limit !== undefined ? filtered.slice(0, opts.limit) : filtered
}

function formatSearchTable(jobs: SearchJob[]): string {
  if (jobs.length === 0) return "No matching jobs found.\n"
  const headers = ["ID", "Title", "Location", "Updated", "URL"]
  const rows = jobs.map((j) => [
    oneLine(j.id),
    oneLine(j.title).slice(0, 50),
    oneLine(j.location || "-").slice(0, 30),
    oneLine((j.updatedAt ?? j.firstPublished ?? "-").slice(0, 10)),
    oneLine(j.url),
  ])
  const widths = headers.map((h, idx) => Math.max(h.length, ...rows.map((r) => r[idx].length)))
  const pad = (cols: string[]) => cols.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd()
  const sep = widths.map((w) => "-".repeat(w)).join("  ")
  return [pad(headers), sep, ...rows.map(pad)].join("\n") + "\n"
}

function formatSearchPlain(jobs: SearchJob[]): string {
  if (jobs.length === 0) return "No matching jobs found.\n"
  return (
    jobs
      .map((j) => {
        const date = oneLine((j.updatedAt ?? j.firstPublished ?? "unknown").slice(0, 10))
        return `${oneLine(j.title)} | ${oneLine(j.company)} | ${oneLine(j.location || "Unspecified")} | ${date}\n  ${oneLine(j.url)}`
      })
      .join("\n") + "\n"
  )
}

export async function runSearch(
  opts: SearchOpts,
  writeOut: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  if (!["json", "table", "plain"].includes(opts.format)) {
    writeError(`Unsupported format "${opts.format}". Use json, table, or plain.`, "BAD_FORMAT")
    return 1
  }
  try {
    const url = buildJobsListUrl(opts.company, true)
    const raw = await fetchApiJson<{ jobs?: unknown }>(url, { fetchFn: opts.fetchFn })
    if (!raw || !Array.isArray(raw.jobs)) {
      throw new Error("Unexpected Greenhouse API response: missing jobs array")
    }
    const rawJobs = raw.jobs as RawGreenhouseJob[]
    const normalized = rawJobs.filter(isUsableJob).map((j) => normalizeJob(j, opts.company))
    const matched = filterJobs(normalized, opts)

    if (opts.format === "table") {
      writeOut(formatSearchTable(matched))
    } else if (opts.format === "plain") {
      writeOut(formatSearchPlain(matched))
    } else {
      writeOut(
        JSON.stringify(
          cleanDeep({
            board: opts.company,
            totalOnBoard: normalized.length,
            matched: matched.length,
            jobs: matched,
          }),
          null,
          2,
        ) + "\n",
      )
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "SEARCH_FAILED")
    return 1
  }
}

export interface DetailOpts {
  ref: string
  company?: string
  format: "json" | "plain"
  fetchFn?: FetchLike
}

export interface JobDetail {
  id: string
  board: string
  title: string
  company: string
  location: string
  departments: string[]
  offices: string[]
  url: string
  firstPublished: string | null
  updatedAt: string | null
  applicationDeadline: string | null
  requisitionId: string | null
  language: string | null
  description: string
}

function formatDetailPlain(job: JobDetail): string {
  const lines = [
    `Title: ${oneLine(job.title)}`,
    `Company: ${oneLine(job.company)}`,
    `Location: ${oneLine(job.location || "Unspecified")}`,
  ]
  if (job.departments.length > 0) lines.push(`Departments: ${job.departments.map(oneLine).join(", ")}`)
  if (job.offices.length > 0) lines.push(`Offices: ${job.offices.map(oneLine).join(", ")}`)
  if (job.firstPublished) lines.push(`First Published: ${oneLine(job.firstPublished)}`)
  if (job.updatedAt) lines.push(`Updated: ${oneLine(job.updatedAt)}`)
  if (job.applicationDeadline) lines.push(`Deadline: ${oneLine(job.applicationDeadline)}`)
  if (job.requisitionId) lines.push(`Requisition ID: ${oneLine(job.requisitionId)}`)
  lines.push(`URL: ${oneLine(job.url)}`)
  lines.push("")
  lines.push(job.description)
  return lines.join("\n") + "\n"
}

export async function runDetail(
  opts: DetailOpts,
  writeOut: (s: string) => void = (s) => process.stdout.write(s),
): Promise<number> {
  if (!["json", "plain"].includes(opts.format)) {
    writeError(`Unsupported format "${opts.format}". Use json or plain.`, "BAD_FORMAT")
    return 1
  }
  try {
    const { boardToken, jobId } = parseJobRef(opts.ref, opts.company)
    const apiUrl = buildJobDetailUrl(boardToken, jobId)
    const raw = await fetchApiJson<RawGreenhouseJob>(apiUrl, { fetchFn: opts.fetchFn })

    const title = typeof raw.title === "string" ? oneLine(raw.title) : ""
    if (!title) {
      throw new Error("Greenhouse job detail is missing a required title")
    }

    const detail: JobDetail = {
      id: String(raw.id ?? jobId),
      board: boardToken,
      title,
      company: typeof raw.company_name === "string" && raw.company_name.trim() ? oneLine(raw.company_name) : boardToken,
      location: typeof raw.location?.name === "string" ? oneLine(raw.location.name) : "",
      departments: Array.isArray(raw.departments)
        ? raw.departments.map((d) => (typeof d?.name === "string" ? oneLine(d.name) : "")).filter(Boolean)
        : [],
      offices: Array.isArray(raw.offices)
        ? raw.offices
            .map((o) => {
              const name = typeof o?.name === "string" ? oneLine(o.name) : ""
              const loc = typeof o?.location === "string" ? oneLine(o.location) : ""
              return name && loc && !name.includes(loc) ? `${name} (${loc})` : name || loc
            })
            .filter(Boolean)
        : [],
      url: typeof raw.absolute_url === "string" ? oneLine(raw.absolute_url) : `https://job-boards.greenhouse.io/${boardToken}/jobs/${jobId}`,
      firstPublished: typeof raw.first_published === "string" ? oneLine(raw.first_published) : null,
      updatedAt: typeof raw.updated_at === "string" ? oneLine(raw.updated_at) : null,
      applicationDeadline: typeof raw.application_deadline === "string" ? oneLine(raw.application_deadline) : null,
      requisitionId: typeof raw.requisition_id === "string" && raw.requisition_id.trim() ? oneLine(raw.requisition_id) : null,
      language: typeof raw.language === "string" ? oneLine(raw.language) : null,
      description: typeof raw.content === "string" ? htmlToPlainText(raw.content) : "",
    }

    if (opts.format === "plain") {
      writeOut(formatDetailPlain(detail))
    } else {
      writeOut(JSON.stringify(cleanDeep(detail, true), null, 2) + "\n")
    }
    return 0
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "DETAIL_FAILED")
    return 1
  }
}

export async function runCli(argv: string[], fetchFn?: FetchLike): Promise<number> {
  let args: ParsedArgs
  try {
    args = parseArgs(argv)
  } catch (e) {
    if (e instanceof ArgError) {
      writeError(e.message, e.code)
      return 1
    }
    throw e
  }

  if (args.help) {
    process.stdout.write(HELP)
    return 0
  }
  if (!args.command) {
    writeError("No command given. Use search or detail, or --help.", "NO_COMMAND")
    return 1
  }

  if (args.command === "search") {
    if (args.positional.length > 0) {
      writeError(`Unexpected positional argument(s) for search: ${args.positional.join(", ")}`, "EXTRA_ARGS")
      return 1
    }
    const company = args.flags.company as string | undefined
    if (!company) {
      writeError("search requires --company <board-token>", "NO_COMPANY")
      return 1
    }
    return runSearch({
      company,
      query: args.flags.query as string | undefined,
      location: args.flags.location as string | undefined,
      department: args.flags.department as string | undefined,
      jobageDays: args.flags.jobage as number | undefined,
      limit: args.flags.limit as number | undefined,
      format: args.format as SearchOpts["format"],
      fetchFn,
    })
  }

  if (args.command === "detail") {
    if (args.positional.length === 0) {
      writeError("detail requires a Greenhouse job URL, <board>/<id>, or numeric ID with --company", "NO_ID")
      return 1
    }
    if (args.positional.length > 1) {
      writeError(`detail expects exactly one job reference, got ${args.positional.length}`, "EXTRA_ARGS")
      return 1
    }
    return runDetail({
      ref: args.positional[0],
      company: args.flags.company as string | undefined,
      format: args.format as DetailOpts["format"],
      fetchFn,
    })
  }

  writeError(`Unknown command "${args.command}"`, "BAD_CMD")
  return 1
}

if (import.meta.main) {
  runCli(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((e) => {
      writeError(e instanceof Error ? e.message : String(e), "INTERNAL_ERROR")
      process.exit(1)
    })
}
