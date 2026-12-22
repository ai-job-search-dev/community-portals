# apsjobs.gov.au reference

Checked 2026-12-22. APSJobs is a Salesforce Experience Cloud site. Its pages load data from one
undocumented endpoint, which is what this CLI calls:

`POST https://www.apsjobs.gov.au/s/sfsites/aura?r=1&aura.ApexAction.execute=1`

Form fields: `message` (the action, below), `aura.context`, `aura.pageURI=/s/job-search`, `aura.token=null`.
The site accepts an empty `fwuid` and `loaded` in `aura.context`, so no page has to be fetched first.

The action is `aura://ApexActionController/ACTION$execute` on class `aps_jobSearchController`:

| Method | Params | Returns |
|---|---|---|
| `retrieveJobListings` | `filter`, a JSON **string** | `jobListingCount`, `jobListings[]` |
| `getJobDetails` | `jobId` | one listing, or the error `JOB_NOT_FOUND` |

The site's job page also calls `updatePageViewCount`, which writes. The CLI never calls it.

## Filter

| Field | Type | Notes |
|---|---|---|
| `searchString` | string | One character is an error. Also matches a vacancy number, such as `"VN-0775466"` |
| `state`, `category`, `classification` | list of strings | A bare string is an error; an unknown value returns 0 jobs |
| `offset` | number | Rows to skip, 15 returned |
| `offsetIsLimit` | boolean | `true` returns the first `offset` rows instead; not used |
| `daysInPast` | number | Returned 0 jobs for 1, 7, 30 and 365, so not used |

The CLI asks for up to three of these 15-row pages per `--page`, one after another, and stops as soon as it
has enough. `--jobage` is applied to
those rows by the CLI, ends the search at the first job past the cutoff, and drops undated jobs. That relies
on the board's newest-first order, which held over the first 90 rows; `meta.hasMore` is
`true` when matching rows were cut by `--limit`, or when the page ended before both the cutoff and the board's
last row, so older rows may still match.

## Query syntax check

Totals reported on 2026-12-22:

| Query | Total |
|---|---|
| `data analyst` | 14 |
| `"data analyst"` | 2 |
| `'data analyst'` | 14 |
| `"analyst data"` | 1 |
| `data OR analyst` | 251 |
| `data` / `analyst` | 239 / 28 |
| `data or analyst` (lower case) | 250 |
| `data NOT analyst` | 9 |
| `analy*` | 250 |
| `data-analyst` | 0 |
| `policy research` / `policy & research` | 179 / 58 |

Because of the last two rows, the CLI replaces hyphens, slashes and `&` between words with spaces, except
inside double quotes and in vacancy numbers.

## Listing fields read

`jobId`, `jobName`, `departmentName`, `jobLocation`, `jobPostedDate`, `jobCloseDate`, `jobClassification`,
`jobSalaryFrom`, `jobSalaryTo`, `positionInitiatives`, `jobType`, `jobStatus`, `jobCategory`, `vacancyNumber`, `officeArrangement`,
`jobContact`, `jobContactPhone`, `jobContactEmail`, `applicationURL`, and the rich-text fields
`jobDescription`, `jobDuties`, `jobEligibilityRequirements`, `jobNotes`. Multiple values are joined with `;`.
Listings already carry the full text; `search` leaves it out to stay short.
A public job link is `https://www.apsjobs.gov.au/s/job-details?Id=<jobId>`.
