# Rozee.pk — endpoint reference

Investigated 2026-12-20. Update this file when the markup changes.

## Search

```
GET https://www.rozee.pk/job/jsearch/q/<query>[/fc/<cityId>][/fpn/<offset>]
```

Answers 200 directly (no redirect) with a ~390 KB HTML page.

| Segment | Meaning | Notes |
|---|---|---|
| `q/<query>` | Free text, URL-encoded | Required. A `/` in the query would start a new segment, so the CLI turns it into a space. Quotes are ignored; `OR` returns an empty payload. |
| `fc/<cityId>` | City filter | Numeric id from the page's own `cities` list (Karachi 1184, Lahore 1185, Islamabad 1180, Rawalpindi 1190, Hyderabad 1183, Faisalabad 1181, Multan 1187, Peshawar 1188, Quetta 1189). The full map is `cli/src/cities.ts`. |
| `fpn/<offset>` | Pagination | 0-based offset of the first result, in steps of 20. `fpn/20` is page 2. |

No posting-age parameter was found; `--jobage` filters client-side.

Verified: `q/python` total 212; `q/python/fc/1184` total 38, all Karachi;
`q/python/fpn/20` "Showing 21-40".

## The `apResp` payload

The page embeds the result set in an inline script:

```js
var apResp = {"response":{"cities":[...],"countries":[...],"jobs":{"sponsored":[...],"basic":[...],"sponsoredIds":[...]},"numFound":212,"pagination":{...},"facets":[...], ...}};
```

`extractJsonObject` finds `var apResp =`, walks to the matching brace (skipping
braces inside strings) and parses it. No card markup is parsed. When a query
can't run (e.g. with `OR`), `response` has only `cities` and `countries`, with
no `jobs` block; the CLI reports that as zero results.

| Field (per job) | Used as | Notes |
|---|---|---|
| `jid` | `id` | Numeric string. |
| `title` | `title` | |
| `company_name` / `company` | `company` | `null` when `hideCompany` is `"Y"`. |
| `city_exact[]` / `city` | `location` | `city` is `"All Cities"` for multi-city posts. |
| `created_at` | `date` | ISO, first listed. `displayDate` and `created` are later refreshes. |
| `permaLink` | `url` = `https://www.rozee.pk/<permaLink>` | Can contain percent-escapes (`%e2%80%93` for "–"). |
| `type` | `employmentType` | Contract type or shift. |
| `experience_text` | `experience` | e.g. `"4 Years"`. |
| `salaryN_exact` / `salaryT_exact` | `salaryMin` / `salaryMax` | Numbers; absent when unpublished. `currency_unit` is `PKR`. |
| `applyBy` | `deadline` | ISO. |
| `skills` | `skills` | A Python-style list in a string: `"['MySQL', 'AWS']"`. |
| `whereFrom` | `source` | Origin board (Indeed, BeBee, Bayt.com, Mustakbil, Workable, ROZEEGPT.AI). `jobSource` was `external` for every result seen. |
| `description_raw` | `description` | Full plain text. `description` is a truncated teaser. |

## Posting pages

`https://www.rozee.pk/<permaLink>` answers **302** to
`https://r.rozeegpt.ai/<n>/<m>?utm_source=rozee&utm_medium=web`, a different
host, even for postings listed in Rozee's own `sitemap/jobs.xml`. An id with a
made-up slug (`/x-jobs-<id>`) redirects to `/site/error`. So `detail` never
requests the posting page: it searches the permalink's words and picks the job
whose `jid` matches. Checked with `regional head svp`: total 1, the right `jid`.

## Bot protection

Cloudflare. After roughly six requests within a minute, every path (search
included) returned a 403 "Just a moment..." challenge. It cleared within about
two minutes. `fetchWithRetry` turns a 403 into a plain error; it does not retry
or escalate headers.
