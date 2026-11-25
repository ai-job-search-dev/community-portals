import { afterEach, describe, expect, test } from "bun:test"
import { parseBoard } from "../src/board"
import { runSearch } from "../src/commands/search"

// runSearch prints JSON itself, so these tests stub fetch and process.stdout
// and assert the meta shape a coverage check reads.
const board = parseBoard("https://acme.wd5.myworkdayjobs.com/External")!
const originalFetch = globalThis.fetch
const originalWrite = process.stdout.write

afterEach(() => {
  globalThis.fetch = originalFetch
  process.stdout.write = originalWrite
})

function stubSearch(payload: unknown): void {
  globalThis.fetch = (async () => new Response(JSON.stringify(payload), { status: 200 })) as unknown as typeof fetch
}

async function captureSearch(opts: Parameters<typeof runSearch>[0]): Promise<any> {
  let output = ""
  process.stdout.write = ((chunk: string | Uint8Array) => {
    output += typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk)
    return true
  }) as typeof process.stdout.write
  expect(await runSearch(opts)).toBe(0)
  return JSON.parse(output)
}

describe("search meta counts", () => {
  test("count is the filtered page count and total keeps Workday's count", async () => {
    stubSearch({
      total: 87,
      jobPostings: [
        { title: "Developer Experience Engineer", externalPath: "/job/Remote/DevEx_R1" },
        { title: "Lead, Medicaid Provider Services Strategy", externalPath: "/job/Remote/Medicaid_R2" },
      ],
    })

    const body = await captureSearch({ board, query: "developer experience", page: 1, format: "json" })

    expect(body.meta).toEqual({ count: 1, total: 87, page: 1, perPage: 20 })
    expect(body.results.map((result: { title: string }) => result.title)).toEqual(["Developer Experience Engineer"])
  })

  test("--limit caps results without lowering the filtered count", async () => {
    stubSearch({
      total: 50,
      jobPostings: [
        { title: "Platform Engineer", externalPath: "/job/A/Platform_R1" },
        { title: "Senior Platform Engineer", externalPath: "/job/B/Platform_R2" },
      ],
    })

    const body = await captureSearch({ board, query: "platform engineer", page: 1, limit: 1, format: "json" })

    expect(body.meta).toMatchObject({ count: 2, total: 50 })
    expect(body.results).toHaveLength(1)
  })
})
