import { expect, test } from "bun:test";
import { searchResult } from "../src/commands/search";
import { toSummary } from "../src/helpers";

test("search exposes the scrape fields even without an external listing", () => {
  const id = "e75c4b4a-ff96-477c-908b-91fd6416fdfc";
  const summary = toSummary({
    id,
    publication: { startDate: "2026-10-14" },
    jobContent: {
      location: { city: "Genève", cantonCode: "GE" },
      company: { name: "Example" },
      jobDescriptions: [{ languageIsoCode: "en", title: "Engineer" }],
    },
  });
  expect(searchResult(summary)).toEqual({
    ...summary,
    location: "Genève, GE",
    date: "2026-10-14",
    url: `https://www.job-room.ch/job-search/${id}`,
  });
});

test("missing location and publication date stay unknown", () => {
  const summary = toSummary({ id: "123", createdTime: "2026-10-02T00:00:00Z" });
  const result = searchResult(summary);
  expect(result.location).toBeNull();
  expect(result.date).toBeNull();
  expect(result.onlineSince).toBe("2026-10-02");
});

test("an empty publication date stays unknown", () => {
  const summary = toSummary({ id: "123", publication: { startDate: "" } });
  expect(searchResult(summary).date).toBeNull();
});
