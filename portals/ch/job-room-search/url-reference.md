# job-room.ch API Reference

Public, unauthenticated JSON REST API used by the official Swiss job platform
**job-room.ch**, operated by SECO (Staatssekretariat für Wirtschaft / Secrétariat
d'État à l'économie) — the federal Public Employment Service ("service public de
l'emploi", ORP/RAV in French/German-speaking Switzerland).

**robots.txt, fetched 11 November 2026** (HTTP 200). Its only `Disallow` rules are
`/job-search/` (the human-facing search UI) and `/aav/confirmation`; neither covers the
`www.job-room.ch/jobadservice/...` API path used here, which serves JSON directly. The
file's leading comment is nonetheless *"# Do not crawl Job Adverts"*, so the intent is
broader than the paths it names — see the robots.txt section of `SKILL.md`, which quotes
the file in full and explains why this skill ships personal-use and `enabled: false`.

## Search

```
POST https://www.job-room.ch/jobadservice/api/jobAdvertisements/_search?page=0&size=20&sort=date_desc
Content-Type: application/json
```

Query params:

| Param | Meaning | Verified values |
|---|---|---|
| `page` | 0-indexed page number | `0`, `1`, … |
| `size` | Results per page | any int, e.g. `20` |
| `sort` | Sort order | `date_desc` (200), `date_asc` (200). `relevance` → **400** (not supported). |

Body — `JobAdvertisementSearchRequest` DTO. Fields confirmed live by probing (an
unrecognized field returns HTTP 400 with `Unrecognized field "<name>"
(class ...JobAdvertisementSearchRequest)`, which is how these were discovered):

| Field | Type | Notes |
|---|---|---|
| `keywords` | `string[]` | Free-text query terms, e.g. `["data engineer"]`. Matches highlight with `<em>` tags in the response (strip them). |
| `cantonCodes` | `string[]` | Two-letter canton codes, e.g. `["GE","VD"]`. |
| `communalCodes` | `string[]` | Swiss commune (BFS) codes — accepted, not probed further. |
| `workloadPercentageMin` | `int` | Accepted; default appears to be `10` if omitted. |
| `workloadPercentageMax` | `int` | Accepted; default appears to be `100` if omitted. |
| `permanent` | `boolean` | Accepted (permanent vs. fixed-term contract filter). |
| `companyName` | `string` | Accepted. |
| `displayRestricted` | `boolean` | Accepted, semantics not fully probed. |
| `onlineSince` | `int` | Accepted — **integer days**, not a date string (`"TODAY"` → 400 type error: expects `java.lang.Integer`). |

Fields tried and **rejected** (not on the DTO, or wrong shape):
- `professionCodes` — field exists conceptually but expects a structured `ProfessionCode`
  object, not a bare string (`"101350"` → deserialize error). Not worth using without
  the exact shape; filter by `keywords` instead.
- `regionCodes`, `workExperience`, `contractType` — **not recognized fields** (400).

Response: `200` with a JSON **array** (not wrapped in an envelope) of:

```json
{
  "jobAdvertisement": {
    "id": "<uuid>",
    "createdTime": "2026-08-01T02:07:31.91",
    "status": "PUBLISHED_PUBLIC",
    "sourceSystem": "EXTERN",
    "jobContent": {
      "externalUrl": "https://www.jobup.ch/...",
      "jobDescriptions": [
        { "languageIsoCode": "de", "title": "Software <em>Engineer</em> ...", "description": "..." }
      ],
      "company": { "name": "...", "street": null, "city": null, ... },
      "employment": {
        "permanent": true,
        "workloadPercentageMin": "100",
        "workloadPercentageMax": "100",
        "startDate": null, "endDate": null, "workForms": []
      },
      "location": {
        "city": "Genève Carouge",
        "postalCode": "1227",
        "communalCode": "6608",
        "regionCode": "GE01",
        "cantonCode": "GE",
        "countryIsoCode": "CH",
        "coordinates": { "lon": "6.14", "lat": "46.185" }
      }
    },
    "publication": { "startDate": "2026-07-30", "endDate": "2026-09-28", ... }
  },
  "favouriteItem": null
}
```

Key field paths used by the CLI:
- Title/description (per language): `jobAdvertisement.jobContent.jobDescriptions[].{languageIsoCode,title,description}`
  — a listing may have **multiple language variants**; the CLI picks fr → de → en → it, first match.
- Company: `jobAdvertisement.jobContent.company.name`
- Location: `jobAdvertisement.jobContent.location.{city,postalCode,cantonCode}`
  — the response also carries `communalCode` and `regionCode`; the CLI does not read them.
- Workload: `jobAdvertisement.jobContent.employment.{workloadPercentageMin,workloadPercentageMax,permanent}`
  — the two percentages come back as **strings** (`"100"`, not `100`); `permanent` is a real boolean.
  Re-verified against a live search response on 11 November 2026. The CLI passes the strings
  through unchanged, so `JobSummary.workloadMin`/`workloadMax` are `string | null`.
- Publication window: `jobAdvertisement.publication.{startDate,endDate}`
- Posted date proxy: `jobAdvertisement.createdTime` (no separate "online since" field on the search hit — `createdTime` is what the CLI reports as `onlineSince`, truncated to the date).
  It is when the ad entered the registry, not when an anonymous client could first see it. For
  an obligation posting the two are separated by the RAV-only window, so `onlineSince`
  **overstates how long the ad has been publicly visible**; compare it against
  `reportingObligationEndDate` before using it as a freshness signal.
- Original source: `jobAdvertisement.jobContent.externalUrl`
- Job registration requirement: `jobAdvertisement.{reportingObligation,reportingObligationEndDate}`
  — `reportingObligation` is a boolean, `reportingObligationEndDate` an ISO date. Both are
  surfaced by the CLI. A sibling `reportToAvam` field also appears on the payload; it is
  **not probed and not read by the CLI**, so nothing here describes what it means.
  Probed anonymously 12 November 2026: of 500 consecutive ads, none had
  `reportingObligation: true`; of 100 `cuisinier` ads (a covered occupation since 2026), 15 did
  and **all 15 had an end date in the past**. In that sample the unauthenticated API only
  returned obligation ads whose RAV-only window had already closed. That is an observation
  about those 15 obligation ads, not a documented API rule: treat it as the pattern to expect,
  not as a guarantee the endpoint enforces.

  Note that `reportingObligationEndDate` marks the end of the RAV-only window, not the date
  the ad first became public. Neither field is a first-published date: `onlineSince`
  (`createdTime`) is the registry creation date, which on an obligation ad precedes public
  visibility by the length of the window, as the posted-date bullet above records. For public
  age, use the time since `reportingObligationEndDate` when the flag is set and that date is
  present and past; on any other ad use `onlineSince`. If the flag is set but the end date is
  missing or still in the future, public age is unverified.
- Status: `jobAdvertisement.status` — every ad in the sample was `PUBLISHED_PUBLIC`
  (500/500, 12 November 2026). No restricted status was returned without a login in that
  sample; whether the endpoint can return one is untested.

`<em>...</em>` highlight tags wrap keyword matches inside `title`/`description` —
strip them. Some free-text fields (titles, company names) are also HTML-entity-encoded
(e.g. `&amp;` for `&`) — decode entities after stripping `<em>` tags.

### Result count

The `X-Total-Count` response header carries the total match count (confirmed live,
e.g. `x-total-count: 55`). A `Link` header with `rel="next"`/`rel="last"`/`rel="first"`
is also present (RFC 5988 style), giving direct next-page URLs.

## Detail

```
GET https://www.job-room.ch/jobadservice/api/jobAdvertisements/<id>
```

Verified live — returns **HTTP 200** with the raw `jobAdvertisement` object directly
(not wrapped in `{jobAdvertisement: {...}}` like the search hit envelope; the fields
are otherwise identical). `<id>` is a UUID, e.g. `e75c4b4a-ff96-477c-908b-91fd6416fdfc`
(not numeric like LinkedIn job IDs). A non-existent/invalid id returns 404.

## Keyword / query semantics (probed live, 12 November 2026)

`x-total-count` from `POST .../_search`, one term per probe:

| Query | Matches | What it shows |
|---|---|---|
| `chef de projet` | 565 | baseline |
| `"chef de projet"` (double-quoted) | 565 | **double quotes are ignored** — no phrase search |
| `projet chef` | 537 | fewer than `chef de projet` — see the word-order section below |
| `chef` / `projet` alone | 2385 / 4263 | multi-word is narrower than either word |
| `informaticien cuisinier` | 0 | words in one string are **ANDed** |
| `informaticien OR cuisinier` | 0 | `OR` is **not an operator** — matched as a literal word |
| `informaticien AND cuisinier` | 0 | nor is `AND` |
| `informaticien -cuisinier` | 0 | nor is a leading `-` |
| `informatici*` | 137 | `*` **is** a wildcard (vs 68 for `informaticien`) |
| `INFORMATICIEN` | 68 | matching is case-insensitive |
| `keywords: ["informaticien","cuisinier"]` | 245 | array entries are **ORed** — 68 + 177 exactly |

### Word order and stopwords (re-probed 27 November 2026)

The table above cannot settle word order, because `projet chef` changes the term set as well
as the order. A same-terms reorder, run the same way on 27 November 2026:

| Query | Matches |
|---|---|
| `chef de projet` | 546 |
| `projet de chef` | 527 |
| `projet chef` | 527 |
| `de projet chef` | 527 |

Two things follow. **Word order does affect the count** — 546 against 527 for the identical
three terms. And **`de` is a stopword**: adding or removing it leaves 527 untouched, so the
drop from `chef de projet` to `projet chef` recorded above is a word-order effect, not the
loss of a term.

The absolute numbers differ from the 12 November table (546 against 565) because the index
moves; compare counts within a probe run, never across runs.

The `keywords` array row is the useful one and the CLI does not expose it: `--query` sends a
single array entry, so an OR across terms needs several calls. Practical guidance: prefer several short
single-concept searches over one long query, and use `*` rather than a quoted phrase.

## Quirks / notes

- **No authentication required** for either endpoint.
- Sort only supports `date_desc` / `date_asc` — `relevance` is rejected with a 400, and the
  CLI refuses it locally rather than passing it through. Omitting `sort` entirely was not
  probed, so the API's default order is unknown; the CLI always sends one and defaults to
  `date_desc`. For relevance-like ordering, request `date_desc` and re-rank client-side on
  your own keyword scoring — the returned order is chronological, not scored.
- **Syndication / dedup**: a large share of postings are external listings mirrored
  from other Swiss job boards (most commonly **jobup.ch**, also seen: direct employer
  career pages) via `jobContent.externalUrl`. `sourceSystem: "EXTERN"` marks these.
  The **same role** may be independently listed on job-room.ch *and* discoverable via
  a search of the origin site — if aggregating job-room results with other sources,
  dedupe on `(title, company.name)` or the `externalUrl` domain, not just job-room's
  internal `id`.
- Multi-language: job-room serves French/German/Italian/English descriptions for the
  same posting when the employer supplied them; `jobDescriptions[]` can have more than
  one entry. Titles observed defaulting to German (`languageIsoCode: "de"`) even for a
  clearly French-market Geneva/Vaud role — don't assume language from canton.
- Response headers also send `Content-Security-Policy`-style hardening headers and a
  session cookie (`set-cookie`); not required for stateless GET/POST use.
