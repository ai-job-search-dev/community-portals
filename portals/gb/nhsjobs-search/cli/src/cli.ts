#!/usr/bin/env bun
// Self-contained CLI for searching NHS Jobs (jobs.nhs.uk), the NHS's national job
// board for England and Wales, through NHSBSA's public XML feed, and for reading a
// single advert's public page. No API key, zero runtime dependencies.
//
// Personal use: the NHS Jobs terms allow downloading extracts "for personal
// non-commercial use". Keep volume low; see SKILL.md.

import { runSearch, type SearchOpts } from "./commands/search.js"
import { runDetail, type DetailOpts } from "./commands/detail.js"
import { BANDS, CONTRACTS, PAGE_SIZE, PATTERNS, SORTS, STAFF_GROUPS, publishedFrom, writeError } from "./helpers.js"

type FlagValue = string | true

interface Parsed {
  _: string[]
  flags: Record<string, FlagValue>
  error?: { error: string; code: string }
}

const ALIAS: Record<string, string> = { q: "query", l: "location", n: "limit", h: "help" }

/**
 * Parse argv strictly. A flag is `--name value` or `-x value`; a next token that
 * starts with "-" means the flag has no value. A flag given twice is an error,
 * never "last one wins": two --band flags would otherwise silently search one band.
 */
export function parseArgs(argv: string[]): Parsed {
  const out: Parsed = { _: [], flags: {} }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith("-") && a.length > 1) {
      const bare = a.replace(/^-+/, "")
      const key = ALIAS[bare] ?? bare
      if (key in out.flags) {
        out.error = { error: `--${key} was given more than once; pass each flag at most once`, code: "BAD_ARG" }
        return out
      }
      const next = argv[i + 1]
      if (next === undefined || (next.startsWith("-") && next.length > 1 && !/^-\d/.test(next))) {
        out.flags[key] = true
      } else {
        out.flags[key] = next
        i++
      }
    } else {
      out._.push(a)
    }
  }
  return out
}

const HELP = `nhsjobs-cli - search NHS Jobs (jobs.nhs.uk), England and Wales

USAGE
  bun run src/cli.ts search [flags]
  bun run src/cli.ts detail <reference|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <text>        Keywords. Words are OR-matched; quotes are ignored.
  --location, -l <place>    Town, city or postcode, e.g. "Plymouth" or "PL1 2AB".
  --distance <miles>        Radius around --location (whole number, 1-200). Needs --location.
  --jobage <days>           Published within the last N days.
  --band <band>             Agenda for Change band: 2 3 4 5 6 7 8a 8b 8c 8d 9, or
                            consultant | doctor-other | foundation-doctor | specialist |
                            specialty-doctor | specialty-registrar | very-senior-manager.
  --staff-group <group>     admin | allied-health | clinical-services | estates |
                            healthcare-scientists | medical | nursing |
                            scientific-technical | students.
  --contract <type>         permanent | fixed-term | bank | locum | secondment |
                            apprenticeship | honorary | nhs-reservist | training | voluntary.
  --pattern <pattern>       full-time | part-time | flexible-working | job-share |
                            remote-working | compressed-hours | annualised-hours | term-time-hours.
  --sort <order>            newest (default) | closing | salary-high | salary-low |
                            distance (needs --location).
  --page <n>                1-indexed page (20 results per page). Default 1.
  --limit, -n <n>           Cap results emitted from the page (client-side, 1-20).
  --format <fmt>            json (default) | table | plain.

EXAMPLES
  bun run src/cli.ts search -q "data analyst" -l Plymouth --distance 20 --format table
  bun run src/cli.ts search -q "project manager" --band 7 --jobage 7 --format table
  bun run src/cli.ts search -q administrator --staff-group admin --pattern part-time -l Leeds
  bun run src/cli.ts detail C9201-26-00134 --format plain

Personal, non-commercial use (NHS Jobs terms). Keep volume low.
`

const KNOWN: Record<string, Set<string>> = {
  search: new Set([
    "query", "location", "distance", "jobage", "band", "staff-group", "contract", "pattern",
    "sort", "page", "limit", "format", "help",
  ]),
  detail: new Set(["format", "help"]),
}

function fail(error: string, code: string): number {
  writeError(error, code)
  return 1
}

/** Whole number >= min (and <= max); Number(), not parseInt(), so "1.5" and "7days" fail. */
function intFlag(name: string, raw: FlagValue, min = 1, max = Number.MAX_SAFE_INTEGER): number | string {
  const val = typeof raw === "string" ? Number(raw.trim()) : NaN
  if (!Number.isInteger(val) || val < min || val > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? `at least ${min}` : `between ${min} and ${max}`
    return `--${name} must be a whole number ${range}, got ${typeof raw === "string" ? `"${raw}"` : "no value"}`
  }
  return val
}

function enumFlag(name: string, raw: FlagValue, allowed: string[]): string | { err: string } {
  const v = typeof raw === "string" ? raw.trim().toLowerCase() : ""
  if (!v || !allowed.includes(v)) {
    return { err: `--${name} must be one of ${allowed.join("|")}, got ${typeof raw === "string" ? `"${raw}"` : "no value"}` }
  }
  return v
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv)
  const cmd = parsed._[0]
  if (!cmd || parsed.flags.help) {
    process.stdout.write(HELP)
    return parsed.flags.help ? 0 : 1
  }
  const known = Object.hasOwn(KNOWN, cmd) ? KNOWN[cmd] : undefined
  if (!known) return fail(`Unknown command "${cmd}"`, "BAD_CMD")
  if (parsed.error) return fail(parsed.error.error, parsed.error.code)
  for (const key of Object.keys(parsed.flags)) {
    if (!known.has(key)) {
      return fail(
        `unknown flag --${key} for '${cmd}' - flags are never silently ignored, because a discarded filter changes what the search returns; see --help`,
        "UNKNOWN_FLAG",
      )
    }
  }
  const f = parsed.flags

  if (cmd === "detail") {
    if (parsed._.length > 2) return fail("detail takes exactly one <reference|url>", "BAD_ARG")
    const id = parsed._[1]
    if (!id) return fail("detail requires a <reference|url>", "MISSING_REQUIRED")
    const fmt = f.format === undefined ? "json" : enumFlag("format", f.format, ["json", "plain"])
    if (typeof fmt !== "string") return fail(fmt.err, "BAD_ARG")
    const opts: DetailOpts = { id, format: fmt as DetailOpts["format"] }
    return runDetail(opts)
  }

  // search
  if (parsed._.length > 1) {
    return fail(`unexpected argument "${parsed._[1]}" - put keywords in --query`, "BAD_ARG")
  }
  for (const name of ["query", "location"]) {
    const v = f[name]
    if (v !== undefined && (typeof v !== "string" || !v.trim())) {
      return fail(`--${name} requires a non-empty value`, "BAD_ARG")
    }
  }
  const fmt = f.format === undefined ? "json" : enumFlag("format", f.format, ["json", "table", "plain"])
  if (typeof fmt !== "string") return fail(fmt.err, "BAD_ARG")

  const opts: SearchOpts = {
    query: typeof f.query === "string" ? f.query.trim() : undefined,
    location: typeof f.location === "string" ? f.location.trim() : undefined,
    sort: SORTS.newest,
    page: 1,
    format: fmt as SearchOpts["format"],
  }

  if (f.distance !== undefined) {
    if (!opts.location) return fail("--distance needs --location", "BAD_ARG")
    const v = intFlag("distance", f.distance, 1, 200)
    if (typeof v === "string") return fail(v, "BAD_ARG")
    opts.distance = v
  }
  if (f.jobage !== undefined) {
    const v = intFlag("jobage", f.jobage, 1, 3650)
    if (typeof v === "string") return fail(v, "BAD_ARG")
    opts.publishedFrom = publishedFrom(v)
  }
  for (const [name, key] of [["page", "page"], ["limit", "limit"]] as const) {
    if (f[name] === undefined) continue
    const v = intFlag(name, f[name], 1, name === "limit" ? PAGE_SIZE : Number.MAX_SAFE_INTEGER)
    if (typeof v === "string") return fail(v, "BAD_ARG")
    opts[key] = v
  }

  const mapped: Array<[string, Record<string, string>, keyof SearchOpts]> = [
    ["band", BANDS, "payBand"],
    ["staff-group", STAFF_GROUPS, "staffGroup"],
    ["contract", CONTRACTS, "contractType"],
  ]
  for (const [name, table, key] of mapped) {
    if (f[name] === undefined) continue
    const v = enumFlag(name, f[name], Object.keys(table))
    if (typeof v !== "string") return fail(v.err, "BAD_ARG")
    ;(opts as unknown as Record<string, unknown>)[key] = table[v]
  }
  if (f.pattern !== undefined) {
    const v = enumFlag("pattern", f.pattern, [...PATTERNS])
    if (typeof v !== "string") return fail(v.err, "BAD_ARG")
    opts.workingPattern = v
  }
  if (f.sort !== undefined) {
    const v = enumFlag("sort", f.sort, Object.keys(SORTS))
    if (typeof v !== "string") return fail(v.err, "BAD_ARG")
    if (v === "distance" && !opts.location) return fail("--sort distance needs --location", "BAD_ARG")
    opts.sort = SORTS[v]
  }
  return runSearch(opts)
}

if (import.meta.main) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((e) => {
      writeError(e instanceof Error ? e.message : String(e), "INTERNAL_ERROR")
      process.exit(1)
    })
}
