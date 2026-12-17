# Reed.co.uk — endpoint reference

Investigated 2026-09-10, re-checked 2026-12-12. Update this file when the markup changes.

## Search

```
GET https://www.reed.co.uk/jobs?keywords=<text>&location=<text>[&…]
```

**Redirects must be followed.** Reed answers `/jobs?keywords=…` with a **308** to
a canonical slug URL (`/jobs/data-scientist-jobs-in-london?q=data+scientist`)
while preserving the search. If the redirect isn't followed you get zero cards
and no error. `fetchWithRetry` follows redirects by hand (at most five), checking
each target against the host and robots.txt guards before requesting it.

| Parameter | Meaning | Notes |
|---|---|---|
| `keywords` | Free-text query | Matches title and description. |
| `location` | UK town/city | |
| `proximity` | Radius in miles | Reed's own default is 10. |
| `datecreatedoffset` | Posting age | **Buckets only**: `Today`, `LastThreeDays`, `LastWeek`, `LastTwoWeeks`, `LastMonth`. |
| `permanent` | `True` | Permanent roles only. |
| `remoteWorkingOptions` | `True` | Remote roles only. |
| `pageno` | 1-indexed page | ~25 cards per page. Omit for page 1. |

Paging verified: pages 1 and 2 of the same query shared exactly one id, the
promoted card.

## Search-card parsing anchors

**Anchor on `data-qa`, never on `class`.** Reed's classes are CSS-module hashes
(`index-module_jobCard__DaYuk`, `result-job-card_jobCard__FMaiT`) that change on
every front-end build. The `data-qa` test hooks have been stable.

| Field | Anchor |
|---|---|
| Card boundary | `<article … data-qa="job-card" … data-id="job<ID>">…</article>` |
| Title + URL + id | `<a … data-qa="job-card-title" href="/jobs/<slug>/<id>?…" title="<title>">` |
| Date + recruiter | `data-qa="job-posted-by"` → `"4 September by Sagacity"` |
| Location | `data-qa="job-metadata-location"` |
| Salary | `data-qa="job-metadata-salary"` (free text) |
| Promoted badge | `data-qa="badge-<n>-promoted"` |

Full `data-qa` set observed on one card: `job-card`, `job-card-title`,
`job-posted-by`, `job-metadata`, `job-metadata-location`, `job-metadata-salary`,
`badges-container`, `badge-0-promoted`, `company-logo-link`,
`company-logo-image`, `job-title-btn-wrapper`, `shortlistBtn`, `HideJobBtn`,
`UnhideJobBtn`, `toggleDescriptionBtn`.

There is **no** `data-qa="job-description"` on search cards — descriptions are
detail-page only.

## Detail

```
GET https://www.reed.co.uk/jobs/<slug>/<id>
```

The **slug is decorative**: `/jobs/x/57246865` and `/jobs/job/57246865` both
return the same posting. Only `/jobs/<id>` with no slug segment 404s, which is
why the CLI inserts a `job` placeholder for bare ids.

The page carries clean schema.org JSON-LD:

```jsonc
{
  "@type": "JobPosting",
  "title": "Data Scientist",
  "hiringOrganization": { "name": "Sagacity " },
  "jobLocation": { "address": { "addressLocality": "London", "addressRegion": "South East England", "addressCountry": "GB" } },
  "datePosted":   "2026-08-17T14:37:41.013Z",
  "validThrough": "2026-11-09T23:59:59.000Z",   // a REAL application deadline
  "employmentType": "FULL_TIME",
  "description": "…"                             // escaped HTML
}
```

**Search-results pages do NOT contain JobPosting JSON-LD** — only `WebSite`,
`Organization` and `BreadcrumbList`. A naive "count JobPosting blocks" check on
a results page returns false positives from `BreadcrumbList.itemListElement`.

## Parsing gotchas

1. **Follow the 308**, checking the target first. The single most likely cause of "zero results, no error".
2. **Never anchor on CSS classes.** They are build-hashed.
3. **Promoted listings are rendered twice per page**, same id, one flagged. The
   CLI dedupes by id and ORs the promoted flag; `tests/parsing.test.ts` pins it.
4. **Card dates are relative and year-less.** `parseReedDate` handles
   `N hr(s)/minute(s) ago`, `Today`, `Yesterday`, `N day/week/month(s) ago` and
   bare `D Month`, rolling a would-be-future bare date back one year. It returns
   `null` rather than guessing on anything else, including a day the month
   doesn't have (`32 July`, `31 April`). The card date can be a later refresh
   rather than the first posting (job 57246865: card 2026-12-04, JSON-LD
   `datePosted` 2026-08-17), and `--jobage` filters on the card date.
5. **`company` is the advertiser.** Frequently a recruitment agency rather than
   the employer.
6. **`datecreatedoffset` is bucketed**, so `--jobage 5` sends `LastWeek` and the
   CLI re-filters client-side to exactly 5 days. Above 30 days no bucket covers
   the request, so none is sent and the client-side filter does all the work.
7. **Descriptions are real HTML** (checked 2026-12-12: raw `<p>`, no `&lt;p&gt;`),
   so tags are stripped first and entities decoded once, last.

## Official API (not used)

`https://www.reed.co.uk/developers/jobseeker` offers a supported REST API with a
free key (HTTP Basic, key as username). This skill avoids it to stay
zero-credential. Switching would mean adding `REED_API_TOKEN` handling per the
portal-skill contract's credentials rule, and would remove gotchas 1–4 entirely.
