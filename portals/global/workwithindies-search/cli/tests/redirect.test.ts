import { afterEach, describe, expect, test } from "bun:test";
import { textFetch } from "../src/helpers";

// The CLI reads only the board's feed and never its HTML pages, so no redirect
// is followed: the feed answers 200 directly (checked 2026-12-09), and a moved
// feed should fail loudly rather than land anywhere else.
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function stubRedirects(hops: Record<string, string | null>): string[] {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    seen.push(url);
    const to = hops[url];
    if (to === undefined) return new Response("<rss/>", { status: 200 });
    return new Response("", { status: 301, headers: to ? { Location: to } : {} });
  }) as unknown as typeof fetch;
  return seen;
}

describe("textFetch redirects", () => {
  test.each([
    ["a path on the board's own host", "/careers/feed.xml"],
    ["an HTML page on the board's own host", "https://www.workwithindies.com/careers"],
    ["another host", "https://evil.example.com/feed"],
    ["no location", null],
  ])("refuses a redirect to %s without requesting it", async (_name, to) => {
    const seen = stubRedirects({ "https://www.workwithindies.com/careers/rss.xml": to });
    await expect(textFetch("https://www.workwithindies.com/careers/rss.xml")).rejects.toThrow(/not followed/);
    expect(seen).toHaveLength(1);
  });
});
