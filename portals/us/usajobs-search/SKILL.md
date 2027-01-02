---
name: usajobs-search
version: 1.0.0
description: >
  Use this skill to search for US federal government job openings across all
  agencies (FBI, NASA, DoD, State Department, VA, USPS, etc.), filter by
  location, keyword, posting age, and remote work. Covers all civilian federal
  positions across all 50 states, territories, and remote roles. Requires a
  USAJOBS developer API key — request one at developer.usajobs.gov/apirequest.
  Trigger phrases: federal job, government job, agency hiring, USA jobs,
  civil service, federal position, work for the government.
context: fork
enabled: false  # data.usajobs.gov/robots.txt disallows the API path; keep off until permission is confirmed (see "robots.txt and terms")
allowed-tools: Bash(bun run .agents/skills/usajobs-search/cli/src/cli.ts *)
---

# USAJobs Search Skill

Search live federal job listings from [USAJobs.gov](https://www.usajobs.gov) — the
official job board for US federal government civilian positions. Covers **all executive
branch agencies** and many legislative/judicial branch roles.

> This portal calls the [USAJOBS Developer API](https://developer.usajobs.gov), which
> requires a registered API key. Before enabling it, read
> [robots.txt and terms](#robotstxt-and-terms): `data.usajobs.gov/robots.txt` disallows
> every path, including the API this skill calls.

## Setup (one-time)

1. Request a key at **[developer.usajobs.gov/apirequest](https://developer.usajobs.gov/apirequest/)**.
   The form asks for your name, email, phone, company or agency, and a short description
   of your use, and you must accept the API terms. The developer docs don't say how the
   key is delivered or how long issuing it takes.
2. Set both values as environment variables. USAJOBS requires the key as the
   `Authorization-Key` header and your registration email as the `User-Agent` header
   ([authentication guide](https://developer.usajobs.gov/guides/authentication)):
   ```bash
   export USAJOBS_API_KEY="the-key-usajobs-issued-you"
   export USAJOBS_EMAIL="the-email-you-registered-with@example.com"
   ```
3. Leave `enabled: false`. `data.usajobs.gov/robots.txt` disallows the API path this skill
   calls, and permission for registered API clients has not been confirmed (see
   [robots.txt and terms](#robotstxt-and-terms)). This step changes only once that
   permission is documented here.

## When to use this skill

- Search for federal job openings in a location or remotely
- Filter by posting age, remote work, or keyword (title, skill, agency name)
- Get a posting's summary, full announcement text (duties, requirements, how to apply)
  and application link

## Commands

### Search job listings

```bash
bun run .agents/skills/usajobs-search/cli/src/cli.ts search [flags]
```

Query syntax: per the [Search API reference](https://developer.usajobs.gov/api-reference/get-api-search),
`Keyword` "will search for all of the words specified (or synonyms of the word) throughout
the job announcement", so every word must match, in any order, and synonyms may widen the
results. The docs say nothing about phrase quoting or operators (`OR`, `-word`, wildcards),
and this has not been tested live, so send plain words: treat quote characters and
operators *inside* the keyword as unsupported. Shell quotes that keep a multi-word keyword
together (`-q "software engineer"`) are fine; the shell removes them before the CLI sees
the value.

Key flags:
- `--keyword <text>` / `-q <text>` — keywords (title, skill, agency). Optional.
- `--location <text>` / `-l <text>` — city, state, or region. Optional for nationwide search.
- `--days <n>` — posted within the last N days (1–60; the API's `DatePosted` range). Omit for all.
- `--remote` — filter to remote/telework-eligible positions only.
- `--per-page <n>` / `-n <n>` — results per page (1–500, default 25).
- `--page <n>` — page number (1-indexed).
- `--limit <n>` — cap total results emitted (client-side).
- `--format json|table|plain` — default `json`.

### Fetch full job detail

```bash
bun run .agents/skills/usajobs-search/cli/src/cli.ts detail <id|url> [--format json|plain]
```

`id` is the announcement number (`PositionID`, e.g. `USGS-DEF-CA-26-00001`), the numeric
control number (`MatchedObjectId`) from search results, or a full
`https://www.usajobs.gov/job/<number>/` URL.

The Search API has no lookup-by-ID parameter, so `detail` sends the ID as a `Keyword`
search and keeps only a result whose `MatchedObjectId` or `PositionID` equals it exactly;
it never falls back to a different posting. USAJOBS does not document that `Keyword`
matches these IDs, and this has not been verified live, so `detail` can return
`NOT_FOUND` for a valid ID. In that case open the posting's `url` from the search results.

`detail` returns the short `summary` plus a `description` assembled from the
announcement's long-text sections that the search response carries (major duties, key
requirements, requirements, education, evaluation, required documents, how to apply,
what to expect next, benefits, other information). Empty sections are omitted.

## Usage examples

```bash
# Software engineer roles in California
bun run .agents/skills/usajobs-search/cli/src/cli.ts search -q "software engineer" -l "California" --format table

# Remote cybersecurity roles posted this week
bun run .agents/skills/usajobs-search/cli/src/cli.ts search -q "cybersecurity" --remote --days 7 --format table

# All federal jobs in Texas, most recent first
bun run .agents/skills/usajobs-search/cli/src/cli.ts search -l "Texas" --days 30 --format table

# Nationwide search, no filters
bun run .agents/skills/usajobs-search/cli/src/cli.ts search -q "data scientist" --format json

# Full detail for a specific job
bun run .agents/skills/usajobs-search/cli/src/cli.ts detail USGS-DEF-CA-26-00001 --format plain
bun run .agents/skills/usajobs-search/cli/src/cli.ts detail https://www.usajobs.gov/job/789456123/ --format plain
```

## Output formats

| Format | Best for |
|--------|----------|
| `json` | Default — programmatic use, passing IDs to `detail` |
| `table` | Quick human-readable scanning |
| `plain` | Reading a single job's full detail (`detail` command) |

All errors are written to **stderr** as `{ "error": "...", "code": "..." }` and the
process exits with code `1`.

## robots.txt and terms

Checked 2026-12-05.

- **robots.txt.** `https://data.usajobs.gov/robots.txt`, the API host this skill calls,
  reads in full:
  ```
  User-agent: *
  Disallow: /
  ```
  That covers `/api/search`, the only path this skill requests. The developer docs do not
  say whether it is meant to apply to registered API clients. This skill requests nothing
  from `www.usajobs.gov`; it only returns posting URLs there.
- **Terms.** The [USAJOBS API Terms of Service](https://developer.usajobs.gov/guides/terms-of-service)
  carry no effective or last-updated date; quoted as retrieved on 2026-12-05.
  - Sec. 2, Public Data, which "includes the Search, Historic JOA, Announcement Text, and
    public code-list endpoints": "Public Data may be copied, stored, reformatted, adapted,
    analyzed, published, redistributed, and used for lawful commercial or noncommercial
    purposes. Prior OPM approval is not required."
  - Sec. 2: "OPM encourages users to identify USAJOBS as the source, link to the current
    official job announcement, include the date on which the data was retrieved, and
    disclose that an unofficial product or service is not operated, sponsored, approved,
    or endorsed by OPM." Every result carries its `usajobs.gov` URL.
  - Sec. 4: you may not "Share or transfer API credentials or permit their use by an
    unauthorized person;", "Circumvent authentication requirements, rate limits, or other
    technical safeguards;", or "disrupt, degrade, or impose an unreasonable burden on
    USAJOBS systems or networks;". Keep your key to yourself.
  - Sec. 6: "OPM may establish or revise rate limits, transaction quotas, response-size
    limits, and other technical limits [...] OPM may implement immediate limits without
    advance notice when reasonably necessary to address security, misuse, or availability
    concerns."
- **Rate limits.** The [rate-limiting guide](https://developer.usajobs.gov/guides/rate-limiting)
  documents only a "Maximum of 500 rows per page" and a "Maximum of 10,000 rows per query"
  for the Search API; no per-key request quota is published. The CLI makes one request
  per page, fetches extra pages only to satisfy `--limit`, and backs off exponentially on
  429/5xx (up to 5 retries).

This skill ships `enabled: false` because it needs an API key and because of the
robots.txt conflict above. Do not enable it until permission for registered API clients
is confirmed and documented in this section.

## Notes

- Data is from the official USAJOBS REST API — structured JSON, no HTML scraping.
- Job IDs take two forms: a human-readable position ID (`AGENCY-LOC-YY-NNNNN`) and
  a numeric `MatchedObjectId` that appears in usajobs.gov URLs.
