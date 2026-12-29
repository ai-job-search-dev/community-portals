import { parseArgs } from "node:util"
import { check, clean, client, PortalError } from "./helpers.ts"
import { detail } from "./commands/detail.ts"
import { search } from "./commands/search.ts"

const usage = `search [-q|--query words] [-l|--location ISO2] [--jobage days] [--page n] [--limit n] [--format json|plain|table]
detail <id|url> [--format json|plain]`

function number(value: string | undefined, flag: string) {
  if (value === undefined) return undefined
  check(/^[1-9]\d{0,7}$/.test(value), flag + " requires a positive integer of up to 8 digits.", "BAD_ARGUMENT")
  return Number(value)
}

function parseOptions(args: string[]) {
  return parseArgs({
    args,
    allowPositionals: true,
    tokens: true,
    options: {
      query: { type: "string", short: "q" },
      location: { type: "string", short: "l" },
      jobage: { type: "string" },
      page: { type: "string" },
      limit: { type: "string" },
      format: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  })
}

async function main([command, ...args]: string[]) {
  if (command === "--help" || command === "-h") return usage
  check(command === "search" || command === "detail", usage, "BAD_ARGUMENT")
  let parsed
  try {
    parsed = parseOptions(args)
  } catch (error) {
    throw new PortalError("BAD_ARGUMENT", error instanceof Error ? error.message : usage)
  }
  const { values, positionals, tokens } = parsed
  if (values.help) return usage
  const options = tokens.filter((token) => token.kind === "option")
  check(new Set(options.map((option) => option.name)).size === options.length, "Duplicate flag.", "BAD_ARGUMENT")
  const format = values.format ?? "json"
  const api = client()
  if (command === "detail") {
    check(
      positionals.length === 1 &&
        options.every((option) => option.name === "format") &&
        ["json", "plain"].includes(format),
      usage,
      "BAD_ARGUMENT",
    )
    await api.checkPolicy()
    return detail(api, positionals[0], format)
  }
  const country = values.location?.toUpperCase()
  check(positionals.length === 0 && ["json", "plain", "table"].includes(format), usage, "BAD_ARGUMENT")
  check(values.query === undefined || values.query.trim(), "Empty query.", "BAD_ARGUMENT")
  check(country === undefined || /^[A-Z]{2}$/.test(country), "Use a two-letter country code.", "BAD_ARGUMENT")
  const page = number(values.page, "--page") ?? 1
  const limit = number(values.limit, "--limit") ?? 20
  check(limit <= 100 && page * limit <= 50000, "Page or limit too large.", "BAD_ARGUMENT")
  const jobage = number(values.jobage, "--jobage")
  await api.checkPolicy()
  return search(api, { country, query: values.query, jobage, page, limit, format })
}

try {
  process.stdout.write((await main(process.argv.slice(2))) + "\n")
} catch (error) {
  const code =
    error instanceof PortalError ? error.code : error instanceof TypeError ? "INVALID_REQUEST" : "REQUEST_FAILED"
  const message = error instanceof Error ? clean(error.message) : "Request failed"
  process.stderr.write(JSON.stringify({ error: message, code }) + "\n")
  process.exitCode = 1
}
