#!/usr/bin/env bun
import { runDetail } from './commands/detail.js'
import { LEVELS, MAX_LIMIT, MODES, ROLES, runSearch, type SearchOptions } from './commands/search.js'
import { CLIError, writeError } from './helpers.js'

const HELP = `roleweek-cli: developer jobs of the last 7 days in the US and Canada, read by RoleWeek from employers' own career sites

USAGE
  bun run src/cli.ts search [flags]
  bun run src/cli.ts detail <id|url> [--format json|plain]

SEARCH FLAGS
  --query, -q <words>      Every word must match the title, employer, skills, role type or place, in any order.
  --location, -l <place>   One area: a city or a town near it ("Austin, TX", Bellevue, Toronto), "remote", or "elsewhere".
  --jobage <days>          Posted within N days. RoleWeek lists 7 days, so 7 and more mean all of them (the default).
  --level <levels>         ${LEVELS.join(', ')}; several with commas.
  --role <type>            ${ROLES.slice(0, 6).join(', ')},
                           ${ROLES.slice(6).join(', ')}.
  --mode <mode>            ${MODES.join(', ')}: only roles whose posting states it.
  --limit, -n <n>          1 to ${MAX_LIMIT} (default 20). One answer per search, no further pages.
  --format <format>        json (default), table or plain.
  --help, -h               Show this help.

Without --location: all of the US and Canada. Without --query: the newest roles first.
`

const SHORT = new Map([['-q', '--query'], ['-l', '--location'], ['-n', '--limit'], ['-h', '--help']])
const FLAGS = new Map([
  ['search', new Set(['--query', '--location', '--jobage', '--level', '--role', '--mode', '--limit', '--format', '--help'])],
  ['detail', new Set(['--format', '--help'])],
])

/**
 * Flags and the words between them. A value may start with "-" (`--limit -3`), but a word with "--" is a flag, known here or
 * not, so `--query --page=2` is a query without its value. `--query=--page` gives such a word as the value.
 */
function read(args: string[], known: Set<string>): { flags: Map<string, string>; words: string[] } {
  const flags = new Map<string, string>(), words: string[] = []
  const nameOf = (arg: string) => { const head = arg.replace(/=[\s\S]*$/, ''); return SHORT.get(head) ?? head }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ''
    if (!/^--?[a-z]/i.test(arg)) { words.push(arg); continue }
    const name = nameOf(arg), sign = arg.indexOf('=')
    if (name === '--page') throw new CLIError(`RoleWeek's search has one page of up to ${MAX_LIMIT} roles; narrow it with --jobage, --location, --level or --role`, 'UNSUPPORTED_FLAG')
    if (!known.has(name)) throw new CLIError(`Unknown flag: ${name}`, 'UNKNOWN_FLAG')
    if (flags.has(name)) throw new CLIError(`${name} is given twice`, 'BAD_ARG')
    if (name === '--help') {
      if (sign >= 0) throw new CLIError('--help takes no value', 'BAD_ARG')
      flags.set(name, 'yes')
      continue
    }
    const next = args[i + 1]
    const value = sign >= 0 ? arg.slice(sign + 1) : next !== undefined && !/^--[a-z]/i.test(next) && !known.has(nameOf(next)) ? args[++i] : undefined
    if (!value?.trim()) throw new CLIError(`${name} needs a value`, 'MISSING_REQUIRED')
    flags.set(name, value.trim())
  }
  return { flags, words }
}
function whole(flags: Map<string, string>, name: string, most: number): number | undefined {
  const value = flags.get(name)
  if (value === undefined) return undefined
  if (!/^\d{1,6}$/.test(value) || Number(value) < 1 || Number(value) > most) throw new CLIError(`${name} must be a whole number from 1${most < 999_999 ? ` to ${most}` : ''}`, 'BAD_ARG')
  return Number(value)
}
function oneOf(name: string, value: string, allowed: string[]): string {
  const word = value.toLowerCase()
  if (!allowed.includes(word)) throw new CLIError(`${name} must be ${allowed.join(', ')}`, 'BAD_ARG')
  return word
}

export async function main(argv: string[]): Promise<void> {
  const [command, ...args] = argv
  if (command === undefined || command === '--help' || command === '-h') {
    process.stdout.write(HELP)
    if (command === undefined) process.exitCode = 1   // help that nobody asked for: a call without a command is a mistake
    return
  }
  const known = FLAGS.get(command)
  if (!known) throw new CLIError(`Unknown command: ${command}; use search or detail`, 'UNKNOWN_COMMAND')
  const { flags, words } = read(args, known)
  if (flags.has('--help')) { process.stdout.write(HELP); return }

  if (command === 'detail') {
    const format = oneOf('--format', flags.get('--format') ?? 'json', ['json', 'plain'])
    if (words.length !== 1) throw new CLIError('detail needs exactly one id or roleweek.com/job/ address', 'MISSING_REQUIRED')
    return runDetail(words[0] ?? '', format === 'plain' ? 'plain' : 'json')
  }

  const format = oneOf('--format', flags.get('--format') ?? 'json', ['json', 'table', 'plain'])
  if (words.length) throw new CLIError(`Unexpected "${words[0]}": put the search words in quotes after --query`, 'BAD_ARG')
  const query = flags.get('--query')
  if (query !== undefined && query.length > 200) throw new CLIError('--query takes at most 200 characters', 'BAD_ARG')
  // without a letter or a digit there is nothing to match, and the search would answer with every role
  if (query !== undefined && !/[\p{L}\p{N}]/u.test(query)) throw new CLIError('--query needs a word to search for', 'BAD_ARG')
  // the search would read all three as ordinary words, so `rust OR go` would ask for both: say so instead. Behind a comma, or as
  // the last word, OR stands between no two alternatives: it is Oregon, as in "python Portland, OR"
  if (/(?:^|[^\s,]\s+|^\s*)OR(?=\s+\S)|(?:^|\s)NOT(?=\s|$)|(?:^|\s)-\w/.test(query ?? '')) throw new CLIError("RoleWeek's search has no OR, NOT or -word: every word must match; run one search per alternative", 'BAD_ARG')
  const role = flags.get('--role'), mode = flags.get('--mode')
  const options: SearchOptions = {
    query, location: flags.get('--location'), days: whole(flags, '--jobage', 999_999), limit: whole(flags, '--limit', MAX_LIMIT),
    level: flags.get('--level')?.split(',').map(l => oneOf('--level', l.trim(), LEVELS)),
    role: role === undefined ? undefined : oneOf('--role', role, ROLES), mode: mode === undefined ? undefined : oneOf('--mode', mode, MODES),
  }
  return runSearch(options, format === 'table' ? 'table' : format === 'plain' ? 'plain' : 'json')
}

if (import.meta.main) main(process.argv.slice(2)).catch(error => { writeError(error); process.exitCode = 1 })
