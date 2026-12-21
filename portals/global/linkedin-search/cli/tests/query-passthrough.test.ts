import { describe, expect, test } from "bun:test";
import { runSearchFixture } from "./helpers";

// SKILL.md's `Query syntax:` line tells /scrape whether to quote a multi-word term,
// and checking that claim means comparing bare and quoted searches. Both only mean
// something if the CLI sends the query to LinkedIn exactly as typed, so pin that
// here: quotes and OR reach the `keywords` parameter untouched.
const LOCATION = "Dubai, United Arab Emirates";

describe("--query passthrough", () => {
  for (const query of ['"product manager"', '"manager product"', "product OR manager"]) {
    test(`sends ${query} to LinkedIn unchanged`, async () => {
      const { result, requests } = await runSearchFixture(["search", "-l", LOCATION, "-q", query]);
      expect(result.exitCode).toBe(0);
      expect(requests).toHaveLength(1);
      expect(requests[0].searchParams.get("keywords")).toBe(query);
    });
  }
});
