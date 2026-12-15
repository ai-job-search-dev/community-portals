---
name: nhsjobs-search
version: 1.0.0
description: >
  Use this skill whenever the user wants to search for NHS jobs or UK health
  service vacancies, or look up a specific NHS Jobs advert. Covers NHS Jobs
  (jobs.nhs.uk), the national job board for the NHS in England and Wales:
  clinical, nursing, allied health, admin and clerical, estates, data, IT,
  finance, project and management roles across NHS trusts and health boards.
  Trigger phrases: NHS jobs, NHS vacancies, jobs at an NHS trust, hospital jobs
  in <UK place>, Band 5 / Band 7 / Agenda for Change jobs, health service jobs,
  look up this NHS Jobs advert.
context: fork
enabled: false  # NHS Jobs' terms limit downloading its content to personal, non-commercial extracts - read "Personal use only" below before setting true
allowed-tools: Bash(bun run .agents/skills/nhsjobs-search/cli/src/cli.ts *)
---

# NHS Jobs Search Skill

Search live vacancies on **NHS Jobs** (`jobs.nhs.uk`), the NHS's national job board for
England and Wales, and read a single advert in full. Search goes through the **public XML
feed** NHSBSA publishes for reuse; detail reads the advert's public page. No account, no
API key, **zero runtime dependencies** - it runs with just `bun`.

## ⚠️ Personal use only

Read on 2026-12-12:

- **The feed is published for reuse.** NHSBSA's *Self-Serve Job Adverts API* (V1.07,
  May 2026) says the search endpoint "returns all UK vacancies when no employer code is
  provided … It is intended that this end point can be used by website developers wishing
  to embed results within their own pages or make use of the data in some other way."
  No key is needed.
- **The site terms limit downloads to personal use.** The NHS Jobs candidate terms
  ([acceptable use](https://www.jobs.nhs.uk/candidate/acceptable-use), last updated
  22 July 2025): "You may print and download extracts from NHS Jobs for personal
  non-commercial use … And you agree not to: use the NHS Jobs for commercial purposes
  without obtaining our prior written agreement; or copy, reproduce, distribute,
  republish, download, display, post or transmit in any form or by any means any of the
  content on NHS Jobs except as permitted above."

So: use it for **your own job search**, keep volume low (a few searches and adverts at a
time), and don't use it commercially, republish adverts or collect data in bulk.

## robots.txt

`https://www.jobs.nhs.uk/robots.txt` serves an HTML "Service Domain Information" page
rather than a robots file (checked 2026-12-12), so no paths are disallowed. The skill only
requests the search feed (`/api/v1/search_xml`) and individual advert pages
(`/candidate/jobadvert/<reference>`), and talks to no other host.

## When to use this skill

- Find NHS vacancies by keyword, place and radius, newest first
- Filter by Agenda for Change band, staff group, contract type or working pattern
- Read an advert in full: band, salary, contract, working pattern, closing date, the job
  summary, main duties and the person specification

## Commands

### Search vacancies

```bash
bun run .agents/skills/nhsjobs-search/cli/src/cli.ts search [flags]
```

Query syntax: no operators and no phrase search - NHS Jobs OR-matches the words (`"data analyst"`, `data analyst` and `data OR analyst` all returned 2,908 results on 2026-12-12, `data` alone 2,894, `analyst` alone 66) and ignores quotes; use precise single words or filter with `--band` / `--staff-group`.

Key flags:
- `--query <text>` / `-q <text>` - keywords. Words are OR-matched, quotes ignored (see above).
- `--location <place>` / `-l <place>` - town, city or postcode, e.g. `"Plymouth"`, `"Leeds"`, `"PL1 2AB"`.
- `--distance <miles>` - radius around `--location`, 1-200. Needs `--location`.
- `--jobage <days>` - published within the last N days (sent as the feed's `publishedFrom` date).
- `--band <band>` - Agenda for Change band `2`, `3`, `4`, `5`, `6`, `7`, `8a`, `8b`, `8c`, `8d`, `9`, or `consultant`, `doctor-other`, `foundation-doctor`, `specialist`, `specialty-doctor`, `specialty-registrar`, `very-senior-manager`.
- `--staff-group <group>` - `admin`, `allied-health`, `clinical-services`, `estates`, `healthcare-scientists`, `medical`, `nursing`, `scientific-technical`, `students`.
- `--contract <type>` - `permanent`, `fixed-term`, `bank`, `locum`, `secondment`, `apprenticeship`, `honorary`, `nhs-reservist`, `training`, `voluntary`.
- `--pattern <pattern>` - `full-time`, `part-time`, `flexible-working`, `job-share`, `remote-working`, `compressed-hours`, `annualised-hours`, `term-time-hours`.
- `--sort <order>` - `newest` (default), `closing`, `salary-high`, `salary-low`, `distance` (needs `--location`).
- `--page <n>` - page number (1-indexed, 20 results per page).
- `--limit <n>` / `-n <n>` - cap results emitted from the page (client-side, 1-20: a page holds 20).
- `--format json|table|plain` - default `json`.

Each result carries `id` (the advert reference, pass it to `detail`), `title`, `company`
(the employer), `location`, `date` (published, YYYY-MM-DD), `url`, plus `salary`,
`closingDate`, `contractType`, `summary` (the feed's short snippet) and `vacancyId`.
`meta` carries `count`, `page`, `total` and `totalPages`. Missing values are `null`.

### Fetch an advert

```bash
bun run .agents/skills/nhsjobs-search/cli/src/cli.ts detail <reference|url> [--format json|plain]
```

`reference` is the `id` from `search` (e.g. `C9201-26-00134`). An NHS Jobs advert URL on
`www.jobs.nhs.uk`, `beta.jobs.nhs.uk` or `jobs.nhs.uk` works too; links to any other host are refused.
Returns band, pay scheme, salary, contract, working pattern, posting and closing dates, the
employer's own reference, the job summary, main duties, about-us text, responsibilities and
person specification (as `description` and as separate fields), the apply link, and
`applyState`: `open` (an http(s) apply link is present), `closed` (the page says the advert is
closed) or `unknown`, and `isActive` (false only when the advert is closed). A page with no
advert heading fails with `PARSE_FAILED`.

## Usage examples

```bash
# Data analyst roles within 20 miles of Plymouth, newest first
bun run .agents/skills/nhsjobs-search/cli/src/cli.ts search -q "data analyst" -l Plymouth --distance 20 --format table

# Band 7 project roles posted in the last week, anywhere
bun run .agents/skills/nhsjobs-search/cli/src/cli.ts search -q "project manager" --band 7 --jobage 7 --format table

# Part-time admin and clerical jobs in Leeds
bun run .agents/skills/nhsjobs-search/cli/src/cli.ts search -q administrator -l Leeds --staff-group admin --pattern part-time

# Permanent band 8a roles, closing soonest first
bun run .agents/skills/nhsjobs-search/cli/src/cli.ts search -q manager --band 8a --contract permanent --sort closing

# Full advert
bun run .agents/skills/nhsjobs-search/cli/src/cli.ts detail C9201-26-00134 --format plain
```

## Output formats

| Format | Best for |
|--------|----------|
| `json` | Default - programmatic use, passing references to `detail` |
| `table` | Quick human-readable scanning (`search`) |
| `plain` | Reading results or a single advert in full |

All errors are written to **stderr** as `{ "error": "...", "code": "..." }` and the process
exits with code `1`. Unknown, repeated and value-less flags, and values outside the lists
above, are errors - never silently ignored.

## Notes

- Coverage: NHS Jobs lists vacancies for NHS England and NHS Wales employers. NHS Scotland
  and Northern Ireland health boards use their own boards.
- The feed's `description` is a ~150-character snippet; use `detail` for the full advert.
- Some adverts put the full job description and person specification in attached documents
  (the page then says "please see supporting documents"); `detail` returns the page text only.
- The feed links adverts on `beta.jobs.nhs.uk`; results are normalised to `www.jobs.nhs.uk`,
  which serves the same path.
- The CLI retries 429/5xx with exponential backoff and jitter, honouring `Retry-After`.
