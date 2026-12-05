import { expect, test } from "bun:test";
import { parseJSON, runCLI, runWithFixture } from "./helpers.ts";

interface SearchOut {
  meta: { count: number; page: number; pages: number | null };
  results: Array<{ id: string; title: string; url: string; ageDays: number | null }>;
}

test("search returns the fixture's cards as JSON, sending kw, ct and cp", async () => {
  const { result, requests } = await runWithFixture(
    ["search", "-q", "stajyer", "-l", "istanbul", "--page", "2"],
    "search-synthetic.html",
    /^\/is-ilanlari$/,
  );
  const out = parseJSON<SearchOut>(result);
  expect(out.meta.count).toBe(4);
  expect(out.meta.page).toBe(2);
  expect(out.meta.pages).toBe(5);
  expect(out.results[0].id).toBe("1000001");
  expect(out.results[0].title).toBe("Veri Mühendisliği Stajyeri - (Uzun Dönem )");
  expect(out.results[0].url).toContain("https://www.kariyer.net/is-ilani/");
  expect(requests.length).toBe(1);
  expect(requests[0].searchParams.get("kw")).toBe("stajyer");
  expect(requests[0].searchParams.get("ct")).toBe("34,82");
  expect(requests[0].searchParams.get("cp")).toBe("2");
});

test("search --jobage filters by card age client-side", async () => {
  const { result } = await runWithFixture(
    ["search", "-q", "stajyer", "--jobage", "1"],
    "search-synthetic.html",
    /^\/is-ilanlari$/,
  );
  const out = parseJSON<SearchOut>(result);
  expect(out.results.map((r) => r.id)).toEqual(["1000001", "1000002", "1000004"]);
});

test("search --limit and table format", async () => {
  const { result } = await runWithFixture(
    ["search", "-q", "stajyer", "--limit", "2", "--format", "table"],
    "search-synthetic.html",
    /^\/is-ilanlari$/,
  );
  expect(result.exitCode).toBe(0);
  const lines = result.stdout.split("\n");
  expect(lines[0]).toContain("TITLE");
  expect(lines.length).toBe(4);
});

test("detail resolves through /is-ilani/<id> and prints plain text", async () => {
  const { result, requests } = await runWithFixture(
    ["detail", "1000005", "--format", "plain"],
    "detail-synthetic.html",
    /^\/is-ilani\/1000005$/,
  );
  expect(result.exitCode).toBe(0);
  expect(result.stderr).toBe("");
  expect(requests.map((r) => r.pathname)).toEqual(["/is-ilani/1000005"]);
  expect(result.stdout).toContain("Veri Mühendisi");
  expect(result.stdout).toContain("Son başvuru: 29.12.2026");
  expect(result.stdout).toContain("URL: https://www.kariyer.net/is-ilani/ornek-veri-a-s-veri-muhendisi-1000005");
});

const errorCases: Array<[string, string[], string]> = [
  ["unknown flag", ["search", "-q", "x", "--bogus", "1"], "UNKNOWN_FLAG"],
  ["missing query", ["search"], "NO_QUERY"],
  ["bare query flag", ["search", "-q"], "NO_QUERY"],
  ["unknown location", ["search", "-q", "x", "-l", "Atlantis"], "BAD_LOCATION"],
  ["bad jobage", ["search", "-q", "x", "--jobage", "0.5"], "BAD_ARG"],
  ["bad format", ["search", "-q", "x", "--format", "xml"], "BAD_ARG"],
  ["detail without id", ["detail"], "NO_ID"],
  ["detail foreign host", ["detail", "https://evil.io/is-ilani/x-1000005"], "BAD_ID"],
  ["unknown command", ["frobnicate"], "BAD_CMD"],
];

for (const [name, args, code] of errorCases) {
  test(`error: ${name} exits 1 with a JSON error on stderr`, async () => {
    const result = await runCLI(args);
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    const err = JSON.parse(result.stderr);
    expect(err.code).toBe(code);
    expect(typeof err.error).toBe("string");
  });
}
