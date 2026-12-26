---
name: rozee-search
version: 1.0.0
description: >
  Use this skill to search Rozee.pk, Pakistan's largest job board, for jobs in
  Karachi, Lahore, Islamabad, Rawalpindi and every other Pakistani city, across
  all sectors and seniorities, with filters for city and posting age. Results
  carry the full description, skills, experience, salary when posted and the
  apply-by date. Trigger phrases: Pakistan jobs, jobs in Pakistan, rozee,
  rozee.pk, jobs in Karachi, jobs in Lahore, jobs in Islamabad, Pakistani job
  search, naukri Pakistan, نوکری, نوکریاں, ملازمت, کراچی میں نوکری, لاہور میں نوکری.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/rozee-search/cli/src/cli.ts *)
---

# Rozee.pk Search Skill

Search live Pakistani job listings from **[Rozee.pk](https://www.rozee.pk)** via
its public search pages. No authentication, no API key, **zero runtime dependencies**.

## Access, robots.txt and terms

**Personal use only.** Rozee's Terms and Conditions (read 2026-12-20,
rozee.pk/site/termsConditions) say, under *5. Acceptable use*: "Do not post
unlawful, infringing, deceptive or abusive content, collect unauthorised fees,
scrape profiles, send spam or misuse another person's information." Under
*6. Content* they add: "do not sell, modify, reproduce, republish, distribute,
display or commercially reuse protected material, including on another site or
network." The scraping ban covers people's **profiles**, which this skill never
touches. No clause bans automated reading of job listings. Use it for your own
job search, keep volume low (one request per search page and one per `detail`
call), and never republish or resell what it returns.

**robots.txt** (read 2026-12-20) disallows `/rozee-a/`, `/rozee-b/`, `/page/`,
`/ar/`, `/inc/`, `/symbol/`, `/hiring/`, `/people/`, `/UR/`, `/ZH/`, the `/EN/`
variants and the beta/demo paths for every agent, and blocks ahrefsbot and
checkmarknetwork outright. This skill only ever requests `/job/jsearch/...` on
`www.rozee.pk`, and refuses any other host or path, including as a redirect
target, before a request is made.

**Bot protection.** A burst of requests (about six in a minute during testing)
gets a Cloudflare challenge (HTTP 403) for a minute or two. The CLI reports that
as `REQUEST_FAILED` and never tries to get around it. Wait, then retry.

## Commands

```bash
bun run .agents/skills/rozee-search/cli/src/cli.ts search -q "<keywords>" [flags]
bun run .agents/skills/rozee-search/cli/src/cli.ts detail <posting url|permalink> [--format json|plain]
```

Query syntax: no phrase matching and no operators. Double quotes, single quotes and reversed word order all return the same total as the bare words (2026-12-20: `data analyst` 62, `"data analyst"` 62, `'data analyst'` 62, `"analyst data"` 62), and `python OR java` returns no results at all. Send plain words only.

| Flag | Meaning |
|---|---|
| `--query`, `-q <text>` | Keywords (required). Rozee matches title, company, skills and description. |
| `--location`, `-l <city>` | Pakistani city name (`Karachi`, `Lahore`, `Islamabad`, ... 575 cities) or a numeric Rozee city id. |
| `--jobage <days>` | Keep postings first listed within N days. Rozee has no age parameter, so this trims the fetched page. |
| `--page <n>` | 1-indexed page, 1 to 500. Rozee pages server-side, 20 per page. |
| `--limit`, `-n <n>` | Cap results emitted from the fetched page, 1 to 20. |
| `--format <fmt>` | `json` (default), `table`, `plain`. |

## Usage examples

```bash
bun run .agents/skills/rozee-search/cli/src/cli.ts search -q python -l Karachi --format table
bun run .agents/skills/rozee-search/cli/src/cli.ts search -q "data analyst" -l Lahore --jobage 7 --format table
bun run .agents/skills/rozee-search/cli/src/cli.ts search -q "ai engineer" -l Islamabad --format table
bun run .agents/skills/rozee-search/cli/src/cli.ts search -q accountant --page 2 --format table
bun run .agents/skills/rozee-search/cli/src/cli.ts detail https://www.rozee.pk/python-programming-teacher-karachi-jobs-2021814 --format plain
```

## Output formats

| Format | Best for |
|---|---|
| `json` (default) | Machine consumption; `/scrape` and `/rank` read this. |
| `table` | Scanning results in a terminal. |
| `plain` | Reading one posting (`detail` takes `json` or `plain` only). |

Errors go to stderr as `{ "error": "...", "code": "..." }` with exit code 1.
Unknown flags, unknown cities, stray arguments and out-of-range numbers are
errors, never silently ignored.

Search JSON has `meta.total` (Rozee's own match count) next to `count` and
`page`. Each result carries the contract fields plus `employmentType`,
`experience`, `salaryMin`/`salaryMax`/`currency` (when the employer published
them, else `null`), `deadline` (apply-by date), `skills`, `source` and the full
`description`.

## Notes and quirks

- **Most listings are aggregated.** Rozee now fills its results with jobs from
  other boards (Indeed, BeBee, Bayt.com, Mustakbil, Workable, RozeeGPT) and
  `source` names the origin. Opening a posting URL in a browser redirects to
  r.rozeegpt.ai and on to the original board, where you apply.
- **`detail` reads the search payload, not the posting page.** Posting pages
  302 off-site, so `detail` searches the permalink's words (company + title) and
  returns the match. It needs the `url` from search output (or its
  `<slug>-jobs-<id>` permalink); a bare numeric id can't be resolved
  (`BAD_ID`). A posting that has closed gives `NOT_FOUND`.
- **`employmentType` is whatever Rozee filed under "type".** That is sometimes a
  contract type (`Full Time/Permanent`) and sometimes a shift (`First Shift (Day)`).
- **Multi-city postings** report `location` as `All Cities` or a comma list.
- **`--limit` caps a page; it does not page for you.** Use `--page` to go deeper.
- **`--jobage` filters on `created_at`**, the first listing date. Rozee's own
  "posted" label can be a later refresh.
- **A hidden employer** (`hideCompany: Y`) gives `company: null`.
