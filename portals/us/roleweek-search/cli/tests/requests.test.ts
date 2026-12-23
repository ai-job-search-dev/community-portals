import { expect, test } from 'bun:test'
import { retryAfterMs, searchAnswer, type Deps } from '../src/helpers.js'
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

test('it gives up after 6 retries, or before it would wait more than 30 seconds', async () => {
  const down = server(Array(20).fill(500))
  expect(await codeOf(() => searchAnswer({}, down.deps))).toBe('RATE_OR_SERVER_ERROR')
  expect(down.waits.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(30_000)
  expect(down.asked()).toBeLessThanOrEqual(7)
  const long = server([429], { 'Retry-After': '3600' })
  expect(await codeOf(() => searchAnswer({}, long.deps))).toBe('RATE_OR_SERVER_ERROR')
  expect([long.asked(), long.waits]).toEqual([1, []])
})

test('no answer at all is an error of its own, without a retry', async () => {
  let asked = 0
  expect(await codeOf(() => searchAnswer({}, { fetch: async () => { asked++; throw new TypeError('no route') } }))).toBe('REQUEST_FAILED')
  expect(asked).toBe(1)
})
