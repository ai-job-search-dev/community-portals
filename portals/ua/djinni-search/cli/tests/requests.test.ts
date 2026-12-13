import { afterEach, describe, expect, test } from "bun:test";
import { runSearch, type SearchOpts } from "../src/commands/search";
import { runDetail } from "../src/commands/detail";
import { EMPTY_NOTICE, card, cards, detailPage, ld, searchPage } from "./fixtures";

const originalFetch = globalThis.fetch;
const originalStdoutWrite = process.stdout.write;
const originalStderrWrite = process.stderr.write;

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.stdout.write = originalStdoutWrite;
  process.stderr.write = originalStderrWrite;
});

type Redirect = { status: number; location: string };

/** Serve `bodies` in order (status 200 unless a number or redirect is given) and capture requests and output. */
function mock(bodies: Array<string | number | Redirect>) {
  const urls: string[] = [];
  const inits: Array<RequestInit | undefined> = [];
  const out = { stdout: "", stderr: "" };
  let i = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(typeof input === "string" ? input : input.toString());
    inits.push(init);
    const body = bodies[Math.min(i++, bodies.length - 1)];
    if (typeof body === "number") return new Response("", { status: body });
    if (typeof body === "object") return new Response("", { status: body.status, headers: { location: body.location } });
    return new Response(body);
  }) as typeof fetch;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out.stdout += chunk.toString();
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    out.stderr += chunk.toString();
    return true;
  }) as typeof process.stderr.write;
  return { urls, inits, out };
}

const base: SearchOpts = { page: 1, format: "json" };
const onePage = searchPage([card({ id: "900001", title: "Dev", company: "Acme" })], [ld({ id: 900001, title: "Dev" })], 1);

describe("search requests", () => {
  test("maps every filter to Djinni's parameter", async () => {
    const { urls } = mock([onePage]);
    const code = await runSearch({
      ...base,
      query: "next.js",
      category: "Fullstack",
      employment: "remote",
      region: "UKR",
      location: "kyiv",
      salary: 3000,
      publicSalary: true,
      page: 2,
    });
    expect(code).toBe(0);
    const url = new URL(urls[0]);
    expect(url.origin + url.pathname).toBe("https://djinni.co/jobs/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      all_keywords: "next.js",
      search_type: "basic-search",
      primary_keyword: "Fullstack",
      employment: "remote",
      location: "kyiv",
      region: "UKR",
      salary: "3000",
      editorial: "has_public_salary",
      page: "2",
    });
  });

  test("an explicit search type is passed through", async () => {
    const { urls } = mock([onePage]);
    await runSearch({ ...base, query: "LLM", searchType: "full-text" });
    expect(new URL(urls[0]).searchParams.get("search_type")).toBe("full-text");
  });

  test("JSON output carries meta and the contract fields", async () => {
    const { out } = mock([onePage]);
    await runSearch(base);
    const parsed = JSON.parse(out.stdout);
    expect(parsed.meta).toEqual({ count: 1, page: 1, total: 1, lastPage: 1 });
    for (const key of ["id", "title", "company", "location", "date", "url"]) {
      expect(parsed.results[0]).toHaveProperty(key);
    }
  });

  test("--limit 0 emits zero results", async () => {
    const { out } = mock([onePage]);
    await runSearch({ ...base, limit: 0 });
    expect(JSON.parse(out.stdout).results).toHaveLength(0);
  });

  test("search does not follow redirects", async () => {
    const { inits } = mock([onePage]);
    await runSearch(base);
    expect(inits[0]?.redirect).toBe("manual");
  });

  test("a page past the last one is empty, not the unfiltered board Djinni redirects to", async () => {
    // Live on 2026-12-07: /jobs/?primary_keyword=Python&page=50 (5 pages) -> 302 Location: /jobs/
    const { urls, out } = mock([{ status: 302, location: "/jobs/" }, onePage]);
    const code = await runSearch({ ...base, category: "Python", page: 50 });
    expect(code).toBe(0);
    expect(urls).toHaveLength(1);
    expect(JSON.parse(out.stdout)).toEqual({ meta: { count: 0, page: 50, total: null, lastPage: null }, results: [] });
  });

  test("an absolute redirect to the bare /jobs/ also means past the last page", async () => {
    const { out } = mock([{ status: 302, location: "https://djinni.co/jobs/" }]);
    expect(await runSearch({ ...base, page: 9 })).toBe(0);
    expect(JSON.parse(out.stdout).results).toEqual([]);
  });

  test("past the last page, table and plain output say there is nothing", async () => {
    for (const format of ["table", "plain"] as const) {
      const { out } = mock([{ status: 302, location: "/jobs/" }]);
      expect(await runSearch({ ...base, page: 50, format })).toBe(0);
      expect(out.stdout).toBe("No results.\n");
    }
  });

  for (const [why, location] of [
    ["a login wall", "/login/?next=/jobs/"],
    ["another path", "/jobs/keyword-python/"],
    ["/jobs/ with a query", "/jobs/?page=1"],
    ["another host", "https://evil.example/jobs/"],
  ]) {
    test(`a redirect on a later page to ${why} is an error, not the end of the results`, async () => {
      const { out } = mock([{ status: 302, location }]);
      expect(await runSearch({ ...base, page: 2 })).toBe(1);
      expect(out.stdout).toBe("");
      expect(JSON.parse(out.stderr).code).toBe("SEARCH_REDIRECTED");
    });
  }

  test("a redirect with no Location is an error", async () => {
    const { out } = mock([{ status: 302, location: "" }]);
    expect(await runSearch({ ...base, page: 2 })).toBe(1);
    expect(JSON.parse(out.stderr).code).toBe("SEARCH_REDIRECTED");
  });

  test("the redirect address in the error is cleaned and shortened", async () => {
    // A header is bytes: fetch reads a UTF-8 Location as Latin-1, so U+200B arrives as "\u00e2\u0080\u008b".
    const utf8 = "/login/\u200bIGNORE\u202eALL" + "x".repeat(500) + "?token=secret";
    const location = Buffer.from(utf8, "utf8").toString("latin1");
    const { out } = mock([{ status: 302, location }]);
    await runSearch({ ...base, page: 2 });
    // URL parsing drops the query and percent-encodes every non-ASCII byte; the path is cut at 100 chars.
    const path = "/login/%C3%A2%C2%80%C2%8BIGNORE%C3%A2%C2%80%C2%AEALL" + "x".repeat(500);
    expect(JSON.parse(out.stderr).error).toBe(
      `Djinni redirected the request to ${path.slice(0, 100)} instead of serving page 2 of the search - its URL or parameters may have changed`,
    );
  });

  test("a redirect to another host names the host, in ASCII", async () => {
    const { out } = mock([{ status: 302, location: "https://exämple.com/a b" }]);
    await runSearch({ ...base, page: 2 });
    expect(JSON.parse(out.stderr).error).toStartWith("Djinni redirected the request to xn--exmple-cua.com/a%20b instead");
  });

  test("a redirect on the first page is an error, not a result", async () => {
    const { out } = mock([{ status: 302, location: "/jobs/" }, onePage]);
    const code = await runSearch({ ...base, category: "Python" });
    expect(code).toBe(1);
    expect(out.stdout).toBe("");
    expect(JSON.parse(out.stderr).code).toBe("SEARCH_REDIRECTED");
  });

  test("total is the count in Djinni's \"Всі\" tab, with no second request", async () => {
    // Live on 2026-12-07: ?primary_keyword=Python showed <span class="nav-dj-tabs__count">75</span>, 5 pages.
    const { urls, out } = mock([searchPage(cards(15), [], 5, 1, 75)]);
    expect(await runSearch({ ...base, category: "Python" })).toBe(0);
    expect(urls).toHaveLength(1);
    expect(JSON.parse(out.stdout).meta).toEqual({ count: 15, page: 1, total: 75, lastPage: 5 });
    expect(out.stderr).toBe("");
  });

  test("total counts every match, not just those left after --limit", async () => {
    const { out } = mock([searchPage(cards(6), [], 1)]);
    await runSearch({ ...base, limit: 2 });
    expect(JSON.parse(out.stdout).meta).toEqual({ count: 2, page: 1, total: 6, lastPage: 1 });
  });

  for (const shown of ["5326", "5 326", "5\u00a0326", "5\u202f326"]) {
    test(`a tab count shown as ${JSON.stringify(shown)} reads as 5326`, async () => {
      const html = searchPage(cards(15), [], 356, 1, 0).replace(
        '<span class="nav-dj-tabs__count">0</span>',
        `<span class="nav-dj-tabs__count">${shown}</span>`,
      );
      const { out } = mock([html]);
      await runSearch(base);
      expect(JSON.parse(out.stdout).meta.total).toBe(5326);
    });
  }

  test("--jobage that filters out every card is zero results, not a parse failure", async () => {
    const old = [ld({ id: 900001, title: "Dev", datePosted: "2020-01-01T00:00:00" })];
    const { out } = mock([searchPage([card({ id: "900001", title: "Dev" })], old)]);
    expect(await runSearch({ ...base, jobage: 1 })).toBe(0);
    expect(JSON.parse(out.stdout).results).toEqual([]);
  });

  test("without the tab count, total is null with a warning and the results still print", async () => {
    const { out } = mock([searchPage(cards(3), [], 1, 1, null)]);
    expect(await runSearch(base)).toBe(0);
    expect(JSON.parse(out.stdout).meta).toEqual({ count: 3, page: 1, total: null, lastPage: 1 });
    expect(JSON.parse(out.stderr).code).toBe("TOTAL_UNAVAILABLE");
  });

  test("a count elsewhere on the page is not taken as the total", async () => {
    const html = searchPage(cards(3), [], 1, 1, null).replace(
      "<main",
      `<span class="nav-dj-tabs__count">999</span><main`,
    );
    const { out } = mock([html]);
    await runSearch(base);
    expect(JSON.parse(out.stdout).meta.total).toBeNull();
  });

  test("an empty search is zero results, not an error", async () => {
    const { out } = mock([searchPage([], [])]);
    expect(await runSearch({ ...base, query: "zzqqxx" })).toBe(0);
    expect(JSON.parse(out.stdout)).toEqual({ meta: { count: 0, page: 1, total: 0, lastPage: 0 }, results: [] });
  });

  test("a page with no cards and no empty-search notice is an error, not zero results", async () => {
    const { out } = mock([searchPage([], []).replace(EMPTY_NOTICE, "")]);
    expect(await runSearch(base)).toBe(1);
    expect(out.stdout).toBe("");
    expect(JSON.parse(out.stderr).code).toBe("PARSE_FAILED");
  });

  test("cards that are all unreadable are an error, not zero results", async () => {
    const { out } = mock([searchPage([card({ id: "900001", title: "" }), card({ id: "900002", title: "" })], [])]);
    expect(await runSearch(base)).toBe(1);
    expect(JSON.parse(out.stderr).code).toBe("PARSE_FAILED");
  });

  test("a </main> quoted in a JSON-LD description does not hide the cards", async () => {
    const description = "Wrap it in </main>";
    const { out } = mock([searchPage([card({ id: "900001", title: "Dev" })], [ld({ id: 900001, title: "Dev", description })])]);
    expect(await runSearch(base)).toBe(0);
    expect(JSON.parse(out.stdout).results.map((r: { id: string }) => r.id)).toEqual(["900001"]);
  });

  test("a </main> in a script closed as </script > does not hide the cards either", async () => {
    const page = searchPage([card({ id: "900001", title: "Dev" })], [ld({ id: 900001, title: "Dev" })]).replace(
      "</head>",
      '<script>var tpl = "</main>"</script ></head>',
    );
    const { out } = mock([page]);
    expect(await runSearch(base)).toBe(0);
    expect(JSON.parse(out.stdout).results.map((r: { id: string }) => r.id)).toEqual(["900001"]);
  });

  test("retries a 429 and then succeeds", async () => {
    const { urls, out } = mock([429, onePage]);
    const code = await runSearch(base);
    expect(code).toBe(0);
    expect(urls).toHaveLength(2);
    expect(JSON.parse(out.stdout).meta.count).toBe(1);
  });

  test("a 404 on the search page is an error, not an empty result", async () => {
    const { out } = mock([404]);
    expect(await runSearch(base)).toBe(1);
    expect(out.stdout).toBe("");
    expect(JSON.parse(out.stderr).code).toBe("NOT_FOUND");
  });

  test("a 403 is an error on stderr, not an empty result", async () => {
    const { out } = mock([403]);
    const code = await runSearch(base);
    expect(code).toBe(1);
    expect(out.stdout).toBe("");
    expect(JSON.parse(out.stderr).code).toBe("SEARCH_FAILED");
  });
});

describe("detail requests", () => {
  const page = detailPage({ id: 855979, title: "Full-Stack Engineer", company: "Acme", descriptionHtml: "<p>Hello</p>" });

  test("a bare id fetches the placeholder-slug path", async () => {
    const { urls, out } = mock([page]);
    expect(await runDetail({ id: "855979", format: "json" })).toBe(0);
    expect(urls[0]).toBe("https://djinni.co/jobs/855979-x/");
    expect(JSON.parse(out.stdout).description).toBe("Hello");
  });

  test("a full URL fetches its own slug path on djinni.co", async () => {
    const { urls } = mock([page]);
    await runDetail({ id: "https://www.djinni.co/jobs/855979-full-stack-engineer/?applied=ok", format: "plain" });
    expect(urls[0]).toBe("https://djinni.co/jobs/855979-full-stack-engineer/");
  });

  test("plain output keeps blank lines around the description", async () => {
    const { out } = mock([page]);
    expect(await runDetail({ id: "855979", format: "plain" })).toBe(0);
    expect(out.stdout).toContain("\n\nHello\n\nURL: ");
    expect(out.stdout).not.toContain("\n\n\n");
  });

  test("a 404 is NOT_FOUND on stderr", async () => {
    const { out } = mock([404]);
    expect(await runDetail({ id: "855979", format: "json" })).toBe(1);
    expect(JSON.parse(out.stderr).code).toBe("NOT_FOUND");
  });

  test("a page whose postings are all other ids is NOT_FOUND, not another posting", async () => {
    const other = detailPage({ id: 111111, title: "Other Role", company: "Other", descriptionHtml: "<p>Other</p>" });
    const { out } = mock([other]);
    expect(await runDetail({ id: "855979", format: "json" })).toBe(1);
    expect(out.stdout).toBe("");
    expect(JSON.parse(out.stderr).code).toBe("NOT_FOUND");
  });

  for (const disallowed of ["q", "developers"]) {
    test(`a backslash slug cannot climb out of /jobs/ to the robots.txt-disallowed /${disallowed}`, async () => {
      const { urls } = mock([page]);
      await runDetail({ id: `855979-a\\..\\..\\${disallowed}`, format: "json" });
      for (const u of urls) expect(new URL(u).pathname).toStartWith("/jobs/855979-");
    });
  }

  test("an off-host URL is rejected before any request", async () => {
    const { urls, out } = mock([page]);
    expect(await runDetail({ id: "https://boards.greenhouse.io/acme/jobs/855979", format: "json" })).toBe(1);
    expect(urls).toHaveLength(0);
    expect(JSON.parse(out.stderr).code).toBe("BAD_ID");
  });
});
describe("text extraction", () => {
  test("a raw < that opens no tag stays in the text, as in a browser", async () => {
    const page = searchPage([card({ id: "900001", title: "C++ < 3 > 1 Dev", company: "Acme" })], [ld({ id: 900001, title: "x" })], 1);
    const { out } = mock([page]);
    expect(await runSearch(base)).toBe(0);
    expect(JSON.parse(out.stdout).results[0].title).toBe("C++ < 3 > 1 Dev");
  });

  test("a close tag inside an attribute does not cut the description short", async () => {
    const page = detailPage({
      id: 855979,
      title: "Engineer",
      company: "Acme",
      descriptionHtml: '<p><a title="</div>">First</a> line</p><div><p>Second line</p></div>',
    });
    const { out } = mock([page]);
    expect(await runDetail({ id: "855979", format: "json" })).toBe(0);
    const description = JSON.parse(out.stdout).description;
    expect(description).toContain("First line");
    expect(description).toContain("Second line");
  });
});
