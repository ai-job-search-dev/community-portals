import "./no-network";
import { describe, expect, test } from "bun:test";
import { runWithFixtures } from "./helpers";
import { publishedFrom } from "../src/helpers";

describe("search against the saved feed response", () => {
  test("builds the feed request from every filter", async () => {
    const { result, requests } = await runWithFixtures([
      "search", "-q", "data analyst", "-l", "Plymouth", "--distance", "20", "--jobage", "7",
      "--band", "8a", "--staff-group", "admin", "--contract", "fixed-term", "--pattern", "part-time",
      "--sort", "closing", "--page", "2",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(requests).toHaveLength(1);
    const p = requests[0].searchParams;
    expect(requests[0].pathname).toBe("/api/v1/search_xml");
    expect(p.get("keyword")).toBe("data analyst");
    expect(p.get("location")).toBe("Plymouth");
    expect(p.get("distance")).toBe("20");
    expect(p.get("publishedFrom")).toBe(publishedFrom(7));
    expect(p.get("payBandFilter")).toBe("BAND_8A");
    expect(p.get("staffGroup")).toBe("ADMINISTRATIVE_AND_CLERICAL");
    expect(p.get("contractType")).toBe("Fixed-Term");
    expect(p.get("workingPattern")).toBe("part-time");
    expect(p.get("sort")).toBe("closingDate");
    expect(p.get("page")).toBe("2");
    expect(p.get("limit")).toBe("20");
    const out = JSON.parse(result.stdout);
    expect(out.meta).toEqual({ count: 3, page: 2, total: 34, totalPages: 12 });
  });

  test("defaults: newest first, page 1, no optional filters", async () => {
    const { requests } = await runWithFixtures(["search", "-q", "porter"]);
    const p = requests[0].searchParams;
    expect(p.get("sort")).toBe("publicationDateDesc");
    expect(p.get("page")).toBe("1");
    for (const k of ["location", "distance", "publishedFrom", "payBandFilter", "staffGroup", "contractType", "workingPattern"]) {
      expect(p.has(k)).toBe(false);
    }
  });

  test("json results carry the contract fields", async () => {
    const { result } = await runWithFixtures(["search", "-q", "admin"]);
    const out = JSON.parse(result.stdout);
    expect(out.results[0].id).toBe("C9201-26-00134");
    expect(out.results[0].url).toBe("https://www.jobs.nhs.uk/candidate/jobadvert/C9201-26-00134");
    for (const r of out.results) {
      for (const k of ["id", "title", "company", "location", "date", "url"]) expect(k in r).toBe(true);
    }
  });

  test("--limit caps the emitted results client-side", async () => {
    const { result, requests } = await runWithFixtures(["search", "-q", "admin", "-n", "1"]);
    expect(requests[0].searchParams.get("limit")).toBe("20");
    expect(JSON.parse(result.stdout).results).toHaveLength(1);
  });

  test("table and plain formats", async () => {
    const table = (await runWithFixtures(["search", "-q", "admin", "--format", "table"])).result;
    expect(table.stdout.split("\n")[0]).toMatch(/^ID\s+TITLE\s+EMPLOYER/);
    expect(table.stdout).toContain("C9201-26-00134");
    const plain = (await runWithFixtures(["search", "-q", "admin", "--format", "plain"])).result;
    expect(plain.stdout).toContain("id: C9201-26-00134");
    expect(plain.stdout).toContain("closes 2026-12-29");
  });

  test("the table shows an ID longer than its column in full", async () => {
    const id = "ABCDE-2026-PTA-123456789X";
    const searchXml = `<nhsJobs><vacancyDetails><reference>${id}</reference><title>Porter</title></vacancyDetails><totalResults>1</totalResults></nhsJobs>`;
    const { result } = await runWithFixtures(["search", "-q", "porter", "--format", "table"], { searchXml });
    expect(result.stdout).toContain(id);
  });

  test("a failing board reports SEARCH_FAILED on stderr", async () => {
    const { result } = await runWithFixtures(["search", "-q", "admin"], { status: 403 });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(JSON.parse(result.stderr).code).toBe("SEARCH_FAILED");
  });
});

describe("detail against the saved advert page", () => {
  test("json", async () => {
    const { result, requests } = await runWithFixtures(["detail", "C9201-26-00134"]);
    expect(result.exitCode).toBe(0);
    expect(requests[0].pathname).toBe("/candidate/jobadvert/C9201-26-00134");
    const job = JSON.parse(result.stdout);
    expect(job.band).toBe("Band 2");
    expect(job.applyState).toBe("open");
  });

  test("a beta.jobs.nhs.uk link from the feed is fetched from www", async () => {
    const { result, requests } = await runWithFixtures([
      "detail", "https://beta.jobs.nhs.uk/candidate/jobadvert/C9201-26-00134", "--format", "plain",
    ]);
    expect(result.exitCode).toBe(0);
    expect(requests[0].pathname).toBe("/candidate/jobadvert/C9201-26-00134");
    expect(result.stdout).toContain("Band: Band 2");
    expect(result.stdout).toContain("Status: OPEN");
  });

  test("plain output has no blank line where a Details field is missing", async () => {
    const advertHtml = '<html><body><h1 id="heading">Porter</h1><h3>Band</h3><p>Band 2</p><h3>Working pattern</h3><p>Full time</p></body></html>';
    const { result } = await runWithFixtures(["detail", "C9201-26-00134", "--format", "plain"], { advertHtml });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Band: Band 2\nWorking pattern: Full time\n");
  });

  test("a 404 reports NOT_FOUND", async () => {
    const { result } = await runWithFixtures(["detail", "C9201-26-00134"], { status: 404 });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr).code).toBe("NOT_FOUND");
  });

  for (const blank of ["&nbsp;", "&#8203;", "&#8203; &#8203;"]) {
    test(`a blank advert heading (${blank}) is a parse failure`, async () => {
      const { result } = await runWithFixtures(["detail", "C9201-26-00134"], { advertHtml: `<html><body><h1 id="heading">${blank}</h1></body></html>` });
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stderr).code).toBe("PARSE_FAILED");
    });
  }

  test("a page without an advert heading is a parse failure", async () => {
    const { result } = await runWithFixtures(["detail", "C9201-26-00134"], { advertHtml: "<html><body><main>Search results</main></body></html>" });
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stderr).code).toBe("PARSE_FAILED");
  });
});
