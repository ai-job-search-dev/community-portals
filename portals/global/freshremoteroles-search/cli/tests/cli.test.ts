import { test, expect, spyOn } from "bun:test"
import { join } from "node:path"
import { card, continuation, jobs, PortalError, retryDelay } from "../src/helpers.ts"
import { runCLI, parseJSON } from "./helpers.ts"

const preload = join(import.meta.dir, "fixture.ts")
const id = "fa3b84e63ef14470903fb02cf8200ac5"
const url = "https://freshremoteroles.com/jobs/pinebeam-labs-frontend-engineer-f3k8j2m7pa?utm_source=api"

test("filters before slicing across pages and cleans invisible text", async () => {
  const result = await runCLI(["search", "-q", "JavaScript Engineer", "-l", "de", "--limit", "1"], preload)
  expect(parseJSON(result)).toMatchObject({
    meta: { count: 1, page: 1 },
    results: [
      {
        id,
        title: "Frontend Engineer",
        url,
      },
    ],
  })
})

test("detail joins description parts without inserting spaces", async () => {
  expect(parseJSON(await runCLI(["detail", id], preload))).toMatchObject({ id, description: "Frontend" })
})

test("detail resolves a listing URL through the unfiltered catalog", async () => {
  expect(parseJSON(await runCLI(["detail", url], preload))).toMatchObject({ id, url, description: "Frontend" })
}, 15000)

test("normalizes listing URLs and rejects malformed cards", () => {
  const job = { id, url, title: "Engineer", company: "Pinebeam Labs", published_at: "2026-12-13T09:30:00Z" }
  expect(card({ ...job, url: url + "\n\t" }).url).toBe(url)
  for (const patch of [{ title: " \u200B " }, { technologies: [null] }, { technologies: [{ label: 5 }] }]) {
    expect(() => card({ ...job, ...patch })).toThrow(PortalError)
  }
})

test("invalid arguments fail with JSON on stderr", async () => {
  for (const args of [["search", "--bogus"], ["search", "--limit", "0"], ["detail"], ["search", "-q"]]) {
    const result = await runCLI(args)
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe("")
    const failure = JSON.parse(result.stderr)
    expect(failure.error).toBeTruthy()
    expect(failure.code).toBe("BAD_ARGUMENT")
  }
})

test("rejects foreign, repeated or stale continuations", () => {
  for (const url of ["https://example.com/", jobs + "?snapshot=a&page=1", jobs + "?snapshot=b&page=2"])
    expect(() => continuation(url, jobs, "a", "page", 2)).toThrow()
})

test("backs off exponentially and honors Retry-After", () => {
  const random = spyOn(Math, "random").mockReturnValue(0)
  try {
    expect([0, 1, 2].map((attempt) => retryDelay(attempt, null))).toEqual([1000, 2000, 4000])
    expect(retryDelay(1, "10")).toBe(10000)
  } finally {
    random.mockRestore()
  }
})
