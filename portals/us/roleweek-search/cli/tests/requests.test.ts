import { expect, test } from 'bun:test'
import { retryAfterMs, rolePage, searchAnswer, type Deps } from '../src/helpers.js'
import { codeOf } from './helpers.js'
import './site.js'

const good = JSON.stringify({ result: { content: [{ type: 'text', text: 'fine' }] } })
/** Answers with each status in turn, then well; `waits` holds every pause the CLI took. */
function server(statuses: number[], headers: Record<string, string> = {}, random = 0) {
  const waits: number[] = []
  let asked = 0
  const deps: Deps = {
    fetch: async () => { const status = statuses[asked++] ?? 200; return new Response(status === 200 ? good : 'busy', { status, headers }) },
    sleep: async ms => { waits.push(ms) }, random: () => random, now: () => Date.parse('2026-12-23T00:00:00Z'),
  }
  return { deps, waits, asked: () => asked }
}

test('429 and 5xx are tried again, each pause longer and with jitter', async () => {
  const calm = server([429, 500, 503])
  expect(await searchAnswer({}, calm.deps)).toBe('fine')
  expect(calm.waits).toEqual([500, 1000, 2000])
  const jitter = server([429, 502], {}, 0.999)
  await searchAnswer({}, jitter.deps)
  expect(jitter.waits).toEqual([999, 1499])
})

test('Retry-After is honoured, as seconds or as a date', async () => {
  const seconds = server([429], { 'Retry-After': '7' })
  await searchAnswer({}, seconds.deps)
  const date = server([503], { 'Retry-After': 'Wed, 23 Dec 2026 00:00:09 GMT' })
  await searchAnswer({}, date.deps)
  expect([seconds.waits, date.waits]).toEqual([[7000], [9000]])
  expect([retryAfterMs(null, 0), retryAfterMs('soon', 0), retryAfterMs('Thu, 01 Jan 1970 00:00:00 GMT', 5000)]).toEqual([0, 0, 0])
})

test('it gives up after 6 retries, or before it would wait more than 30 seconds in all', async () => {
  const down = server(Array(20).fill(500))
  expect(await codeOf(() => searchAnswer({}, down.deps))).toBe('RATE_OR_SERVER_ERROR')
  expect(down.waits.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(30_000)
  expect(down.asked()).toBe(7)
  const slow = server(Array(20).fill(503), { 'Retry-After': '16' })
  expect(await codeOf(() => searchAnswer({}, slow.deps))).toBe('RATE_OR_SERVER_ERROR')
  expect([slow.asked(), slow.waits]).toEqual([2, [16_000]])
  const long = server([429], { 'Retry-After': '3600' })
  expect(await codeOf(() => searchAnswer({}, long.deps))).toBe('RATE_OR_SERVER_ERROR')
  expect([long.asked(), long.waits]).toEqual([1, []])
})

test('no answer at all is an error of its own, without a retry', async () => {
  let asked = 0
  expect(await codeOf(() => searchAnswer({}, { fetch: async () => { asked++; throw new TypeError('no route') } }))).toBe('REQUEST_FAILED')
  expect(asked).toBe(1)
})

test('an answer over 3 MB is refused while it is being read, and the rest of it is not fetched', async () => {
  const piece = new TextEncoder().encode(' '.repeat(100_000))
  const asks: ((deps: Deps) => Promise<unknown>)[] = [deps => searchAnswer({}, deps), deps => rolePage('a-role', deps)]
  for (const ask of asks) {
    let sent = 0, stopped = false
    const body = new ReadableStream<Uint8Array>({ pull(out) { out.enqueue(piece); if (++sent === 200) out.close() }, cancel() { stopped = true } })
    const refused = await ask({ fetch: async () => new Response(body) }).catch(error => `${error.code}: ${error.message}`)
    expect(refused).toStartWith("BAD_RESPONSE: RoleWeek's answer is larger than 3 MB")
    // piece 31 is the first one past 3 MB; a stream may have one more ready
    expect([sent >= 31 && sent <= 32, stopped]).toEqual([true, true])
  }
  expect(await searchAnswer({}, { fetch: async () => new Response(good + ' '.repeat(2_900_000)) })).toBe('fine')
})

test('a letter that arrives in two pieces stays one letter', async () => {
  const bytes = new TextEncoder().encode(good.replace('fine', 'Montréal – 3 roles'))
  const body = new ReadableStream<Uint8Array>({ start(out) { for (const byte of bytes) out.enqueue(Uint8Array.of(byte)); out.close() } })
  expect(await searchAnswer({}, { fetch: async () => new Response(body) })).toBe('Montréal – 3 roles')
})
