import { expect, test } from 'bun:test'
import { refusal, runCLI } from './helpers.js'

const OPEN = 'senior-backend-engineer-payments-example-robotics-seattle-1a2b3c4d'

test('search prints JSON, a table or plain text', async () => {
  const json = await runCLI('search', '-q', 'go', '-l', 'Seattle, WA', '--jobage=14', '--level', 'Senior,staff-plus', '-n', '5')
  expect([json.exitCode, json.stderr]).toEqual([0, ''])
  const { meta, results } = JSON.parse(json.stdout)
  expect([meta.total, meta.days, results.length]).toEqual([1204, 7, 4])
  for (const result of results) expect(Object.keys(result).slice(0, 6)).toEqual(['id', 'title', 'company', 'location', 'date', 'url'])
  const table = await runCLI('search', '--query', 'go', '--format', 'table')
  expect(table.stdout.split('\n').slice(0, 2)).toEqual(['TITLE\tCOMPANY\tLOCATION\tLEVEL\tSALARY\tDATE\tURL',
    `Senior Backend Engineer [Payments]\tExample Robotics\tBellevue, WA / Seattle, WA\tsenior\t$150K–$190K/yr\t2026-12-22\thttps://roleweek.com/job/${OPEN}/?utm_source=mcp-ai-job-search`])
  const plain = await runCLI('search', '--query', 'go', '--format', 'plain')
  expect(plain.stdout.split('\n\n')[2]).toBe('C++ _Embedded_ Engineer\nTest Motors · Remote · remote\nPosted: 2026-12-20\nhttps://roleweek.com/job/c-embedded-engineer-test-motors-remote-3c4d5e6f/?utm_source=mcp-ai-job-search')
  expect(plain.stdout).toEndWith('4 of 1,204 matching roles shown; narrow the search to see others.\n\nLines of the answer that could not be read: 1.\n')
  expect((await runCLI('search', '-q', 'zzqx', '--format', 'plain')).stdout).toBe('No results.\n')
})

test('the JSON says too which lines could not be read and what the site noted', async () => {
  const [unread, noted] = await Promise.all(['go', 'apple'].map(async words => JSON.parse((await runCLI('search', '-q', words)).stdout).meta))
  expect([unread.malformed, unread.siteNotes]).toEqual([1, []])
  expect([noted.malformed, noted.siteNotes]).toEqual([0, ['Example_Co’s terms don’t allow automated reading. See jobs.example.com (https://jobs.example.com/).']])
})

test('detail prints JSON or plain text', async () => {
  const json = await runCLI('detail', `https://roleweek.com/job/${OPEN}/?utm_source=x`)
  expect(JSON.parse(json.stdout).title).toBe('Senior Backend Engineer [Payments]')
  const plain = await runCLI('detail', '--format', 'plain', OPEN)
  expect(plain.stdout).toStartWith('Senior Backend Engineer [Payments]\nExample Robotics (https://robotics.example)\nLocation: Bellevue, WA, US; Seattle, WA, US\nRemote: yes, from USA, Canada\nPosted: 2026-12-22\nLevel: senior\n')
  for (const out of [json.stdout, plain.stdout]) expect(out).not.toMatch(/HIDDEN|undefined|\[object/)
})

test('OR behind a place is Oregon, not an operator', async () => {
  for (const words of ['python Portland, OR', 'python Portland OR', 'Portland, OR python']) {
    const { stderr, exitCode } = await runCLI('search', '-q', words)
    expect([exitCode, stderr]).toEqual([0, ''])
  }
})

test('help is an answer, not an error', async () => {
  for (const args of [['--help'], ['-h'], ['search', '--help'], ['detail', '-h'], []]) {
    const { stdout, stderr, exitCode } = await runCLI(...args)
    expect([stdout.startsWith('roleweek-cli: '), stderr, exitCode]).toEqual([true, '', args.length ? 0 : 1])
  }
})

test('a wrong call is refused with its own code before anything is asked', async () => {
  const wrong: [string, string[]][] = [
    ['UNKNOWN_COMMAND', ['apply']], ['UNKNOWN_COMMAND', ['__proto__']], ['UNKNOWN_COMMAND', ['constructor']],
    ['UNKNOWN_FLAG', ['search', '--city', 'Austin']], ['UNKNOWN_FLAG', ['search', '--constructor', 'x']], ['UNKNOWN_FLAG', ['search', '-x']], ['UNKNOWN_FLAG', ['detail', OPEN, '--limit', '3']],
    ['UNSUPPORTED_FLAG', ['search', '--page', '2']], ['UNSUPPORTED_FLAG', ['search', '--page=2']],
    ['BAD_ARG', ['search', '--help=yes']], ['BAD_ARG', ['search', '-q', 'a', '--query', 'b']], ['BAD_ARG', ['search', 'rust']], ['BAD_ARG', ['search', '-q', 'x'.repeat(201)]],
    ['BAD_ARG', ['search', '-q', '"--"']], ['BAD_ARG', ['search', '-q', 'rust OR go']], ['BAD_ARG', ['search', '-q', 'python Portland, OR OR Seattle']], ['BAD_ARG', ['search', '-q', 'rust NOT go']], ['BAD_ARG', ['search', '-q', 'rust -senior']],
    ['BAD_ARG', ['search', '--limit', '-3']], ['BAD_ARG', ['search', '--limit', '26']], ['BAD_ARG', ['search', '--limit', '2.5']], ['BAD_ARG', ['search', '--jobage', '0']], ['BAD_ARG', ['search', '--jobage', 'week']],
    ['BAD_ARG', ['search', '--level', 'boss']], ['BAD_ARG', ['search', '--level', 'senior,']], ['BAD_ARG', ['search', '--role', 'nurse']], ['BAD_ARG', ['search', '--mode', 'space']], ['BAD_ARG', ['search', '--format', 'xml']],
    ['BAD_ARG', ['detail', OPEN, '--format', 'table']],
    ['MISSING_REQUIRED', ['search', '--query']], ['MISSING_REQUIRED', ['search', '--query=']], ['MISSING_REQUIRED', ['search', '--query', '--limit', '3']],
    ['MISSING_REQUIRED', ['search', '-q', '-n', '3']], ['MISSING_REQUIRED', ['search', '--query', '--page=2']], ['MISSING_REQUIRED', ['search', '-l', '--page', '2']], ['MISSING_REQUIRED', ['search', '-q', '--city=Austin']], ['MISSING_REQUIRED', ['detail']], ['MISSING_REQUIRED', ['detail', OPEN, OPEN]],
    ['BAD_ID', ['detail', 'https://elsewhere.example/job/1']], ['UNKNOWN_PLACE', ['search', '-l', 'Texas']],
  ]
  expect((await runCLI('search', 'ru\u202est')).stderr).toStartWith('{"error":"Unexpected \\"rust\\": ')
  const got = await Promise.all(wrong.map(([, args]) => refusal(...args)))
  expect(got.map((code, i) => [code, wrong[i]?.[1]])).toEqual(wrong)
})

test('what the site refuses is refused here too, on stderr with exit 1', async () => {
  expect(await refusal('search', '-l', 'Springfield')).toBe('UNKNOWN_PLACE')
  expect(await refusal('detail', 'closed-role-test-motors-seattle-6f708192')).toBe('CLOSED')
  for (const id of ['gone-role-00000000', 'constructor']) expect(await refusal('detail', id)).toBe('NOT_FOUND')
})
