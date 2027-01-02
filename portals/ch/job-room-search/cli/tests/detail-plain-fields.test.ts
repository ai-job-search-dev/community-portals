import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { runDetail } from "../src/commands/detail";

// The freshness fields reached JSON only before these lines existed. They are
// the fields a reader needs to judge a posting's real public age, so plain
// output carries them too.

const BASE = {
  id: "e75c4b4a-ff96-477c-908b-91fd6416fdfc",
  createdTime: "2026-10-20T08:00:00Z",
  status: "PUBLISHED_PUBLIC",
  publication: { startDate: "2026-11-01", endDate: "2026-12-15" },
  jobContent: {
    location: { city: "Genève", cantonCode: "GE" },
    employment: { workloadPercentageMin: "100", workloadPercentageMax: "100", permanent: true, workForms: [] },
    company: { name: "ACME" },
    jobDescriptions: [{ languageIsoCode: "fr", title: "Ingénieur", description: "Desc." }],
  },
};

let written: string[] = [];
let originalWrite: typeof process.stdout.write;
let originalFetch: typeof globalThis.fetch;

function stubFetch(payload: unknown): void {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof globalThis.fetch;
}

beforeEach(() => {
  written = [];
  originalWrite = process.stdout.write;
  originalFetch = globalThis.fetch;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    written.push(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk));
    return true;
  }) as typeof process.stdout.write;
});

afterEach(() => {
  process.stdout.write = originalWrite;
  globalThis.fetch = originalFetch;
});

const out = () => written.join("");

describe("detail --format plain carries the freshness fields", () => {
  test("an obligation ad prints the window end alongside Online since", async () => {
    stubFetch({ ...BASE, reportingObligation: true, reportingObligationEndDate: "2026-10-27" });

    expect(await runDetail({ id: BASE.id, format: "plain" })).toBe(0);
    expect(out()).toContain("Online since: 2026-10-20");
    expect(out()).toContain(
      "Job registration requirement (Stellenmeldepflicht): yes, RAV-only window end date 2026-10-27",
    );
    expect(out()).toContain("Publication window opens: 2026-11-01");
    expect(out()).toContain("Applications close: 2026-12-15");
  });

  test("an obligation ad with no end date says yes without inventing one", async () => {
    stubFetch({ ...BASE, reportingObligation: true, reportingObligationEndDate: null });

    expect(await runDetail({ id: BASE.id, format: "plain" })).toBe(0);
    expect(out()).toContain("Job registration requirement (Stellenmeldepflicht): yes");
    expect(out()).not.toContain("RAV-only window end date");
  });

  test("reportingObligation false renders as no rather than vanishing", async () => {
    stubFetch({ ...BASE, reportingObligation: false, reportingObligationEndDate: null });

    expect(await runDetail({ id: BASE.id, format: "plain" })).toBe(0);
    expect(out()).toContain("Job registration requirement (Stellenmeldepflicht): no");
  });

  test("an unknown obligation flag omits the line entirely", async () => {
    stubFetch({ ...BASE });

    expect(await runDetail({ id: BASE.id, format: "plain" })).toBe(0);
    expect(out()).not.toContain("Stellenmeldepflicht");
  });

  test("a missing publication window omits those lines", async () => {
    stubFetch({ ...BASE, publication: {}, reportingObligation: false });

    expect(await runDetail({ id: BASE.id, format: "plain" })).toBe(0);
    expect(out()).not.toContain("Publication window opens:");
    expect(out()).not.toContain("Applications close:");
  });
});
