#!/usr/bin/env bun
// Search ACT Government vacancies from the official jobs.act.gov.au RSS feed.

import { parseArgs } from "node:util"
import { runDetail } from "./commands/detail.js"
import { runSearch } from "./commands/search.js"
import { writeError } from "./helpers.js"

const HELP = `actgov-cli - search ACT Government jobs (Canberra)

USAGE
  bun run src/cli.ts search [flags]
  bun run src/cli.ts detail <id|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <text>   Every word must appear in the title, classification or agency.
  --ict                Only IT jobs, by classification or title.
  --jobage <days>      Posted within N days.
  --page <n>           1-indexed page, 50 per page. Default 1.
  --limit, -n <n>      Cap the results shown.
  --format <fmt>       json (default) | table | plain.

EXAMPLES
  bun run src/cli.ts search --ict --jobage 14 --format table
  bun run src/cli.ts search -q "administrative officer" --format table
`

function fail(error: string, code: string): number {
  writeError(error, code)
  return 1
}

function wholeNumber(name: string, raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined
  const value = Number(raw.trim() || NaN)
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} must be a whole number of at least 1, got "${raw}"`)
  return value
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (!command || command === "--help" || command === "-h" || rest.includes("--help") || rest.includes("-h")) {
    process.stdout.write(HELP)
    return command ? 0 : 1
  }
  // parseArgs is strict: an unknown flag or a missing value throws rather than being ignored.
  try {
    if (command === "search") {
      const { values } = parseArgs({
        args: rest,
        options: {
          query: { type: "string", short: "q" },
          ict: { type: "boolean", default: false },
          jobage: { type: "string" },
          page: { type: "string" },
          limit: { type: "string", short: "n" },
          format: { type: "string", default: "json" },
        },
      })
      const format = values.format
      if (format !== "json" && format !== "table" && format !== "plain") throw new Error("--format must be json, table or plain")
      if (values.query !== undefined && !values.query.trim()) throw new Error("--query requires a non-empty value")
      const opts = {
        query: values.query,
        ict: values.ict ?? false,
        jobage: wholeNumber("jobage", values.jobage),
        page: wholeNumber("page", values.page) ?? 1,
        limit: wholeNumber("limit", values.limit),
        format,
      } as const
      return await runSearch(opts)
    }
    if (command === "detail") {
      const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: { format: { type: "string", default: "json" } },
      })
      const format = values.format
      if (format !== "json" && format !== "plain") throw new Error("--format must be json or plain")
      if (positionals.length !== 1) throw new Error("detail requires one <id|url>")
      return await runDetail(positionals[0], format)
    }
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), "BAD_ARG")
  }
  return fail(`Unknown command "${command}"`, "BAD_CMD")
}

process.exitCode = await main(process.argv.slice(2))
