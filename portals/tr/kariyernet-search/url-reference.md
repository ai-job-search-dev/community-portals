# Kariyer.net URL Reference

Investigated 2026-12-03. Both pages are Nuxt server-side rendered HTML; no JSON API is
needed. A plain request with the honest UA `Mozilla/5.0 (compatible; kariyernet-cli/1.0)`
returns the full page (HTTP 200), despite the PerimeterX script on the page.

## robots.txt

`User-agent: *` allows `/is-ilanlari` and `/is-ilani/`. Relevant disallows: `/filtre`,
`/filtre/*`, `*?ckw*`, `/*?v=`, `/is-ilanlari/+tum+turkiye-`. The CLI never builds those.

## Terms

`/genel-kosullar` renders client-side. Its text comes from
`GET https://api-content.kariyer.net/api/privacypolicy/byurlname?NameUrl=genel-kosullar`
(`body.privacyPolicy.description`, HTML). The clauses that matter are quoted in
`SKILL.md` (read 2026-12-03).

## Search

`GET https://www.kariyer.net/is-ilanlari?kw=<keywords>[&ct=<city ids>][&cp=<page>]`

The server redirects to a canonical slug URL (e.g. `/is-ilanlari/istanbul-2?ct=34,82&kw=stajyer&cp=2`)
and keeps `kw`, `ct` and `cp`. It **drops** `dateKey`, so there is no server-side date filter.

| Param | Meaning | Notes |
|-------|---------|-------|
| `kw` | keyword | quotes ignored; `OR` is a literal word |
| `ct` | city ids, comma-separated | licence-plate codes; Istanbul = `34` (Avrupa) + `82` (Asya). Verified: 34, 82, 6 Ankara, 35 İzmir, 41 Kocaeli |
| `cp` | page, 1-indexed | 50 results per page (`per-page="50"` on the pagination nav) |
| `dateKey` | posting age (1 today, 2 last 3h, 3 last 8h, 4 last 3 days, 5 last 7 days, 6 last 15 days) | **stripped by the redirect**, unusable |
| others | `wm` work model, `tpst` work type, `lpst` level, `edl` education, `sd` sort, ... | mapping lives in the site JS (`case"ct":return{id:...CITIES}`); not used |

### Result cards

Each card is `<div data-test="ad-card" ...attrs>`; the CLI splits on that anchor.

Opening-tag attributes: `time` (relative age, "5 saat" / "3 gün"), `sponsor="true"` on
sponsored cards, `positionName`, `cityName`, `workModelText`, `workTypeText`, `companyId`,
`jobCode`.

Inside the card:

| Field | Anchor |
|-------|--------|
| URL + id | `href="/is-ilani/<slug>-<id>"` |
| title | `<span data-test="ad-card-title">` |
| company | `<span data-test="subtitle">` |
| location | `<span data-test="location">` |
| work model | `<span data-test="work-model">` |
| age | `<span data-test="ad-date-item-date-other">` (also the `time` attribute) |

Icons render as ligature text in `<i class="kariyer-icons">` (e.g. `update`, `ios_share`)
and are stripped before text extraction.

No overall result count is rendered. Pagination links (`cp=N`) give the page count; the
location suggestion chips give per-city counts.

## Detail

`GET https://www.kariyer.net/is-ilani/<id>` redirects to `/is-ilani/<slug>-<id>`; the
canonical URL is in `<link rel="canonical">`.

| Field | Anchor |
|-------|--------|
| title | `data-test="job-title"` |
| company | `data-test="company-name"` |
| location | `data-test="company-location"` |
| updated | `data-test="updated-date"` ("2 gün önce güncellendi") |
| features | each `data-test="job-feature-item"` (work model, type, level, department) |
| application count | `data-test="job-application-count"` |
| dates + status | `<div isActive="true" ... closingDate="29.12.2026" lastPublishDate="30.11.2026" class="job-container ...">` |
| description | `<div data-test="qualifications-and-job-description">` (HTML: p, ul/li, strong) |
| benefits | each `data-test="job-detail-description-benefit"` |
| criteria | each `data-test="alignment-list-value"` (experience, education, military service) |

The same data also sits in `window.__NUXT__` (`jobInfo.jobGeneralInformation.qualificationsWithHtml`),
but that state is minified into a function call, so the rendered markup is the stable source.
