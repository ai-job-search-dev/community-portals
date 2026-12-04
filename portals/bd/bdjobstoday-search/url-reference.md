# BDJobsToday URL Reference

Observed 2026-11-29 against `https://bdjobstoday.com`.

## Base URL

```
https://bdjobstoday.com
```

The site is plain server-rendered PHP. Every page is scrapable with `fetch` and
needs no cookies, tokens or JavaScript execution.

## Endpoints the CLI uses

| Purpose | Pattern |
| --- | --- |
| Keyword search | `/search.php?q={query}` |
| Page 2+ | `/search.php?q={query}&page={n}` |
| Job detail | `/job_details.php?id={numeric id}` |

`page` is 1-indexed and omitted for page 1. A page with no matches says
`No Active job found in your search word (...)`.

## Endpoints the CLI does not use

| Endpoint | Why not |
| --- | --- |
| `/jobs.php?cat={n}` | Ignores `cat`; returns a mixed list of unrelated postings |
| `/jobsbycategory.php?cat={n}` | Same: the category parameter has no effect |
| `/govtjobs.php` | Government-only view; keyword search already covers it |
| `/employer/offer.php`, `/user/*` | Not job listings, and `/user/` is disallowed for crawlers |

Verified: `search.php?q=java`, `?q=spring` and `?q=developer` returned zero
rows on 2026-11-29, while `?q=programmer`, `?q=computer`, `?q=engineer` and
`?q=network` returned rows. The board's vocabulary is job titles, not
technologies — search on the title the employer would print.

## robots.txt (2026-11-29)

```
User-agent: *
Disallow: /admin/
Disallow: /cgi-bin/
Disallow: /editor/
Disallow: /images/
Disallow: /sort/
Disallow: /user/
```

Every path the CLI requests is outside those prefixes. No `Crawl-delay` is
declared; the CLI keeps to single requests with backoff on 429/5xx.

## Search result markup

Each posting is a `<tr>` with:

```html
<a class=link02 href="job_details.php?id=294233">Title</a>
<span class="HotJobsCompany">EMPLOYER NAME</span>
... Deadline: <strong>12 Dec, 2026</strong>
    <span class="detailsbox">Posting: 26 Nov, 2026</span>
```

The anchor's `href` is relative on search pages; the CLI normalises it to the
absolute detail URL. IDs are numeric and stable.

## Detail markup

The page prints each field on its own line, label first:

```
Position :
Technician QC/Quality Controller (QC)
Published On:
26 Nov, 2026
Source:
BDJobsToday.com Online Job Posting
Application Deadline:
12 Dec, 2026
<free text>
Organization Information
<employer block>
PrintView
```

The free text between the deadline value and `Organization Information` is the
circular's only requirement/instruction body. For newspaper circulars it is
often short ("Applicant must enclose his/her Photograph with CV"); online
postings carry longer text. The CLI keeps it as `description`.