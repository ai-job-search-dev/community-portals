#!/usr/bin/env bun
// Self-contained CLI for searching jobs on BDJobsToday.com (Bangladesh), with
// zero runtime dependencies beyond `bun`.
//
// Personal use only. This reads a public job board; keep request volume low and
// do not use it for bulk data collection.

import { runSearch, type SearchOpts } from "./commands/search.js"
import { runDetail, type DetailOpts } from "./commands/detail.js"
import { writeError } from "./helpers.js"

interface Flags {
  _: string[]
  [k: string]: string | boolean | string[]
}

function parseFlags(argv: string[]): Flags {
  const flags: Flags = { _: [] }
  const alias: Record<string, string> = { q: "query", n: "limit" }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith("--") || a.startsWith("-")) {
      const key = alias[a.replace(/^-+/, "")] ?? a.replace(/^-+/, "")
      const next = argv[i + 1]
      // A bare negative number is a value ("--limit -3"), not a flag.
      if (next === undefined || (next.startsWith("-") && !/^-\d+$/.test(next))) {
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

const HELP = `bdjobstoday-cli - search jobs on BDJobsToday.com (Bangladesh)

USAGE
  bun run src/cli.ts search --query "<text>" [flags]
  bun run src/cli.ts detail <id|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <text>    Keyword search (position, company, education). Required.
  --page <n>            1-indexed page of results. Default 1.
  --limit, -n <n>       Cap results emitted (client-side).
  --format <fmt>        json (default) | table | plain.

DETAIL FLAGS
  --format <fmt>        json (default) | plain.

EXAMPLES
  bun run src/cli.ts search -q "programmer" --format table
  bun run src/cli.ts search -q "computer" --limit 5 --format plain
  bun run src/cli.ts detail 294233 --format plain

Query syntax: the board matches on words, not phrases - double quotes are not
honoured and there is no OR. Combine terms with spaces.

Personal use only - keep volume low.
`

const KNOWN_FLAGS: Record<string, Set<string>> = {
  search: new Set(["query", "page", "limit", "format", "help", "h"]),
  detail: new Set(["format", "help", "h"]),
}

function flagValue(flags: Flags, key: string): string | undefined {
  const v = flags[key]
  return typeof v === "string" ? v : undefined
}

function positiveInt(raw: string, name: string): number | null {
  if (!/^\d+$/.test(raw) || Number(raw) < 1) {
    writeError(`${name} must be a positive integer, got: ${raw}`, "INVALID_VALUE")
    return null
  }
  return Number(raw)
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  const flags = parseFlags(argv)
  const cmd = (flags._ as string[])[0]

  if (!cmd || cmd === "help" || flags.help === true || flags.h === true) {
    process.stdout.write(HELP)
    return cmd || flags.help === true || flags.h === true ? 0 : 1
  }

  const known = Object.prototype.hasOwnProperty.call(KNOWN_FLAGS, cmd) ? KNOWN_FLAGS[cmd] : undefined
  if (!known) {
    writeError(`Unknown command: ${cmd}. Expected "search" or "detail".`, "UNKNOWN_COMMAND")
    return 1
  }

  for (const key of Object.keys(flags)) {
    if (key === "_") continue
    if (!known.has(key)) {
      writeError(`Unknown flag for ${cmd}: --${key}`, "UNKNOWN_FLAG")
      return 1
    }
    if (flags[key] === true) {
      writeError(`Flag --${key} requires a value`, "MISSING_VALUE")
      return 1
    }
  }

  const positionals = flags._ as string[]
  if (cmd === "search" && positionals.length > 1) {
    writeError(
      `Unexpected argument "${positionals[1]}". Quote a multi-word query: --query "java developer".`,
      "INVALID_VALUE",
    )
    return 1
  }
  if (cmd === "detail" && positionals.length > 2) {
    writeError(`Unexpected argument "${positionals[2]}". detail takes one job id.`, "INVALID_VALUE")
    return 1
  }

  if (cmd === "search") {
    const query = flagValue(flags, "query")
    if (!query) {
      writeError("--query is required", "MISSING_REQUIRED")
      return 1
    }

    let page = 1
    const rawPage = flagValue(flags, "page")
    if (rawPage !== undefined) {
      const n = positiveInt(rawPage, "--page")
      if (n === null) return 1
      page = n
    }

    let limit: number | undefined
    const rawLimit = flagValue(flags, "limit")
    if (rawLimit !== undefined) {
      if (!/^\d+$/.test(rawLimit)) {
        writeError(`--limit must be a non-negative integer, got: ${rawLimit}`, "INVALID_VALUE")
        return 1
      }
      limit = Number(rawLimit)
    }

    const format = (flagValue(flags, "format") ?? "json") as SearchOpts["format"]
    if (!["json", "table", "plain"].includes(format)) {
      writeError(`--format must be json, table or plain, got: ${format}`, "INVALID_FORMAT")
      return 1
    }

    return runSearch({ query, page, limit, format })
  }

  const input = (flags._ as string[])[1]
  if (!input) {
    writeError("detail requires a job id or job_details.php URL", "MISSING_REQUIRED")
    return 1
  }
  const format = (flagValue(flags, "format") ?? "json") as DetailOpts["format"]
  if (!["json", "plain"].includes(format)) {
    writeError(`--format must be json or plain, got: ${format}`, "INVALID_FORMAT")
    return 1
  }
  return runDetail({ input, format })
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((e) => {
    writeError(e instanceof Error ? e.message : String(e), "UNEXPECTED")
    process.exitCode = 1
  })
