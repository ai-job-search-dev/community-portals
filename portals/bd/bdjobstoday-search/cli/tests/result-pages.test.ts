import "./no-network";
import { afterEach, expect, test } from "bun:test";
import { runDetail } from "../src/commands/detail";
import { runSearch } from "../src/commands/search";
import { fixture } from "./helpers";

const originalFetch = globalThis.fetch;
const originalWrite = process.stderr.write.bind(process.stderr);
const originalStdout = process.stdout.write.bind(process.stdout);
let stderr = "";
let stdout = "";

function mockFetch(body: string, status = 200): void {
  stderr = "";
  stdout = "";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderr += String(chunk);
    return true;
  }) as typeof process.stderr.write;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += String(chunk);
    return true;
  }) as typeof process.stdout.write;
  globalThis.fetch = (async () => new Response(body, { status })) as unknown as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.stderr.write = originalWrite;
  process.stdout.write = originalStdout;
});

test("runSearch accepts the known no-match page", async () => {
  mockFetch("<html><body>No Active job found in your search word (java)</body></html>");
  expect(await runSearch({ query: "java", page: 1, format: "plain" })).toBe(0);
});

test("runSearch fails when the page is neither results nor the no-match page", async () => {
  mockFetch("<html><body>Just a moment</body></html>");
  expect(await runSearch({ query: "java", page: 1, format: "json" })).toBe(1);
  expect(JSON.parse(stderr).code).toBe("SEARCH_FAILED");
});

test("runDetail returns NOT_FOUND for an inactive page", async () => {
  mockFetch("<html><body><h1>404</h1></body></html>");
  expect(await runDetail({ input: "1", format: "json" })).toBe(1);
  expect(JSON.parse(stderr)).toEqual({ error: "Job 1 not found", code: "NOT_FOUND" });
});

test("runDetail returns NOT_FOUND when the title slot is the next field label", async () => {
  mockFetch(
    "<div>Position :</div><div>&nbsp;</div><div>No. of Vacancies:</div><div>Source:</div>",
  );
  expect(await runDetail({ input: "1", format: "json" })).toBe(1);
  expect(JSON.parse(stderr).code).toBe("NOT_FOUND");
});

test("runDetail renders a captured posting", async () => {
  mockFetch(await fixture("detail.html"));
  expect(await runDetail({ input: "294233", format: "json" })).toBe(0);
  expect(JSON.parse(stdout).title).toBe("Technician QC/Quality Controller (QC)");
});
