import "./no-network";
import { describe, expect, test } from "bun:test";
import { buildSearchUrl, cleanText, parseJobCards } from "../src/helpers";
import { fixture } from "./helpers";

describe("parseJobCards", () => {
  test("reads id, title, company, deadline and posting date from a saved result page", async () => {
    const cards = parseJobCards(await fixture("search-results.html"));

    expect(cards.length).toBeGreaterThanOrEqual(2);
    for (const card of cards) {
      expect(card.id).toMatch(/^\d+$/);
      expect(card.title.length).toBeGreaterThan(0);
      expect(card.url).toBe(`https://bdjobstoday.com/job_details.php?id=${card.id}`);
      // The board posts national circulars, so there is no per-posting location.
      expect(card.location).toBeNull();
    }

    const first = cards[0];
    expect(first.title).toBe("Technician QC/Quality Controller (QC)");
    expect(first.company).toBe("GLOBAL PLATINUM INDUSTRY CO. LTD");
    expect(first.deadline).toBe("12 Dec, 2026");
    expect(first.date).toBe("26 Nov, 2026");
  });

  test("de-duplicates a job id that appears twice on one page", () => {
    const row = `<a href="job_details.php?id=42">Engineer</a>`;
    const cards = parseJobCards(`${row}${row}`);
    expect(cards).toHaveLength(1);
  });

  test("returns nothing for a page with no postings", () => {
    expect(parseJobCards("<html><body>No Active job found in your search word (java)</body></html>")).toEqual([]);
  });

  test("skips an anchor with no title text", () => {
    const cards = parseJobCards(`<a href="job_details.php?id=7">   </a>`);
    expect(cards).toEqual([]);
  });
});

describe("URL builders", () => {
  test("search URL carries the query and omits page 1", () => {
    expect(buildSearchUrl("programmer", 1)).toBe("https://bdjobstoday.com/search.php?q=programmer");
    expect(buildSearchUrl("programmer", 3)).toBe("https://bdjobstoday.com/search.php?q=programmer&page=3");
  });

  test("search URL encodes a query with spaces and punctuation", () => {
    expect(buildSearchUrl("quality controller", 1)).toBe(
      "https://bdjobstoday.com/search.php?q=quality+controller",
    );
    expect(buildSearchUrl("c++ & java", 1)).toBe(
      "https://bdjobstoday.com/search.php?q=c%2B%2B+%26+java",
    );
  });
});

describe("cleanText", () => {
  test("decodes entities and collapses whitespace", () => {
    expect(cleanText("  A &amp; B&nbsp;&#39;s  <b>role</b> ")).toBe("A & B 's role");
  });

  test("decodes a numeric character reference outside the BMP", () => {
    expect(cleanText("&#x1F600;")).toBe("\u{1F600}");
  });

  test("decodes common punctuation entities without decoding twice", () => {
    expect(cleanText("O&rsquo;Brien &ndash; lead")).toBe("O\u2019Brien \u2013 lead");
    expect(cleanText("&amp;lt;")).toBe("&lt;");
    expect(cleanText("&#38;lt;")).toBe("&lt;");
    expect(cleanText("&amp;lt;b&amp;gt; &#38;amp; &constructor;")).toBe("&lt;b&gt; &amp; &constructor;");
  });
});

describe("posting date", () => {
  test("normalizes entities and whitespace in the posting date", () => {
    const html = `<a href="job_details.php?id=5">Engineer</a> Posting: 26&nbsp;Nov,&nbsp;2026`;
    expect(parseJobCards(html)[0].date).toBe("26 Nov, 2026");
  });
});
