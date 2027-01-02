import { describe, expect, test } from "bun:test";
import { parsedStderr, runCLI } from "./helpers";

async function expectError(args: string[], code: string, match?: RegExp) {
  const r = await runCLI(args);
  expect(r.exitCode).toBe(1);
  expect(r.stdout).toBe("");
  const err = parsedStderr(r.stderr);
  expect(err.code).toBe(code);
  if (match) expect(err.error).toMatch(match);
}

describe("flags are never silently ignored", () => {
  test("unknown long flag", () => expectError(["search", "-q", "nurse", "--remote", "remote"], "UNKNOWN_FLAG", /remote/));
  test("unknown short flag", () => expectError(["search", "-q", "nurse", "-x", "1"], "UNKNOWN_FLAG", /--x/));
  test("--flag=value syntax is not a known flag", () => expectError(["search", "--query=nurse"], "UNKNOWN_FLAG"));
  test("unknown flag on detail", () => expectError(["detail", "C9201-26-00134", "--limit", "1"], "UNKNOWN_FLAG"));
  test("repeated flag", () => expectError(["search", "--band", "5", "--band", "6"], "BAD_ARG", /more than once/));
  test("repeated flag through its alias", () => expectError(["search", "-q", "a", "--query", "b"], "BAD_ARG", /more than once/));
  test("value-less --query", () => expectError(["search", "--query"], "BAD_ARG", /query/));
  test("empty --location", () => expectError(["search", "-l", "  "], "BAD_ARG", /location/));
  test("stray positional on search", () => expectError(["search", "nurse"], "BAD_ARG", /--query/));
  test("unknown command", () => expectError(["list"], "BAD_CMD"));
  test("an inherited property is not a command", () => expectError(["__proto__"], "BAD_CMD"));
  test("a malformed escape in a detail URL", () =>
    expectError(["detail", "https://www.jobs.nhs.uk/candidate/jobadvert/%E0%A4%A"], "BAD_ID"));
});

describe("numeric flags", () => {
  for (const name of ["page", "limit", "jobage", "distance"]) {
    test(`--${name} rejects a fraction`, () =>
      expectError(["search", "-l", "Leeds", `--${name}`, "1.5"], "BAD_ARG", new RegExp(name)));
    test(`--${name} rejects zero`, () =>
      expectError(["search", "-l", "Leeds", `--${name}`, "0"], "BAD_ARG", new RegExp(name)));
  }
  test("--limit above the page size", () => expectError(["search", "--limit", "21"], "BAD_ARG", /limit/));
  test("--distance needs --location", () => expectError(["search", "--distance", "10"], "BAD_ARG", /--location/));
  test("a negative number is a bad value, not a flag", () => expectError(["search", "--page", "-2"], "BAD_ARG", /page/));
});

describe("enum flags", () => {
  test("--band", () => expectError(["search", "--band", "10"], "BAD_ARG", /band/));
  test("--staff-group", () => expectError(["search", "--staff-group", "admins"], "BAD_ARG", /staff-group/));
  test("--contract", () => expectError(["search", "--contract", "temp"], "BAD_ARG", /contract/));
  test("--pattern", () => expectError(["search", "--pattern", "nights"], "BAD_ARG", /pattern/));
  test("--sort", () => expectError(["search", "--sort", "oldest"], "BAD_ARG", /sort/));
  test("--sort distance needs --location", () => expectError(["search", "--sort", "distance"], "BAD_ARG", /--location/));
  test("--format on search", () => expectError(["search", "--format", "csv"], "BAD_ARG", /format/));
  test("--format table is not offered on detail", () => expectError(["detail", "C9201-26-00134", "--format", "table"], "BAD_ARG"));
});

describe("detail input", () => {
  test("missing reference", () => expectError(["detail"], "MISSING_REQUIRED"));
  test("two references", () => expectError(["detail", "A-123", "B-456"], "BAD_ARG"));
  test("a link on another host is refused", () =>
    expectError(["detail", "https://jobs.nhs.uk.example.com/candidate/jobadvert/C9201-26-00134"], "BAD_ID"));
  test("userinfo trick is refused", () =>
    expectError(["detail", "https://www.jobs.nhs.uk@evil.example/candidate/jobadvert/C9201-26-00134"], "BAD_ID"));
  test("a non-advert NHS path is refused", () =>
    expectError(["detail", "https://www.jobs.nhs.uk/candidate/search/results"], "BAD_ID"));
});

describe("help", () => {
  test("no command prints usage and exits 1", async () => {
    const r = await runCLI([]);
    expect(r.exitCode).toBe(1);
    expect(r.stdout).toContain("USAGE");
  });
  test("top-level --help exits 0", async () => {
    const r = await runCLI(["--help"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("USAGE");
  });
  test("search --help exits 0", async () => {
    const r = await runCLI(["search", "--help"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("--staff-group");
  });
});
