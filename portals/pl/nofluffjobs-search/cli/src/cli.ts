#!/usr/bin/env bun
// Self-contained CLI for searching jobs on nofluffjobs.com's public listing
// pages. No external CLI framework and no runtime dependencies, so it runs
// anywhere `bun` is available with nothing installed beyond the repo clone.
//
// Personal use only. This reads No Fluff Jobs' public, robots-permitted /pl and
// /job/ pages. Keep volume low, and do not use it commercially or for bulk data
// collection.

import { runSearch, type SearchOpts } from "./commands/search.js"
import { runDetail, type DetailOpts } from "./commands/detail.js"

interface Flags {
  _: string[]
  [k: string]: string | boolean | string[]
}

// Flags that never take a value. parseFlags must not let them consume the next
// token, or `search --dates php` would swallow "php" as the flag's value and
// silently turn the date lookup off.
const BOOLEAN_FLAGS = new Set(["all", "dates", "help", "h"])

function parseFlags(argv: string[]): Flags {
  const flags: Flags = { _: [] }
  const alias: Record<string, string> = { q: "query", l: "location", n: "limit", c: "category" }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a.startsWith("--") || a.startsWith("-")) {
      const key = alias[a.replace(/^-+/, "")] ?? a.replace(/^-+/, "")
      const next = argv[i + 1]
      // A negative number is a value, not a flag: `--page -1` must reach the
      // range check, not fail as an unknown flag "--1".
      if (BOOLEAN_FLAGS.has(key) || next === undefined || (next.startsWith("-") && !/^-\d+$/.test(next))) {
        flags[key] = true
      } else {
        flags[key] = next
        i++
      }
    } else {
      ;(flags._ as string[]).push(a)
    }
  }
  return flags
}

const HELP = `nofluffjobs-cli — search jobs on nofluffjobs.com (Polish IT job board)

USAGE
  bun run src/cli.ts search [flags]
  bun run src/cli.ts detail <slug|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <text>      Keywords (title, skill, technology). Recommended.
  --location, -l <place>  City, or "Remote". e.g. "Warszawa", "Kraków", "Remote".
  --category, -c <slug>   backend | frontend | fullstack | devops | testing | data | mobile | ...
  --seniority <level>     trainee | junior | mid | senior | expert
  --page <n>              1-indexed. The portal accumulates: page N returns
                          offers 1..20N, de-duplicated, up to 100 (page 5;
                          later pages repeat it). Default 1.
  --all                   Read the deepest view (offers 1..100) in ONE request. Hard
                          cap; conflicts with --page. If the portal holds more
                          matches, meta.truncated is set and PAGE_CAP_REACHED warned.
  --dates                 Fill each result's publication date. Free: read from the
                          page's embedded state; only results it leaves undated cost
                          a detail request each (at most 30).
  --jobage <days>         Posted within N days (calendar days; yesterday's postings
                          count under --jobage 1). Implies --dates.
  --limit, -n <n>         Cap results.

Results are always newest first (sort=newest), and only real matches are returned.
  --format <fmt>          json (default) | table | plain.

EXAMPLES
  bun run src/cli.ts search -q "PHP Symfony" --format table
  bun run src/cli.ts search -q "symfony" -l Remote --seniority senior --format table
  bun run src/cli.ts search -c backend -l Remote --seniority senior --limit 10 --dates
  bun run src/cli.ts search -q "payments" -l "Warszawa" --page 2 --format table
  bun run src/cli.ts search -q "php" -l Remote --jobage 14 --limit 20 --format json
  bun run src/cli.ts detail mid-senior-symfony-developer-legacy-modernization-fluent-english-polcode-remote --format plain

Personal use only — reads nofluffjobs.com's public pages; keep volume low.
`

// Long-form flag names each command accepts (parseFlags resolves the short
// aliases q/l/n/c to these before validation). "help"/"h" pass so `search --help`
// still prints usage.
const KNOWN_FLAGS: Record<string, Set<string>> = {
  search: new Set([
    "query", "location", "category", "seniority", "page", "all", "dates", "jobage", "limit", "format", "help", "h",
  ]),
  detail: new Set(["format", "help", "h"]),
}

const SENIORITY = ["trainee", "junior", "mid", "senior", "expert"]

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  const flags = parseFlags(argv)
  const cmd = (flags._ as string[])[0]

  if (!cmd || flags.help || flags.h) {
    process.stdout.write(HELP)
    return cmd ? 0 : 1
  }

  // Reject unknown flags instead of silently discarding them: a discarded
  // filter changes what the search returns with no error.
  const knownFlags = KNOWN_FLAGS[cmd]
  if (knownFlags) {
    for (const key of Object.keys(flags)) {
      if (key === "_" || knownFlags.has(key)) continue
      process.stderr.write(
        JSON.stringify({
          error: `unknown flag --${key} for '${cmd}' - flags are never silently ignored, because a discarded filter changes what the search returns; see --help for the supported flags`,
          code: "UNKNOWN_FLAG",
        }) + "\n",
      )
      return 1
    }
  }

  // A value-taking flag with no value parses as `true`; the option builders
  // below would then drop it and run an unfiltered search with exit 0.
  const badArg = (error: string): number => {
    process.stderr.write(JSON.stringify({ error, code: "BAD_ARG" }) + "\n")
    return 1
  }
  if (knownFlags) {
    for (const key of Object.keys(flags)) {
      if (key === "_" || BOOLEAN_FLAGS.has(key)) continue
      if (flags[key] === true) return badArg(`--${key} requires a value`)
    }
  }

  // Extra positionals are never silently ignored: `search PHP Symfony` would
  // otherwise search with no keywords at all.
  const positionals = flags._ as string[]
  if (cmd === "search" && positionals.length > 1) {
    return badArg(`unexpected argument "${positionals[1]}" - search takes only flags; pass keywords with -q "<text>"`)
  }
  if (cmd === "detail" && positionals.length > 2) {
    return badArg(`unexpected argument "${positionals[2]}" - detail takes a single <slug|url>`)
  }

  if (cmd === "search") {
    const fmt = (flags.format as string) || "json"
    if (!["json", "table", "plain"].includes(fmt)) {
      return badArg(`--format must be one of json | table | plain, got "${fmt}"`)
    }

    // Whole-string integer check: parseInt would accept "10oops" as 10 and
    // truncate "1.5" to 1.
    const parseIntFlag = (name: string, raw: string | boolean | string[]): number | null => {
      const val = /^-?\d+$/.test(String(raw)) ? Number(raw) : NaN
      if (!Number.isSafeInteger(val)) {
        process.stderr.write(
          JSON.stringify({ error: `--${name} must be a whole number, got "${raw}"`, code: "BAD_ARG" }) + "\n",
        )
        return null
      }
      return val
    }

    for (const name of ["jobage", "page", "limit"]) {
      if (flags[name] === undefined) continue
      const v = parseIntFlag(name, flags[name]!)
      if (v === null) return 1
      if (v <= 0) {
        process.stderr.write(
          JSON.stringify({ error: `--${name} must be a positive number, got "${flags[name]}"`, code: "BAD_ARG" }) + "\n",
        )
        return 1
      }
      flags[name] = String(v)
    }

    const seniority = typeof flags.seniority === "string" ? flags.seniority.toLowerCase() : undefined
    if (seniority && !SENIORITY.includes(seniority)) {
      process.stderr.write(
        JSON.stringify({
          error: `--seniority must be one of ${SENIORITY.join(" | ")}, got "${seniority}"`,
          code: "BAD_ARG",
        }) + "\n",
      )
      return 1
    }

    const jobage = flags.jobage ? parseInt(flags.jobage as string, 10) : undefined
    const limit = flags.limit ? parseInt(flags.limit as string, 10) : undefined
    const wantsDates = flags.dates === true || jobage !== undefined
    // Dates now come from the page's embedded state at no extra cost; only results
    // it leaves undated fall back to a detail request each, capped in search.ts -
    // so --dates/--jobage no longer need a --limit to stay polite.

    if (flags.all !== undefined && flags.all !== true) {
      process.stderr.write(JSON.stringify({ error: "--all takes no value", code: "BAD_ARG" }) + "\n")
      return 1
    }
    if (flags.all === true && flags.page !== undefined) {
      process.stderr.write(
        JSON.stringify({
          error: "--all reads the 100-offer view from the first page; it cannot be combined with --page",
          code: "CONFLICTING_PAGE_FLAGS",
        }) + "\n",
      )
      return 1
    }

    const opts: SearchOpts = {
      query: typeof flags.query === "string" ? flags.query : undefined,
      location: typeof flags.location === "string" ? flags.location : undefined,
      category: typeof flags.category === "string" ? flags.category : undefined,
      seniority,
      page: flags.page ? parseInt(flags.page as string, 10) : 1,
      all: flags.all === true,
      jobage,
      dates: wantsDates,
      limit,
      format: fmt as SearchOpts["format"],
    }
    return runSearch(opts)
  }

  if (cmd === "detail") {
    const id = (flags._ as string[])[1]
    if (!id) {
      process.stderr.write(JSON.stringify({ error: "detail requires a <slug|url>", code: "NO_ID" }) + "\n")
      return 1
    }
    const fmt = (flags.format as string) || "json"
    if (!["json", "plain"].includes(fmt)) {
      return badArg(`--format must be one of json | plain, got "${fmt}"`)
    }
    const opts: DetailOpts = { id, format: fmt as DetailOpts["format"] }
    return runDetail(opts)
  }

  process.stderr.write(JSON.stringify({ error: `Unknown command "${cmd}"`, code: "BAD_CMD" }) + "\n")
  return 1
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(
      JSON.stringify({
        error: e instanceof Error ? e.message : String(e),
        code: "INTERNAL_ERROR",
      }) + "\n",
    )
    process.exit(1)
  })
