import { describe, expect, test } from "bun:test"
import { runCLI } from "./helpers"

// Every case here must fail before any request: the default preload blocks
// the network, so a case that reached fetch would fail with INTERNAL/SEARCH
// errors instead of the code asserted.
async function expectError(args: string[], code: string) {
  const r = await runCLI(args)
  expect(r.exitCode).toBe(1)
  expect(r.stdout).toBe("")
  expect(JSON.parse(r.stderr).code).toBe(code)
}

describe("argument validation", () => {
  test("unknown flags are rejected, not ignored", async () => {
    await expectError(["search", "-q", "Koch", "--remote", "yes"], "UNKNOWN_FLAG")
    await expectError(["detail", "10001-1-S", "--limit", "3"], "UNKNOWN_FLAG")
  })

  test("inherited object property names are not commands or flags", async () => {
    await expectError(["toString"], "BAD_CMD")
    await expectError(["constructor"], "BAD_CMD")
    await expectError(["search", "-q", "Koch", "--constructor", "x"], "UNKNOWN_FLAG")
    await expectError(["search", "-q", "Koch", "--worktime", "toString"], "BAD_ARG")
  })

  test("search needs a query or a location", async () => {
    await expectError(["search"], "NO_QUERY")
    await expectError(["search", "--jobage", "7"], "NO_QUERY")
  })

  test("present but empty values are errors", async () => {
    await expectError(["search", "-q"], "BAD_ARG")
    await expectError(["search", "-q", "  "], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "-l"], "BAD_ARG")
  })

  test("numbers must be whole and in range", async () => {
    await expectError(["search", "-q", "Koch", "--jobage", "1.5"], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "--jobage", "-1"], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "--page", "0"], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "--limit", "0"], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "-l", "Hamburg", "-r", "201"], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "-l", "Hamburg", "-r", "10km"], "BAD_ARG")
  })

  test("--radius needs --location", async () => {
    await expectError(["search", "-q", "Koch", "-r", "10"], "BAD_ARG")
  })

  test("choice flags only take their listed values", async () => {
    await expectError(["search", "-q", "Koch", "--worktime", "vollzeit"], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "--type", "praktikum"], "BAD_ARG")
    await expectError(["search", "-q", "Koch", "--format", "csv"], "BAD_ARG")
    await expectError(["detail", "10001-1-S", "--format", "table"], "BAD_ARG")
  })

  test("stray positional arguments are rejected", async () => {
    await expectError(["search", "Koch"], "BAD_ARG")
    await expectError(["detail", "10001-1-S", "extra"], "BAD_ARG")
  })

  test("detail needs a BA reference or BA URL", async () => {
    await expectError(["detail"], "NO_ID")
    await expectError(["detail", "hello"], "BAD_ID")
    await expectError(["detail", "https://jobs.ams.at/jobsuche/jobdetail/10001-1-S"], "BAD_ID")
    await expectError(["detail", "https://www.arbeitsagentur.de.evil.io/jobsuche/jobdetail/10001-1-S"], "BAD_ID")
    await expectError(["detail", "https://www.arbeitsagentur.de@evil.io/jobsuche/jobdetail/10001-1-S"], "BAD_ID")
  })

  test("no command prints help and exits 1; --help exits 0", async () => {
    const none = await runCLI([])
    expect(none.exitCode).toBe(1)
    expect(none.stdout).toContain("USAGE")
    const help = await runCLI(["search", "--help"])
    expect(help.exitCode).toBe(0)
    for (const args of [["--help"], ["-h"]]) {
      const bare = await runCLI(args)
      expect(bare.exitCode).toBe(0)
      expect(bare.stdout).toContain("USAGE")
    }
  })

  test("a flag given twice is an error, not a silent overwrite", async () => {
    await expectError(["search", "-q", "Koch", "--type", "job", "--type", "apprenticeship"], "DUPLICATE_FLAG")
    await expectError(["search", "-q", "Koch", "--query", "Bäcker"], "DUPLICATE_FLAG")
  })
})
