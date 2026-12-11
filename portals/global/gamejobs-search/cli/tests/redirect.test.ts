import { afterEach, describe, expect, test } from "bun:test"
import { htmlFetch } from "../src/helpers"

// The board answers a posting slug in the wrong case with a 301 to the canonical
// slug. That one redirect is followed; any other is refused, never followed, so
// no request can land on another path or host.

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})

function stubFetch(routes: Record<string, () => Response>): { urls: string[]; inits: RequestInit[] } {
  const seen = { urls: [] as string[], inits: [] as RequestInit[] }
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    seen.urls.push(url)
    seen.inits.push(init ?? {})
    const route = routes[url]
    if (!route) throw new Error(`unexpected request ${url}`)
    return route()
  }) as unknown as typeof fetch
  return seen
}

const moved = (location: string) => () => new Response("", { status: 301, headers: { Location: location } })

describe("htmlFetch redirects", () => {
  test("never lets fetch follow a redirect by itself", async () => {
    const seen = stubFetch({ "https://gamejobs.co/Some-Job-1": () => new Response("ok") })
    await htmlFetch("https://gamejobs.co/Some-Job-1")
    expect(seen.inits[0].redirect).toBe("manual")
  })

  test("follows the board's case-only redirect to the canonical slug", async () => {
    const seen = stubFetch({
      "https://gamejobs.co/some-job-1": moved("https://gamejobs.co/Some-Job-1"),
      "https://gamejobs.co/Some-Job-1": () => new Response("posting"),
    })
    expect(await htmlFetch("https://gamejobs.co/some-job-1")).toBe("posting")
    expect(seen.urls).toEqual(["https://gamejobs.co/some-job-1", "https://gamejobs.co/Some-Job-1"])
  })

  test("resolves a relative Location against the request", async () => {
    stubFetch({
      "https://gamejobs.co/some-job-1": moved("/Some-Job-1"),
      "https://gamejobs.co/Some-Job-1": () => new Response("posting"),
    })
    expect(await htmlFetch("https://gamejobs.co/some-job-1")).toBe("posting")
  })

  test.each([
    ["another path", "https://gamejobs.co/"],
    ["another posting", "https://gamejobs.co/Other-Job-2"],
    ["the save endpoint", "https://gamejobs.co/jobs/1/save"],
    ["another host", "https://evil.example/some-job-1"],
    ["the same path on another host", "https://www.gamejobs.co/Some-Job-1"],
    ["plain http", "http://gamejobs.co/Some-Job-1"],
    ["the same path with another query", "https://gamejobs.co/Some-Job-1?q=other"],
  ])("refuses a redirect to %s", async (_name, location) => {
    const seen = stubFetch({ "https://gamejobs.co/some-job-1": moved(location) })
    await expect(htmlFetch("https://gamejobs.co/some-job-1")).rejects.toThrow("not followed")
    expect(seen.urls).toHaveLength(1)
  })

  test("a case-only redirect keeps the request's query", async () => {
    const seen = stubFetch({
      "https://gamejobs.co/SEARCH?q=unity": moved("/search?q=unreal"),
    })
    await expect(htmlFetch("https://gamejobs.co/SEARCH?q=unity")).rejects.toThrow("not followed")
    expect(seen.urls).toHaveLength(1)
  })

  test("follows at most one redirect", async () => {
    const seen = stubFetch({
      "https://gamejobs.co/some-job-1": moved("/SOME-JOB-1"),
      "https://gamejobs.co/SOME-JOB-1": moved("/Some-Job-1"),
    })
    await expect(htmlFetch("https://gamejobs.co/some-job-1")).rejects.toThrow("not followed")
    expect(seen.urls).toHaveLength(2)
  })
})
