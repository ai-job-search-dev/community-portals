import { expect, test } from 'bun:test'
import { runCLI, parseJSON } from './helpers.js'
import type { JobResult } from '../src/helpers.js'

// Explicit opt-in; CI runs only fixtures and mocks.
test.skipIf(process.env.OPENINGSFIRST_LIVE_TEST !== '1')('live search and one detail', async () => {
  const out = parseJSON<{ results: JobResult[] }>(await runCLI(['search', '--city', 'Seattle, Washington', '--role', 'python', '--limit', '3']))
  expect(out.results.length).toBeGreaterThan(0)
  const first = out.results[0]
  expect(first.url).toMatch(/^https:\/\/openingsfirst\.com\/job\/\d+\//)
  const job = parseJSON<{ id: string; description: string }>(await runCLI(['detail', first.id]))
  expect(job.id).toBe(first.id); expect(job.description.length).toBeGreaterThan(50)
})
