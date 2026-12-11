import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  clean,
  locationToCityIds,
  parseJobCards,
  parseJobDetail,
  parsePageCount,
  relativeAgeToDays,
  stripInvisible,
  visibleHtml,
} from "../src/helpers.ts";
import { normalizeId } from "../src/commands/detail.ts";

// Fixtures are synthetic: Kariyer.net markup structure (captured 2026-12-03) with
// invented companies, titles, ids and text. See fixtures/README.md.
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");
const NOW = new Date("2026-12-03T12:00:00Z");

test("search cards parse from the results-page markup", () => {
  const cards = parseJobCards(fixture("search-synthetic.html"), NOW);
  expect(cards.length).toBe(4);
  expect(cards[0]).toEqual({
    id: "1000001",
    title: "Veri Mühendisliği Stajyeri - (Uzun Dönem )",
    company: "Örnek Veri A.Ş.",
    location: "İstanbul(Asya)",
    date: "2026-12-03",
    age: "5 saat",
    ageDays: 0,
    workModel: "İş Yerinde",
    workType: "Tam zamanlı",
    sponsored: true,
    url: "https://www.kariyer.net/is-ilani/ornek-veri-a-s-veri-muhendisligi-stajyeri-uzun-donem-1000001",
  });
  expect(cards[1].workModel).toBe("Hibrit");
  expect(cards[3].id).toBe("1000004");
  expect(cards[3].sponsored).toBe(false);
  expect(cards[3].date).toBe("2026-12-02");
});

test("every card carries the contract fields, null rather than missing", () => {
  for (const c of parseJobCards(fixture("search-synthetic.html"), NOW)) {
    for (const k of ["id", "title", "company", "location", "date", "url"]) expect(k in c).toBe(true);
  }
});

test("a malformed card does not break the others, and duplicates collapse", () => {
  const html = fixture("search-synthetic.html");
  const first = html.indexOf('<div data-test="ad-card"');
  const broken = html.slice(0, first) + '<div data-test="ad-card" time="1 gün"><a>no link</a></div>' + html.slice(first);
  const cards = parseJobCards(broken + html, NOW);
  expect(cards.length).toBe(4);
});

test("pagination count comes from the cp links", () => {
  expect(parsePageCount(fixture("search-synthetic.html"))).toBe(5);
  expect(parsePageCount("<html></html>")).toBeNull();
});

test("detail page parses title, company, dates and description boundaries", () => {
  const job = parseJobDetail(fixture("detail-synthetic.html"), "1000005", "https://www.kariyer.net/is-ilani/x-1000005");
  expect(job.title).toBe("Veri Mühendisi");
  expect(job.company).toBe("Örnek Veri A.Ş.");
  expect(job.location).toBe("İstanbul(Asya)");
  expect(job.date).toBe("30.11.2026");
  expect(job.closingDate).toBe("29.12.2026");
  expect(job.isActive).toBe(true);
  expect(job.features).toContain("Tam Zamanlı");
  expect(job.criteria).toContain("0 - 1 yıl arası");
  expect(job.benefits).toEqual(["Servis", "Yemekhane"]);
  expect(job.applicationCount).toBe("42 başvuru");
  expect(job.description).toContain("Görev ve Sorumluluklar");
  expect(job.description).toContain("\n- ETL süreçlerini geliştirmek ve izlemek,\n- SQL sorgularını optimize etmek,");
  expect(job.description).not.toContain("<");
  expect(job.description).not.toContain("gizli metin");
  expect(job.title).not.toContain("ios_share");
});

test("relative ages map to days", () => {
  expect(relativeAgeToDays("5 saat")).toBe(0);
  expect(relativeAgeToDays("3 gün")).toBe(3);
  expect(relativeAgeToDays("2 hafta")).toBe(14);
  expect(relativeAgeToDays("Bugün")).toBe(0);
  expect(relativeAgeToDays("Dün")).toBe(1);
  expect(relativeAgeToDays("bilinmiyor")).toBeNull();
  expect(relativeAgeToDays(null)).toBeNull();
});

test("locations resolve to Kariyer.net city ids", () => {
  expect(locationToCityIds("istanbul")).toBe("34,82");
  expect(locationToCityIds("İstanbul")).toBe("34,82");
  expect(locationToCityIds("istanbul-anadolu")).toBe("82");
  expect(locationToCityIds("İzmir, Ankara")).toBe("35,6");
  expect(locationToCityIds("34,82")).toBe("34,82");
  expect(locationToCityIds("Atlantis")).toBeNull();
});

test("detail ids: ids, slugs and kariyer.net URLs only", () => {
  expect(normalizeId("1000005")).toBe("1000005");
  expect(normalizeId("https://www.kariyer.net/is-ilani/ornek-veri-muhendisi-1000005")).toBe("1000005");
  expect(normalizeId("kariyer.net/is-ilani/ornek-veri-muhendisi-1000005")).toBe("1000005");
  expect(normalizeId("ornek-veri-muhendisi-1000005")).toBe("1000005");
  expect(normalizeId("https://boards.greenhouse.io/acme/jobs/1000005")).toBeNull();
  expect(normalizeId("https://kariyer.net.evil.io/is-ilani/x-1000005")).toBeNull();
  expect(normalizeId("https://kariyer.net@evil.io/is-ilani/x-1000005")).toBeNull();
});

test("hidden markup and invisible characters never reach output", () => {
  expect(visibleHtml('a<span style="display:none">secret</span>b<!-- c -->')).toBe("ab");
  expect(stripInvisible({ t: "a​b‮c\u{E0041}" })).toEqual({ t: "abc" });
});

test("clean decodes each entity once, so double-escaped text stays literal", () => {
  expect(clean("<p>&#38;amp; &#x26;amp; &amp;lt;b&amp;gt;</p>")).toBe("&amp; &amp; &lt;b&gt;");
});
