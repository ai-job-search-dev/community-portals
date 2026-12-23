import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const fixture = (name: string) => readFileSync(join(import.meta.dir, 'fixtures', name), 'utf8')
const PAGES: Record<string, string> = {
  'senior-backend-engineer-payments-example-robotics-seattle-1a2b3c4d': 'role.html',
  'c-embedded-engineer-test-motors-remote-3c4d5e6f': 'remote-role.html',
  'closed-role-test-motors-seattle-6f708192': 'closed-role.html',
}
export const requests: { url: string; init: RequestInit }[] = []

/** roleweek.com in a test: the recorded forms by address, and a thrown error for every address the CLI has no business with. */
export async function site(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input)
  requests.push({ url, init })
  if (url === 'https://roleweek.com/api/mcp?src=mcp-ai-job-search' && init.method === 'POST') {
    const asked = JSON.parse(String(init.body)).params.arguments
    return new Response(fixture(asked.metro === 'Springfield' ? 'unknown-place.json' : asked.query === 'zzqx' ? 'none.json' : asked.query === 'apple' ? 'noted.json' : 'search.json'))
  }
  const id = url.match(/^https:\/\/roleweek\.com\/job\/([a-z0-9-]+)\/$/)?.[1]
  if (id === undefined || init.method !== 'GET') throw new Error(`A test asked for ${url}`)
  const page = Object.hasOwn(PAGES, id) ? PAGES[id] : undefined
  return page ? new Response(fixture(page)) : new Response('<h1>Not here</h1>', { status: 404 })
}
globalThis.fetch = site as typeof fetch
