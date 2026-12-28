import { test, expect } from "bun:test"
import { join } from "node:path"
import { continuation, jobs, retryDelay } from "../src/helpers.ts"
import { runCLI, parseJSON } from "./helpers.ts"

const preload = join(import.meta.dir, "fixture.ts")
const id = "fa3b84e63ef14470903fb02cf8200ac5"

test("filters before slicing across pages and cleans invisible text", async () => {
  const result = await runCLI(["search", "-q", "JavaScript Engineer", "-l", "de", "--limit", "1"], preload)
  expect(parseJSON(result)).toMatchObject({
    meta: { count: 1, page: 1 },
    results: [
      {
        id,
        title: "Frontend Engineer",
        url: "https://freshremoteroles.com/jobs/pinebeam-labs-frontend-engineer-f3k8j2m7pa?utm_source=api",
      },
    ],
  })
})

test("detail joins description parts without inserting spaces", async () => {
  expect(parseJSON(await runCLI(["detail", id], preload))).toMatchObject({ id, description: "Frontend" })
})

test("invalid arguments fail with JSON on stderr", async () => {
  for (const args of [["search", "--bogus"], ["search", "--limit", "0"], ["detail"], ["search", "-q"]]) {
    const result = await runCLI(args)
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toBe("")
    expect(JSON.parse(result.stderr).error).toBeTruthy()
  }
})

test("rejects foreign, repeated or stale continuations", () => {
  for (const url of ["https://example.com/", jobs + "?snapshot=a&page=1", jobs + "?snapshot=b&page=2"])
    expect(() => continuation(url, jobs, "a", "page", 2)).toThrow()
})

test("backs off exponentially and honors Retry-After", () => {
  expect(retryDelay(2, null)).toBeGreaterThanOrEqual(4000)
  expect(retryDelay(1, "10")).toBe(10000)
})
