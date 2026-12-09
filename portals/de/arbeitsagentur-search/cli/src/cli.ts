#!/usr/bin/env bun
// Self-contained CLI for the Bundesagentur für Arbeit (BA) Jobsuche, Germany's
// public employment service job board. No external CLI framework, zero
// runtime dependencies.
//
// The BA's terms of use (2a Abs. 3, as of 2026-11-10) forbid robots and the
// unauthorised use of programming interfaces to read the portal's content for
// data collection. This portal therefore ships disabled (`enabled: false` in
// SKILL.md); whoever enables it does so for low-volume personal job searching,
// on their own responsibility.

import { runSearch, type SearchOpts } from "./commands/search.js"
import { runDetail, type DetailOpts } from "./commands/detail.js"
import { OFFER_TYPE, WORKTIME, writeError } from "./helpers.js"

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

const ALIASES: Record<string, string> = { q: "query", l: "location", n: "limit", r: "radius" }
/** Flags that never take a value, so they cannot swallow the next argument. */
const BOOLEAN_FLAGS = new Set(["no-temp-agency", "help", "h"])

const KNOWN_FLAGS: Record<string, Set<string>> = {
  search: new Set([
    "query", "location", "radius", "jobage", "worktime", "type", "no-temp-agency",
    "page", "limit", "format", "help", "h",
  ]),
  detail: new Set(["format", "help", "h"]),
}

interface Flags {
  _: string[]
  values: Map<string, string | true>
  /** Flags given more than once; a second value would silently replace the first. */
  repeated: Set<string>
}

function parseFlags(argv: string[]): Flags {
  const flags: Flags = { _: [], values: new Map(), repeated: new Set() }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith("-") && a !== "-") {
      const bare = a.replace(/^-+/, "")
      const key = own(ALIASES, bare) ? ALIASES[bare] : bare
      if (flags.values.has(key)) flags.repeated.add(key)
      const next = argv[i + 1]
      // A negative number ("--jobage -1") is a value to reject with a clear message, not a flag.
      const nextIsValue = next !== undefined && (!next.startsWith("-") || /^-\d/.test(next))
      if (BOOLEAN_FLAGS.has(key) || !nextIsValue) {
        flags.values.set(key, true)
      } else {
        flags.values.set(key, next)
        i++
      }
    } else {
      flags._.push(a)
    }
  }
  return flags
}

const HELP = `arbeitsagentur-search — search the Bundesagentur für Arbeit Jobsuche (Germany)

USAGE
  bun run src/cli.ts search [flags]          (needs --query and/or --location)
  bun run src/cli.ts detail <id|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <text>       Keywords (job title, skill). "double quotes" = exact phrase.
  --location, -l <text>    German city or postcode, e.g. "Hamburg", "80331".
  --radius, -r <km>        Radius around --location, 0-200. API default: 25.
  --jobage <days>          Posted within N days (whole number >= 0). Postings
                           without a date are left out. 0/1/7/14/28 are filtered
                           by the API; other values are trimmed by the CLI, which
                           then reads up to 4 API pages (100 postings) per page.
  --worktime <kind>        full | part | shift | minijob
  --type <kind>            job | apprenticeship | internship | self-employed
  --no-temp-agency         Exclude temporary staffing agencies (Zeitarbeit).
  --page <n>               1-indexed page (25 results per page). Default 1.
  --limit, -n <n>          Cap results emitted (client-side).
  --format <fmt>           json (default) | table | plain

EXAMPLES
  bun run src/cli.ts search -q "Data Engineer" -l Hamburg --jobage 7 --format table
  bun run src/cli.ts search -q Pflegefachkraft -l 80331 -r 30 --worktime part --format table
  bun run src/cli.ts search -q Elektroniker --type apprenticeship -l Leipzig --format table
  bun run src/cli.ts search -q "Projektmanager" -l Köln --no-temp-agency --format plain
  bun run src/cli.ts detail 10001-1003552327-S --format plain

Disabled by default: the BA's terms restrict automated access. Personal use, low volume.
`

function bad(error: string, code = "BAD_ARG"): number {
  writeError(error, code)
  return 1
}

/** Whole number >= min, via Number() so "0.5" or "7d" is rejected instead of truncated. */
function intFlag(name: string, raw: string | true, min: number, max?: number): number | string {
  const val = typeof raw === "string" ? Number(raw.trim()) : NaN
  if (typeof raw !== "string" || raw.trim() === "" || !Number.isInteger(val) || val < min || (max !== undefined && val > max)) {
    const range = max !== undefined ? `between ${min} and ${max}` : `of at least ${min}`
    return `--${name} must be a whole number ${range}, got ${typeof raw === "string" ? `"${raw}"` : "no value"}`
  }
  return val
}

function textFlag(flags: Flags, name: string): string | undefined | null {
  if (!flags.values.has(name)) return undefined
  const v = flags.values.get(name)
  return typeof v === "string" && v.trim() ? v.trim() : null
}

async function main(): Promise<number> {
  const flags = parseFlags(process.argv.slice(2))
  const cmd = flags._[0]

  // Help that was asked for is a success; a bare call with nothing to do is not.
  if (flags.values.has("help") || flags.values.has("h")) {
    process.stdout.write(HELP)
    return 0
  }
  if (!cmd) {
    process.stdout.write(HELP)
    return 1
  }

  if (!own(KNOWN_FLAGS, cmd)) return bad(`Unknown command "${cmd}"`, "BAD_CMD")

  // A discarded filter changes what the search returns with no error, so an
  // unknown flag is an error, never ignored.
  for (const key of flags.values.keys()) {
    if (!KNOWN_FLAGS[cmd].has(key)) {
      return bad(
        `unknown flag --${key} for '${cmd}' - flags are never silently ignored, because a discarded filter changes what the search returns; see --help for the supported flags`,
        "UNKNOWN_FLAG",
      )
    }
  }

  const [repeated] = flags.repeated
  if (repeated) {
    return bad(`--${repeated} was given more than once - pass each flag once, so no filter is silently replaced`, "DUPLICATE_FLAG")
  }

  const fmtRaw = flags.values.get("format")
  const fmt = fmtRaw === undefined ? "json" : typeof fmtRaw === "string" ? fmtRaw : ""

  if (cmd === "search") {
    if (flags._.length > 1) {
      return bad(`unexpected argument "${flags._[1]}" - pass keywords with --query`)
    }
    if (!["json", "table", "plain"].includes(fmt)) {
      return bad(`--format must be one of json|table|plain, got ${fmt ? `"${fmt}"` : "no value"}`)
    }
    const query = textFlag(flags, "query")
    const location = textFlag(flags, "location")
    if (query === null) return bad("--query requires a non-empty value")
    if (location === null) return bad("--location requires a non-empty value")
    if (query === undefined && location === undefined) {
      return bad("search needs --query and/or --location; without either the BA returns its whole database", "NO_QUERY")
    }

    const opts: SearchOpts = {
      query,
      location,
      noTempAgency: flags.values.has("no-temp-agency"),
      page: 1,
      format: fmt as SearchOpts["format"],
    }

    const ints: Array<[string, number, number | undefined, (v: number) => void]> = [
      ["radius", 0, 200, (v) => (opts.radius = v)],
      ["jobage", 0, undefined, (v) => (opts.jobage = v)],
      ["page", 1, undefined, (v) => (opts.page = v)],
      ["limit", 1, undefined, (v) => (opts.limit = v)],
    ]
    for (const [name, min, max, set] of ints) {
      const raw = flags.values.get(name)
      if (raw === undefined) continue
      const v = intFlag(name, raw, min, max)
      if (typeof v === "string") return bad(v)
      set(v)
    }
    if (opts.radius !== undefined && opts.location === undefined) {
      return bad("--radius needs --location")
    }

    const choices: Array<[string, Record<string, string>, (v: string) => void]> = [
      ["worktime", WORKTIME, (v) => (opts.worktime = v)],
      ["type", OFFER_TYPE, (v) => (opts.type = v)],
    ]
    for (const [name, table, set] of choices) {
      const raw = flags.values.get(name)
      if (raw === undefined) continue
      if (typeof raw !== "string" || !own(table, raw)) {
        return bad(`--${name} must be one of ${Object.keys(table).join("|")}, got ${typeof raw === "string" ? `"${raw}"` : "no value"}`)
      }
      set(raw)
    }
    return runSearch(opts)
  }

  // detail
  const id = flags._[1]
  if (!id) return bad("detail requires an <id|url>", "NO_ID")
  if (flags._.length > 2) return bad(`unexpected argument "${flags._[2]}"`)
  if (!["json", "plain"].includes(fmt)) {
    return bad(`--format must be one of json|plain, got ${fmt ? `"${fmt}"` : "no value"}`)
  }
  const opts: DetailOpts = { id, format: fmt as DetailOpts["format"] }
  return runDetail(opts)
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    writeError(e instanceof Error ? e.message : String(e), "INTERNAL_ERROR")
    process.exit(1)
  })
