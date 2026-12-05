import { describe, expect, test } from "bun:test"
import { join } from "path"

const cli = join(import.meta.dir, "../src/cli.ts")
const stub = join(import.meta.dir, "stub-board.ts")
const SLUG = "acme-design-engineer-1a2b3c"

async function run(...args: string[]) {
  const child = Bun.spawn(["bun", "--preload", stub, cli, ...args], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, code }
}

test("a slow reader still gets the whole board as valid JSON", async () => {
  const pipeline = `bun --preload "${stub}" "${cli}" search --limit 300 | (sleep 0.5; cat)`
  const child = Bun.spawn(["sh", "-c", pipeline], { stdout: "pipe" })
  expect(JSON.parse(await new Response(child.stdout).text()).results).toHaveLength(300)
})

describe("output hygiene", () => {
  for (const args of [["search"], ["search", "--format", "table"], ["detail", SLUG], ["detail", SLUG, "--format", "plain"]]) {
    test(`${args.join(" ")} drops invisible characters`, async () => {
      const { stdout } = await run(...args)
      expect(stdout).toContain("Design Engineer")
      expect(stdout).not.toMatch(/[\u{E0000}-\u{E007F}‮​]/u)
    })
  }

  test("detail leaves out the board's notes to AI agents", async () => {
    expect((await run("detail", SLUG)).stdout).not.toContain("addressed to AI agents")
  })
})

test("plain detail shows salary, employment type and responsibilities", async () => {
  const { stdout } = await run("detail", SLUG, "--format", "plain")
  expect(stdout).toContain("Salary: min 98000, max 176000 USD per YEAR")
  expect(stdout).toContain("FULL_TIME")
  expect(stdout).toContain("Own the token pipeline")
})

test("plain detail does not print a minimum as the exact salary", async () => {
  expect((await run("detail", "min-only-salary", "--format", "plain")).stdout).toContain("Salary: min 46000 EUR per YEAR")
})

test("an unexpected detail reply is an error, not an empty posting", async () => {
  const { code, stdout, stderr } = await run("detail", "unexpected-reply")
  expect({ code, stdout }).toEqual({ code: 1, stdout: "" })
  expect(JSON.parse(stderr).code).toBe("MCP_PROTOCOL_ERROR")
})

describe("detail input", () => {
  test("accepts the board's own posting URL", async () => {
    expect((await run("detail", `https://jobs.intodesignsystems.com/jobs/${SLUG}`)).code).toBe(0)
  })

  for (const url of [
    `https://example.test/jobs/${SLUG}`,
    `https://jobs.intodesignsystems.com.example.test/jobs/${SLUG}`,
    `https://jobs.intodesignsystems.com@example.test/jobs/${SLUG}`,
    `https://example.test/?u=https://jobs.intodesignsystems.com/jobs/${SLUG}`,
  ]) {
    test(`rejects ${url}`, async () => {
      const { code, stderr } = await run("detail", url)
      expect(code).toBe(1)
      expect(JSON.parse(stderr).code).toBe("BAD_ARGUMENT")
    })
  }
})

test("rejects a whitespace-only query", async () => {
  const { code, stderr } = await run("search", "--query", " ")
  expect(code).toBe(1)
  expect(JSON.parse(stderr).error).toContain("--query needs a value")
})

test("accepts --location as the contract names it", async () => {
  expect((await run("search", "--location", "Germany")).code).toBe(0)
})
