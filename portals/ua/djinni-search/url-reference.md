# Djinni URL Reference

Public, unauthenticated pages on `djinni.co` used by this skill. Verified live on 2026-10-30; search markup, terms and language rechecked 2026-12-07.

## Access

- `robots.txt` (`User-agent: *`) disallows only `/jobs2`, `/q`, `/developers`, `/free-jobs` and `/set_lang`. `/jobs/` and posting pages are allowed.
- Sign-up says "Реєструючись, ви погоджуєтесь з умовами використання та тарифами", linking the terms of use (`/terms-of-use`) and the pricing (`/pricing`). Neither page has a last-changed date; both read 2026-12-07.
- The terms of use (`/terms-of-use`, "Умови використання Джина") cover profile accuracy, communication rules, reporting a hire and account blocking; nothing on automated access, parsing or downloading content.
- The pricing page (`/pricing`, labelled "Умови користування" in the site footer) has the one clause on automated access, under "Блокування акаунту", among the reasons Djinni may block an employer's account:
  > отримання контактів та персональних даних кандидатів шляхом парсингу, фішингу або публікації фейкових вакансій

  ("obtaining candidates' contacts and personal data by parsing, phishing or publishing fake vacancies"). This skill reads only public vacancy listings and never candidate data, so it ships `enabled: true`; for anything beyond low-volume personal use, check the current terms yourself.
- No login, API key or bot wall: plain `fetch` with an honest User-Agent (`Mozilla/5.0 (compatible; djinni-cli/1.0)`) gets HTTP 200.
- The page language follows the visitor's location and `Accept-Language`. On 2026-12-07, from a Ukrainian connection every request got `<html lang="uk">`, even with `Accept-Language: en` or none; from outside Ukraine, no header or `en` gets `<html lang="en">` with English labels. The CLI sends `Accept-Language: uk,en;q=0.8`, so it gets Ukrainian everywhere and parses Ukrainian labels. (`/set_lang` would also switch it, but robots.txt disallows it.)

## Search

```
GET https://djinni.co/jobs/?<params>
```

Query params (all optional; no params = the whole board, newest first):

| Param | Meaning | Values |
|-------|---------|--------|
| `all_keywords` | Keyword query | free text |
| `search_type` | How `all_keywords` matches | `basic-search` (titles/tags) · `full-text` (whole description) · `title-only` |
| `primary_keyword` | Category | exact Djinni name, e.g. `React.js`, `JavaScript`, `Fullstack`, `Node.js`. **Unknown names are silently ignored** (`primary_keyword=React` returned all 6129 postings), hence the CLI's client-side list |
| `employment` | Work format | `remote` · `parttime` · `office`. `remote` also matches roles where remote is one option among office/hybrid |
| `region` | Countries the posting accepts candidates from | `worldwide` · `UKR` · `eu` · `other` |
| `location` | Office city | `kyiv`, `lviv`, `kharkiv`, `odesa`, `dnipro`, … (22 slugs, listed in `CITIES`) |
| `salary` | Monthly salary filter, USD | integer, e.g. `3000` |
| `editorial` | Editorial flags | `has_public_salary` · `ukrainian_product` · `miltech` · `reservation` |
| `page` | Pagination | 1-indexed, 15 results per page. A page past the last one 302-redirects to the unfiltered `/jobs/` (checked 2026-12-07), so the CLI does not follow redirects on search: a redirect to the bare `/jobs/` on a later page is reported as an empty page, and any other redirect is an error |

`all_keywords` syntax, from result totals on 2026-11-12 (`full-text` / `basic-search`):

- Every word is required: `python golang` 18 / 5, against `golang` alone 46 / 35.
- Double or single quotes make an ordered phrase: `product owner` 250, `"product owner"` 150, `'product owner'` 150, `"owner product"` 21 (`basic-search` matches titles, where the words are mostly adjacent already: 41, 41, 41, 3).
- `-word` excludes: `python -django` 937 = `python` 976 − `python django` 39. It combines with a phrase: `"product owner" -senior` 98 + `"product owner" senior` 52 = 150.
- `OR` is not an operator: `python OR golang` 18 / 5, the same as `python golang`.

Also on the filter form but not wired into the CLI: `exp_level` (`no_exp`, `1y` … `10y`), `english_level`, `company_type`, `any_of_keywords`, `exclude_keywords`, `show_stale`.

There is **no posting-age parameter**; `--jobage` filters client-side on `datePosted`.

### Response structure

Server-rendered HTML. Two sources, joined by job id:

1. **Cards**, one per posting, inside `<main id="jobs_main">`:
   - Anchor: `<div id="job-item-<id>" class="job-item py-2 border-bottom">` (the CLI splits on this)
   - Link: `<a href="/jobs/<id>-<slug>/" class="job_item__header-link ...">`
   - Inside `<header>`: title `<h2 class="job-item__position ...">`, then, below it, company `<span class="fs-5 text-secondary fw-medium">`; between them, salary either `<strong class="text-success ...">до $6000</strong>` (public) or `<span class="text-body-tertiary fw-medium" title="Рівень зарплати...">$$$</span>` (relative tier)
   - Meta row after `</header>`: `<span class="location-text">` (candidate countries), and `<span class="d-inline-flex align-items-center gap-1 text-nowrap">` labels (an icon `<svg>`, then the text) such as `Тільки віддалено`, `4 роки досвіду`, `Англійська - B1`, the domain. Multi-format roles carry no work-format label here.
   - Teaser: `<div id="job-description-<id>">` (not used)
   - Result count: the `<span class="fs-1 …">` that followed the `<h1>` is gone (by 2026-12-07). The count is now in the "Всі" tab under the heading, `<a … data-cy="jobs-tab-all">Всі <span class="nav-dj-tabs__count">75</span></a>`; it follows the filters, keyword search included (on 2026-12-07: Python 75, Python + remote 55, `all_keywords=React` + `region=eu` 26 over 2 pages, `all_keywords=LLM` full-text 255 over 17 pages, an unmatched keyword 0, the whole board 5326 over 356 pages) and stays the same on every page. It is printed without a thousands separator; the CLI also accepts spaces and no-break spaces in it.
   - Pagination, `<ul class="pagination pagination_with_numbers">` at the end of `<main>`, links the first pages, then `…`, then the last two (`page=355`, `page=356`); on the last page that number is the active `<span class="page-link">`. One-page results have no pagination block, and a search with no matches shows `<p class="text-secondary">Немає вакансій за обраними фільтрами</p>` instead of cards.
2. **JSON-LD**: one `<script type="application/ld+json">` holding an array of schema.org `JobPosting`, same order as the cards. Fields used: `identifier` (a number today; a digit string, or a schema.org `PropertyValue` object whose `value` is a number or a digit string, is read the same way, with surrounding whitespace ignored; anything else matches no posting), `title`, `url`, `hiringOrganization.name`, `datePosted` (naive local ISO, e.g. `2026-10-30T14:43:11.372863`), `validThrough` (+30 days), `employmentType` (`FULL_TIME`, `PART_TIME`, …), `jobLocationType` (`TELECOMMUTE` only on remote-only roles), `jobLocation` (Place or list of Places with `addressLocality` city arrays), `experienceRequirements.monthsOfExperience`, `category`.

## Detail

```
GET https://djinni.co/jobs/<id>-<slug>/
```

- `/jobs/<id>/` without a slug is a **404**; any slug (`/jobs/<id>-x/`) **301-redirects** to the canonical one. The CLI fetches `/jobs/<id>-x/` for a bare id.
- Title `<h1 class="m-0 mb-1 fs-2">`; company `<a href="https://djinni.co/jobs/company-<slug>/" class="text-secondary fw-medium">`; salary in the header like the cards.
- Description: `<div class="mb-4 job-post__description">` (rendered HTML; the CLI keeps paragraph and list breaks). The JSON-LD `description` is plain text with newlines and is the fallback.
- Sidebar `<aside>`: `<strong>` labels for experience (`Виключно від 4 років досвіду`), work format (`Тільки віддалено` / `Офіс, Віддалена робота, Гібридний формат роботи`), `<span class="location-text">` + `Країни, де розглядаємо кандидатів` (candidate countries), languages (`Англійська B1 – Середній`, `Українська Носій мови`), category and skill tags.
- One JSON-LD `JobPosting` object (not an array), same fields as on the search page.

## RSS (not used)

`https://djinni.co/jobs/rss/` returns the latest 100 postings but **ignores the search filters** (`?primary_keyword=React.js` still returned every category) and has no company or location fields. Its `<channel>` `<category>` list is where `CATEGORIES` comes from: refresh it from there if Djinni adds categories.
