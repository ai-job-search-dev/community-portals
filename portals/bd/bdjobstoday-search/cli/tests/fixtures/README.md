# Test fixtures

Both files are trimmed excerpts of live BDJobsToday pages, captured on
2026-11-29 (search) and 2026-12-06 (detail). They are checked in so the parser
tests never touch the network.

| File | Source | Trimmed how |
| --- | --- | --- |
| `search-results.html` | `https://bdjobstoday.com/search.php?q=engineer` | First ~7 KB of the result table, three postings |
| `detail.html` | `https://bdjobstoday.com/job_details.php?id=294233` | From the employer `<h1>` through the Organization Information block, ending at the company-jobs form |

The markup is unchanged apart from being cut down; a comment at the top of each
file records the URL and capture date. If the board changes its layout, recapture
with the same selection and `curl` user agent rather than hand-editing the HTML.