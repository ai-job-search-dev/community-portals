---
name: kariyernet-search
version: 1.0.0
description: >
  Use this skill whenever the user wants to search Kariyer.net, Türkiye's
  largest job board, for job listings or internships (staj), or look up a
  specific Kariyer.net posting. Covers all of Türkiye, with city filters such
  as İstanbul (both sides or Avrupa/Anadolu separately), Ankara, İzmir and
  Kocaeli. Trigger phrases: kariyer.net, search jobs in Turkey, jobs in
  Istanbul, internship in Istanbul, iş ilanları, iş ara, iş arama, staj
  ilanları, stajyer ilanı, uzun dönem staj, yeni mezun ilanları, açık
  pozisyonlar, "kariyer.net'te X ilanı var mı", bu ilanın detayı.
context: fork
enabled: false  # Kariyer.net's terms limit copying its content to one-off personal, non-commercial use - read "Personal use only" below before setting true
allowed-tools: Bash(bun run .agents/skills/kariyernet-search/cli/src/cli.ts *)
---

# Kariyer.net Search Skill

Search live job listings on [Kariyer.net](https://www.kariyer.net) (Türkiye) through its
public, server-rendered search and posting pages. No authentication, no API key, and
**zero runtime dependencies**: it runs with just `bun`.

## ⚠️ Personal use only

**robots.txt** (checked 2026-12-03) allows the search (`/is-ilanlari`) and posting
(`/is-ilani/`) pages this skill reads. It disallows `/filtre`, `*?ckw*` and
`/is-ilanlari/+tum+turkiye-`, among others; this skill never requests them.

**Terms** ([Genel Koşullar](https://www.kariyer.net/genel-kosullar), read 2026-12-03 from
the text the page loads) restrict copying the site's content. Under the heading
"Kopyalama", copying the site's information is permitted only
"ticari amaçlarla olmamak koşulu ve sadece kendiniz tarafından kullanılmak şartı ile bir kereye mahsus"
(not for commercial purposes, only for your own use, and once). The same section strictly
prohibits publishing any element of the site on another website or medium, and copying
or using the information and software used to build the site's pages and database.

The terms do not mention automated access as such, but they limit copying to one-off,
personal, non-commercial use. So: **personal job searching only, keep volume low (a
handful of searches per run), never republish results, no commercial use and no bulk
collection.** Run it on your own responsibility. The test fixtures are synthetic for the
same reason.

## When to use this skill

- Search for jobs or internships on Kariyer.net, optionally limited to a city
- Keep only recent postings (posted or updated within N days)
- Get the full description, criteria and closing date of a specific posting

## Commands

### Search job listings

```bash
bun run .agents/skills/kariyernet-search/cli/src/cli.ts search --query "<keywords>" [flags]
```

Query syntax: quotes are not honoured (bare, double-quoted, single-quoted and reversed two-word queries returned the same 26 results); no OR (`OR` is treated as a search word and narrows results).

Key flags:
- `--query <text>` / `-q <text>`: **required.** Keywords: title, skill or company. Turkish and English both work.
- `--location <text>` / `-l <text>`: city filter. `istanbul` (both sides), `istanbul-avrupa`, `istanbul-anadolu`, `ankara`, `izmir`, `kocaeli`, `bursa`, `antalya` and more; comma-separate several, or pass numeric Kariyer.net city ids (`"34,82"`). Omit for all of Türkiye. An unknown name is rejected, never silently ignored.
- `--jobage <days>`: keep postings at most N days old. **Client-side**: the portal drops its own date filter, so this filters the current page by each card's relative age ("5 saat", "3 gün"). Results are ranked by relevance, not date, so a page can contain few recent postings.
- `--page <n>`: page number (1-indexed, about 50 results per page).
- `--limit <n>` / `-n <n>`: cap results emitted (client-side).
- `--format json|table|plain`: default `json`.

### Get job details

```bash
bun run .agents/skills/kariyernet-search/cli/src/cli.ts detail <id|url> [--format json|plain]
```

Accepts a numeric id (`4606587`), a kariyer.net posting URL, or a slug ending in the id.
URLs on any other host are rejected.

## Usage examples

```bash
# Data engineering internships in Istanbul
bun run .agents/skills/kariyernet-search/cli/src/cli.ts search -q "veri mühendisi stajyer" -l istanbul --format table

# Long-term internships posted in the last 7 days, Istanbul
bun run .agents/skills/kariyernet-search/cli/src/cli.ts search -q "uzun dönem stajyer" -l istanbul --jobage 7 --format table

# English keywords, Asian side only, first 10
bun run .agents/skills/kariyernet-search/cli/src/cli.ts search -q "data analyst" -l istanbul-anadolu --limit 10

# Second page of IT internships in Istanbul and Kocaeli
bun run .agents/skills/kariyernet-search/cli/src/cli.ts search -q "bilgi teknolojileri stajyer" -l "istanbul,kocaeli" --page 2

# Full posting text
bun run .agents/skills/kariyernet-search/cli/src/cli.ts detail 4606587 --format plain
```

## Output formats

| Format | Search | Detail |
|--------|--------|--------|
| `json` (default) | `{ meta: { count, page, pages, parsedOnPage, jobage }, results: [...] }` | full object |
| `table` | aligned columns: id, title, company, location, age, sponsor mark | n/a |
| `plain` | one block per posting | readable text |

Search result fields: `id`, `title`, `company`, `location`, `date` (approximate ISO date
derived from the relative age), `age` (as shown, e.g. "3 gün"), `ageDays`, `workModel`
(İş Yerinde / Hibrit / Uzaktan), `workType` (Tam zamanlı, Serbest zamanlı, ...),
`sponsored`, `url`. Missing values are `null`.

Detail fields: `id`, `title`, `company`, `location`, `date` (last publish date, DD.MM.YYYY),
`closingDate` (DD.MM.YYYY), `updated`, `features` (work model, type, level, department),
`criteria` (experience, education, military service), `benefits`, `applicationCount`,
`description`, `isActive`, `url`.

## Notes

- **Sponsored cards** (`sponsored: true`) are placed first and repeat across pages; results are de-duplicated by id within a page.
- **Weak matches:** a narrow query with few exact matches (e.g. "veri mühendisi stajyer") can return a handful of loosely related cards. Prefer shorter queries ("veri mühendisi", "stajyer") and filter by title.
- **Loose relevance:** the portal matches words loosely. In the live test (2026-12-03), "veri mühendisi" in Istanbul ranked general engineering roles (Makine Mühendisi, Bakım Mühendisi) first, and "data engineer" returned software and electrical engineers. Always filter results by title before scoring; try the English title as well as the Turkish one.
- **Dates:** search cards only carry a relative age, and it can reflect the posting's last *update* rather than its first publication. `detail` gives the exact last-publish and closing dates.
- **Location matching:** postings listed in several cities can appear under a city filter even when their first city is elsewhere.
- **Errors** go to stderr as `{ "error": "...", "code": "..." }` with exit code 1.
