#!/usr/bin/env bun
import { runSearch } from './commands/search.js'
import { runDetail } from './commands/detail.js'
import { CLIError, writeError, type Format } from './helpers.js'

const HELP = `openingsfirst-cli — search public jobs from employers' own career pages (US and India) on OpeningsFirst

USAGE
  bun run src/cli.ts search [flags]
  bun run src/cli.ts detail <id|url> [--format json|plain|table]

SEARCH FLAGS
  --country <code>       us (default) | in.
  --city <name>          City page as the site names it, e.g. "Seattle, Washington", "New York, New York", bengaluru.
  --role, -r <name>      Role, skill or level page, e.g. software-engineer, python, "product manager", 0-2-years-experience.
  --company <name>       One company's open jobs, e.g. "JPMorgan Chase". Not combined with --city/--role.
  --query, -q <words>    Keep only rows containing every word (title, company, location, summary, skills).
  --limit, -n <n>        Maximum results (default 20, up to 100).
  --format <format>      json (default) | table | plain.
  --help, -h             Show help.

One public page per search (no pagination). What is public depends on where you
run this, not on --country: run from India, a job appears 5 days after posting;
from anywhere else, the same day, with its direct apply link kept for members.
detail returns the full posting from its public job page.
`
const VALUES = new Set(['country', 'city', 'role', 'company', 'query', 'limit', 'format'])
const ALIASES: Record<string, string> = { q: 'query', r: 'role', n: 'limit', h: 'help' }

export async function main(argv = process.argv.slice(2)): Promise<void> {
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h') { process.stdout.write(HELP); return }
  const [command, ...args] = argv
  if (command !== 'search' && command !== 'detail') throw new CLIError(`Unknown command: ${command}`, 'UNKNOWN_COMMAND')
  const flags: Record<string, string | boolean> = {}, positional: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith('-')) { positional.push(arg); continue }
    const match = arg.match(/^--?([\w-]+)(?:=(.*))?$/)
    if (!match) throw new CLIError(`Invalid flag: ${arg}`, 'UNKNOWN_FLAG')
    const key = ALIASES[match[1]] ?? match[1]
    if (!(VALUES.has(key) || key === 'help') || (command === 'detail' && !['format', 'help'].includes(key))) throw new CLIError(`Unknown flag: --${key}`, 'UNKNOWN_FLAG')
    if (key in flags) throw new CLIError(`Duplicate flag: --${key}`, 'BAD_ARG')
    if (key === 'help') { flags.help = true; continue }
    const value = match[2] ?? args[++i]
    if (!value?.trim() || value.startsWith('-')) throw new CLIError(`--${key} requires a value`, 'MISSING_REQUIRED')
    flags[key] = value.trim()
  }
  if (flags.help) { process.stdout.write(HELP); return }
  const format = flags.format ?? 'json'
  if (!['json', 'table', 'plain'].includes(String(format))) throw new CLIError('Invalid --format; use json, table or plain', 'BAD_ARG')
  if (command === 'detail') {
    if (positional.length !== 1) throw new CLIError('detail requires exactly one job ID or URL', 'MISSING_REQUIRED')
    await runDetail(positional[0], format as Format); return
  }
  if (positional.length) throw new CLIError('Unexpected search argument; pass words with --query', 'BAD_ARG')
  let limit = 20
  if ('limit' in flags) {
    limit = Number(flags.limit)
    if (!/^\d+$/.test(String(flags.limit)) || limit < 1 || limit > 100) throw new CLIError('--limit must be an integer from 1 to 100', 'BAD_ARG')
  }
  const country = String(flags.country ?? 'us').toLowerCase()
  if (!['us', 'in'].includes(country)) throw new CLIError('Unsupported --country; use us or in', 'BAD_ARG')
  await runSearch({ country, city: flags.city as string | undefined, role: flags.role as string | undefined,
    company: flags.company as string | undefined, query: flags.query as string | undefined, limit, format: format as Format })
}
if (import.meta.main) main().catch(error => { writeError(error); process.exitCode = 1 })
