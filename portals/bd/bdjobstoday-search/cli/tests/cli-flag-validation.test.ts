import { describe, expect, test } from "bun:test";
import { runCLI } from "./helpers";

async function err(args: string[]): Promise<{ code: string; exitCode: number }> {
  const r = await runCLI(args);
  return { code: JSON.parse(r.stderr).code, exitCode: r.exitCode };
}

describe("search flag validation", () => {
  test("requires --query", async () => {
    expect(await err(["search"])).toEqual({ code: "MISSING_REQUIRED", exitCode: 1 });
  });

  test("rejects a flag with no value", async () => {
    expect(await err(["search", "--query"])).toEqual({ code: "MISSING_VALUE", exitCode: 1 });
  });

  test("rejects an unknown flag", async () => {
    expect(await err(["search", "-q", "java", "--bogus", "x"])).toEqual({
      code: "UNKNOWN_FLAG",
      exitCode: 1,
    });
  });

  test("rejects an unknown format", async () => {
    expect(await err(["search", "-q", "java", "--format", "xml"])).toEqual({
      code: "INVALID_FORMAT",
      exitCode: 1,
    });
  });

  test("rejects page 0", async () => {
    expect(await err(["search", "-q", "java", "--page", "0"])).toEqual({
      code: "INVALID_VALUE",
      exitCode: 1,
    });
  });

  test("rejects a non-numeric page", async () => {
    expect(await err(["search", "-q", "java", "--page", "two"])).toEqual({
      code: "INVALID_VALUE",
      exitCode: 1,
    });
  });

  test("rejects a negative limit", async () => {
    expect(await err(["search", "-q", "java", "--limit", "-3"])).toEqual({
      code: "INVALID_VALUE",
      exitCode: 1,
    });
  });

  test("rejects a leftover positional so an unquoted multi-word query fails", async () => {
    expect(await err(["search", "-q", "java", "developer"])).toEqual({
      code: "INVALID_VALUE",
      exitCode: 1,
    });
  });

  test("rejects a category flag, which the board does not support", async () => {
    // jobsbycategory.php ignores its cat parameter and returns the same
    // unfiltered list, so the portal does not expose categories at all.
    expect(await err(["search", "-c", "3"])).toEqual({ code: "UNKNOWN_FLAG", exitCode: 1 });
  });
});

describe("detail flag validation", () => {
  test("requires a job id", async () => {
    expect(await err(["detail"])).toEqual({ code: "MISSING_REQUIRED", exitCode: 1 });
  });

  test("rejects the table format, which detail does not support", async () => {
    expect(await err(["detail", "294233", "--format", "table"])).toEqual({
      code: "INVALID_FORMAT",
      exitCode: 1,
    });
  });

  test("rejects input with no job id before making a request", async () => {
    expect(await err(["detail", "not-a-job"])).toEqual({ code: "INVALID_ID", exitCode: 1 });
  });

  test("rejects a second job id", async () => {
    expect(await err(["detail", "123", "456"])).toEqual({ code: "INVALID_VALUE", exitCode: 1 });
  });
});
