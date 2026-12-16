#!/usr/bin/env bun
// Search Reed.co.uk, the largest UK general job board, via its public search
// pages. Zero runtime dependencies.

import { runSearch, type SearchOpts } from "./commands/search.js"
import { runDetail } from "./commands/detail.js"
import { writeError } from "./helpers.js"

interface Flags { _: string[]; [k: string]: string | boolean | string[] }

const ALIAS: Record<string, string> = { q: "query", n: "limit", l: "location", h: "help" }

// Switches never take a value, so `--remote python` keeps "python" as an
// argument rather than swallowing it as the switch's value.
const SWITCHES = new Set(["permanent", "remote", "help"])

function parseFlags(argv: string[]): Flags {
  const flags: Flags = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a.startsWith("-") && a !== "-") {
      const body = a.replace(/^-+/, "")
      const eq = body.indexOf("=")
      const raw = eq >= 0 ? body.slice(0, eq) : body
      const key = Object.hasOwn(ALIAS, raw) ? ALIAS[raw]! : raw
      if (eq >= 0) { flags[key] = body.slice(eq + 1); continue }
      if (SWITCHES.has(key)) { flags[key] = true; continue }
      const next = argv[i + 1]
      if (next === undefined || next.startsWith("-")) flags[key] = true
      else { flags[key] = next; i++ }
    } else (flags._ as string[]).push(a)
  }
  return flags
}

const HELP = `reed-cli — search Reed.co.uk (UK general job board)

USAGE
  bun run src/cli.ts search [-q "<keywords>"] [flags]
  bun run src/cli.ts detail <job id|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <text>      Keywords. Reed searches title and description.
  --location, -l <text>   UK town/city, e.g. "London", "Manchester".
  --proximity <miles>     Search radius around --location. Reed default is 10.
  --jobage <days>         Card date within N days (the card date can be a
                          later refresh, not the first posting; detail gives
                          the original datePosted). Reed buckets this server-side
                          (Today / 3 days / week / 2 weeks / month); the CLI
                          then re-filters to the exact number of days. Over 30
                          days no server filter is sent.
  --permanent             Permanent roles only.
  --remote                Remote-working roles only.
  --page <n>              1-indexed page (Reed pages server-side, ~25/page).
  --limit, -n <n>         Cap results emitted from the fetched page.
  --format <fmt>          json (default) | table | plain.

EXAMPLES
  bun run src/cli.ts search -q "data scientist" -l London --format table
  bun run src/cli.ts search -q python --remote --jobage 7 --format table
  bun run src/cli.ts search -q "research engineer" -l London --proximity 20 --format table
  bun run src/cli.ts search -q "machine learning" --permanent --page 2 --format table
  bun run src/cli.ts detail 57246865 --format plain

Search cards carry no description; \`detail\` fetches it from the posting's JSON-LD.
`

// Unknown flags are rejected rather than silently dropped: a discarded filter
// changes what a search returns with no error at all.
const KNOWN: Record<string, Set<string>> = {
  search: new Set(["query", "location", "proximity", "jobage", "permanent", "remote", "format", "page", "limit", "help"]),
  detail: new Set(["format", "help"]),
}

const FORMATS: Record<string, string[]> = { search: ["json", "table", "plain"], detail: ["json", "plain"] }

// Allowed range per numeric flag.
const RANGE: Record<string, [number, number]> = { page: [1, 1000], limit: [1, 1000], jobage: [1, 3650], proximity: [0, 1000] }

function intFlag(v: unknown, name: string): number | undefined | null {
  if (v === undefined) return undefined
  const [lo, hi] = RANGE[name]!
  const s = typeof v === "string" ? v : ""
  const n = Number(s)
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(n) || n < lo || n > hi) {
    writeError(`--${name} must be a whole number from ${lo} to ${hi}, got "${String(v).slice(0, 20)}"`, "INVALID_ARGUMENT")
    return null
  }
  return n
}

function stringFlag(v: unknown, name: string): string | undefined | null {
  if (v === undefined) return undefined
  if (typeof v !== "string" || v === "") {
    writeError(`--${name} needs a value`, "INVALID_ARGUMENT")
    return null
  }
  return v
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2)
  const flags = parseFlags(argv)
  const cmd = (flags._ as string[])[0]

  if (flags.help !== undefined && flags.help !== true) {
    writeError("--help is a switch and takes no value", "INVALID_ARGUMENT")
    return 1
  }
  if (flags.help === true) {
    process.stdout.write(HELP)
    return 0
  }
  if (!cmd) {
    // A bare invocation is a usage error: show the help, exit 1.
    process.stdout.write(HELP)
    return 1
  }
  const known = KNOWN[cmd]
  if (!known) {
    writeError(`Unknown command "${cmd}". Expected "search" or "detail".`, "UNKNOWN_COMMAND")
    return 1
  }
  const unknown = Object.keys(flags).filter((k) => k !== "_" && !known.has(k))
  if (unknown.length > 0) {
    writeError(`Unknown flag(s) for "${cmd}": ${unknown.map((u) => "--" + u).join(", ")}`, "UNKNOWN_FLAG")
    return 1
  }

  const format = flags.format === undefined ? "json" : flags.format
  if (typeof format !== "string" || !FORMATS[cmd]!.includes(format)) {
    writeError(`--format must be one of ${FORMATS[cmd]!.join(", ")}, got "${String(format).slice(0, 20)}"`, "INVALID_ARGUMENT")
    return 1
  }
  const positional = flags._ as string[]

  if (cmd === "detail") {
    const id = positional[1]
    if (!id) {
      writeError("detail requires an id or URL argument", "INVALID_ARGUMENT")
      return 1
    }
    if (positional.length > 2) {
      writeError(`Unexpected argument "${positional[2]!.slice(0, 50)}"`, "INVALID_ARGUMENT")
      return 1
    }
    return runDetail({ id, format })
  }

  if (positional.length > 1) {
    writeError(`Unexpected argument "${positional[1]!.slice(0, 50)}" (put keywords after -q)`, "INVALID_ARGUMENT")
    return 1
  }
  for (const s of ["permanent", "remote"]) {
    if (flags[s] !== undefined && flags[s] !== true) {
      writeError(`--${s} is a switch and takes no value`, "INVALID_ARGUMENT")
      return 1
    }
  }
  const page = intFlag(flags.page, "page"); if (page === null) return 1
  const limit = intFlag(flags.limit, "limit"); if (limit === null) return 1
  const jobage = intFlag(flags.jobage, "jobage"); if (jobage === null) return 1
  const proximity = intFlag(flags.proximity, "proximity"); if (proximity === null) return 1
  const query = stringFlag(flags.query, "query"); if (query === null) return 1
  const location = stringFlag(flags.location, "location"); if (location === null) return 1

  const opts = {
    query,
    location,
    proximity,
    permanent: flags.permanent === true,
    remote: flags.remote === true,
    jobage,
    page: page ?? 1,
    limit,
    format,
  } as SearchOpts
  return runSearch(opts)
}

// Set process.exitCode rather than calling process.exit(): writes to a PIPE are
// asynchronous (writes to a file are not), so process.exit() kills the process
// before a large JSON payload has drained and the reader gets truncated output.
// This is not theoretical — `search --limit 50 | …` lost ~80% of its bytes and
// produced "Unterminated string" in the consumer, while the same command
// redirected to a file was valid. /scrape consumes these CLIs through pipes.
// Assigning exitCode lets the runtime flush stdout and exit naturally.
main()
  .then((code) => { process.exitCode = code })
  .catch((e) => {
    writeError(e instanceof Error ? e.message : String(e), "UNEXPECTED_ERROR")
    process.exitCode = 1
  })
