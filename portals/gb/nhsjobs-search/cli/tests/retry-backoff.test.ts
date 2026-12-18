import "./no-network";
import { afterEach, describe, expect, test } from "bun:test";
import { assertBoardUrl, boardFetch, retryTiming } from "../src/helpers";

// Backoff is pinned offline: a stubbed fetch counts attempts and the retry
// sleep is swapped for one that records the delay and returns at once, so
// the 500 ms -> 8 s schedule never runs in real time.

const originalFetch = globalThis.fetch;
const originalSleep = retryTiming.sleep;
const URL_OK = "https://www.jobs.nhs.uk/api/v1/search_xml?keyword=x";

afterEach(() => {
  globalThis.fetch = originalFetch;
  retryTiming.sleep = originalSleep;
});

function stub(responses: Array<() => Response>) {
  const state = { calls: 0, delays: [] as number[] };
  retryTiming.sleep = async (ms: number) => {
    state.delays.push(ms);
  };
  globalThis.fetch = (async () => {
    const i = Math.min(state.calls, responses.length - 1);
    state.calls++;
    return responses[i]();
  }) as unknown as typeof fetch;
  return state;
}

describe("boardFetch", () => {
  test("retries a 429 then succeeds", async () => {
    const s = stub([() => new Response("", { status: 429 }), () => new Response("<ok/>")]);
    expect(await boardFetch(URL_OK, "application/xml")).toBe("<ok/>");
    expect(s.calls).toBe(2);
  });

  test("honours Retry-After seconds", async () => {
    const s = stub([() => new Response("", { status: 503, headers: { "Retry-After": "3" } }), () => new Response("ok")]);
    await boardFetch(URL_OK, "application/xml");
    expect(s.delays).toEqual([3000]);
  });

  test("backs off exponentially with jitter", async () => {
    const s = stub([() => new Response("", { status: 500 })]);
    await expect(boardFetch(URL_OK, "application/xml")).rejects.toThrow(/500/);
    expect(s.calls).toBe(7);
    expect(s.delays).toHaveLength(6);
    s.delays.forEach((d, i) => {
      const base = Math.min(500 * 2 ** i, 8000);
      expect(d).toBeGreaterThanOrEqual(base);
      expect(d).toBeLessThan(base + 500);
    });
  });

  test("404 returns an empty string without retrying", async () => {
    const s = stub([() => new Response("", { status: 404 })]);
    expect(await boardFetch(URL_OK, "application/xml")).toBe("");
    expect(s.calls).toBe(1);
  });

  test("other errors throw without retrying", async () => {
    const s = stub([() => new Response("", { status: 403, statusText: "Forbidden" })]);
    await expect(boardFetch(URL_OK, "application/xml")).rejects.toThrow(/403/);
    expect(s.calls).toBe(1);
  });

  test("only the declared board is ever contacted", async () => {
    const s = stub([() => new Response("ok")]);
    await expect(boardFetch("https://example.com/x", "text/html")).rejects.toThrow(/refusing/);
    expect(s.calls).toBe(0);
    expect(() => assertBoardUrl("https://beta.jobs.nhs.uk/x")).toThrow();
    expect(() => assertBoardUrl("http://www.jobs.nhs.uk/x")).toThrow();
    expect(() => assertBoardUrl("https://example.com/x")).toThrow();
    expect(() => assertBoardUrl(URL_OK)).not.toThrow();
  });
});
