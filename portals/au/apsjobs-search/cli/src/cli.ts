#!/usr/bin/env bun
// Search Australian Government vacancies on apsjobs.gov.au.

import { parseArgs } from "node:util"
import { runDetail } from "./commands/detail.js"
import { runSearch } from "./commands/search.js"
import { parseCategory, parseLevels, parseState } from "./filters.js"
import { writeError } from "./helpers.js"

const HELP = `apsjobs-cli - search Australian Government jobs on APSJobs

USAGE
  bun run src/cli.ts search [flags]
  bun run src/cli.ts detail <id|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <text>      Every word must match. Double quotes make a phrase; OR works.
  --location, -l <state>  ACT, NSW, NT, QLD, SA, TAS, VIC, WA or International.
  --category <name>       Job category, or a part that fits only one, e.g. ict.
  --level <codes>         APS1-APS6, EL1, EL2, SES1-SES3; comma-separated.
  --jobage <days>         Posted within N days.
  --page <n>              1-indexed page, 45 per page. Default 1.
  --limit, -n <n>         Cap the results shown, up to 45.
  --format <fmt>          json (default) | table | plain.

EXAMPLES
  bun run src/cli.ts search --category ict -l ACT --level aps4,aps5 --format table
  bun run src/cli.ts search -q '"service desk"' --jobage 14 --format table
`

function wholeNumber(name: string, raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined
  const value = Number(raw.trim() || NaN)
  if (!Number.isInteger(value) || value < 1) throw new Error(`--${name} must be a whole number of at least 1, got "${raw}"`)
  return value
}

/** parseArgs keeps the last of a repeated flag; refuse it rather than drop a value silently. */
function refuseRepeats(tokens: { kind: string; name?: string }[]): void {
  const names = tokens.filter((t) => t.kind === "option").map((t) => t.name)
  const repeated = names.find((name, i) => names.indexOf(name) !== i)
  if (repeated) throw new Error(`--${repeated} was given more than once`)
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  if (!command || command === "--help" || command === "-h" || rest.includes("--help") || rest.includes("-h")) {
    process.stdout.write(HELP)
    if (command) return 0
    writeError("No command given; use search or detail", "BAD_CMD")
    return 1
  }
  // parseArgs is strict: an unknown flag or a missing value throws rather than being ignored.
  try {
    if (command === "search") {
      const { values, tokens } = parseArgs({
        args: rest,
        tokens: true,
        options: {
          query: { type: "string", short: "q" },
          location: { type: "string", short: "l" },
          category: { type: "string" },
          level: { type: "string" },
          jobage: { type: "string" },
          page: { type: "string" },
          limit: { type: "string", short: "n" },
          format: { type: "string", default: "json" },
        },
      })
      refuseRepeats(tokens)
      const format = values.format
      if (format !== "json" && format !== "table" && format !== "plain") throw new Error("--format must be json, table or plain")
      if (values.query !== undefined && values.query.trim().length < 2) throw new Error("--query needs at least two characters")
      const opts = {
        query: values.query?.trim(),
        state: values.location === undefined ? undefined : parseState(values.location),
        category: values.category === undefined ? undefined : parseCategory(values.category),
        levels: values.level === undefined ? undefined : parseLevels(values.level),
        jobage: wholeNumber("jobage", values.jobage),
        page: wholeNumber("page", values.page) ?? 1,
        limit: wholeNumber("limit", values.limit),
        format,
      } as const
      return await runSearch(opts)
    }
    if (command === "detail") {
      const { values, positionals, tokens } = parseArgs({
        args: rest,
        allowPositionals: true,
        tokens: true,
        options: { format: { type: "string", default: "json" } },
      })
      refuseRepeats(tokens)
      const format = values.format
      if (format !== "json" && format !== "plain") throw new Error("--format must be json or plain")
      if (positionals.length !== 1) throw new Error("detail requires one <id|url>")
      return await runDetail(positionals[0], format)
    }
  } catch (e) {
    writeError(e instanceof Error ? e.message : String(e), "BAD_ARG")
    return 1
  }
  writeError(`Unknown command "${command}"`, "BAD_CMD")
  return 1
}

process.exitCode = await main(process.argv.slice(2))
