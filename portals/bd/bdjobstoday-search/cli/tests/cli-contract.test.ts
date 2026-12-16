import { describe, expect, test } from "bun:test";
import { runCLI } from "./helpers";

describe("CLI contract", () => {
  test("--help prints usage and exits 0", async () => {
    const r = await runCLI(["--help"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("USAGE");
    expect(r.stdout).toContain("search");
    expect(r.stdout).toContain("detail");
  });

  test("no arguments prints usage and exits non-zero", async () => {
    const r = await runCLI([]);
    expect(r.exitCode).toBe(1);
    expect(r.stdout).toContain("USAGE");
  });

  test("an unknown command reports UNKNOWN_COMMAND as JSON on stderr", async () => {
    const r = await runCLI(["frobnicate"]);
    expect(r.exitCode).toBe(1);
    expect(r.stdout).toBe("");
    expect(JSON.parse(r.stderr)).toEqual({
      error: 'Unknown command: frobnicate. Expected "search" or "detail".',
      code: "UNKNOWN_COMMAND",
    });
  });

  test("a failed search reports SEARCH_FAILED as JSON on stderr and exits 1", async () => {
    // Tests run with network blocked, so a syntactically valid search must fail
    // through the documented error path rather than crashing.
    const r = await runCLI(["search", "--query", "programmer"]);
    expect(r.exitCode).toBe(1);
    const err = JSON.parse(r.stderr);
    expect(err.code).toBe("SEARCH_FAILED");
    expect(typeof err.error).toBe("string");
  });
});
