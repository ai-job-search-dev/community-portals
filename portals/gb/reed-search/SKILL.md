---
name: reed-search
version: 1.0.0
description: >
  Use this skill to search Reed.co.uk, the largest general job board in the United
  Kingdom, covering every sector and seniority across UK towns and cities, with
  filters for location, search radius, posting age, permanent-only and
  remote-working roles. Broad UK-market coverage, heavy on recruitment
  agencies. Trigger phrases: UK jobs, reed jobs, reed.co.uk, jobs in London, jobs in
  Manchester, UK job search, permanent jobs UK, remote jobs UK, graduate jobs UK.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/reed-search/cli/src/cli.ts *)
---

# Reed.co.uk Search Skill

Search live UK job listings from **[Reed.co.uk](https://www.reed.co.uk)** via its
public search pages. No authentication, no API key, **zero runtime dependencies**.

## Access, robots.txt and terms

**Personal use only.** Reed's website terms (read 2026-12-12, reed.co.uk/policies)
let you copy material "for your own private or domestic purposes" and forbid
copying it for any commercial or business use. They also forbid overloading or
interfering with the site. They contain no clause against automated access.
Run this for your own job search, keep volume low (one request per search page
and one per `detail` call), and don't use it to collect listings in bulk.

**robots.txt** (read 2026-12-12) gives AnthropicBot an explicit `Allow: /`, and
the group it shares with `*` disallows `/api/`, `/handlers/`, `/linkclicked.html`,
`/salary-checker`, `/authentication/`, `/enquiries`, `/auth/error/`, parts of
`/courses/`, `/*buy?path`, and the parameters `?sourceInternal=`, `?directjob`,
`multipleParentSectorIds=` and `/jobs/*?*sortBy=`. This skill stays off all of
them: it only requests `/jobs` search and posting pages on `www.reed.co.uk`,
never sends `sortBy`, and refuses any other host or disallowed URL, including as a
redirect target, before a request is made.

> **There is also an official Reed API** at `reed.co.uk/developers`, which needs
> a free API key. This skill doesn't use it, to stay credential-free. If you'd
> rather have a supported contract than parsed markup, that is the upgrade path,
> and a keyed version would ship `enabled: false`.

## Commands

```bash
bun run .agents/skills/reed-search/cli/src/cli.ts search [-q "<keywords>"] [flags]
bun run .agents/skills/reed-search/cli/src/cli.ts detail <job id|url> [--format json|plain]
```

Query syntax: Reed parses boolean keywords. `OR` widens, `NOT` excludes, bare words and `AND` return nearly the same set, and a quoted phrase narrows slightly (London, 2026-12-12: `data scientist` 2,448, `"data scientist"` 2,443, `data AND scientist` 2,500, `data OR scientist` 6,833, `data NOT scientist` 4,252).

| Flag | Meaning |
|---|---|
| `--query`, `-q <text>` | Keywords. Reed matches title **and** description. |
| `--location`, `-l <text>` | UK town or city, e.g. `London`, `Manchester`. |
| `--proximity <miles>` | Radius around `--location`, 0 to 1000. Reed's own default is 10. |
| `--jobage <days>` | Card date within N days. The card date can be a later refresh, not the original posting date, and a card with no readable date is kept; see the notes below. |
| `--permanent` | Permanent roles only. |
| `--remote` | Remote-working roles only. |
| `--page <n>` | 1-indexed page, 1 to 1000. Reed pages server-side, ~25 per page. |
| `--limit`, `-n <n>` | Cap results emitted from the fetched page, 1 to 1000. |
| `--format <fmt>` | `json` (default), `table`, `plain`. |

## Usage examples

```bash
bun run .agents/skills/reed-search/cli/src/cli.ts search -q "data scientist" -l London --format table
bun run .agents/skills/reed-search/cli/src/cli.ts search -q python --remote --jobage 7 --format table
bun run .agents/skills/reed-search/cli/src/cli.ts search -q "research engineer" -l London --proximity 20 --format table
bun run .agents/skills/reed-search/cli/src/cli.ts search -q "machine learning" --permanent --page 2 --format table
bun run .agents/skills/reed-search/cli/src/cli.ts detail 57246865 --format plain
```

## Output formats

| Format | Best for |
|---|---|
| `json` (default) | Machine consumption; `/scrape` and `/rank` read this. |
| `table` | Scanning results in a terminal. |
| `plain` | Reading one posting (`detail` takes `json` or `plain` only). |

Errors go to stderr as `{ "error": "...", "code": "..." }` with exit code 1.
Unknown flags, a switch given a value (`--remote=no`), stray arguments and
out-of-range numbers are errors, never silently ignored.

Search results carry the contract fields plus `salary` (Reed's own free-text
string, e.g. `"£600 - £630 per day"` or `"Competitive salary"`) and `promoted`.
**`detail` additionally returns `deadline` and `employmentType`**, taken from the
posting's schema.org JSON-LD. Its JSON is the posting object itself, with the
contract fields at the top level. A posting that 404s gives `NOT_FOUND`; a page
that loads without JobPosting data gives `PARSE_FAILED`.

## Notes and quirks

- **`--limit` caps a page; it does not page for you.** Reed pages server-side, so
  `--limit 100` still returns at most one page (~25). Use `--page` to go deeper.
- **`--jobage` is enforced twice.** Reed's own filter only offers buckets
  (Today / 3 days / week / 2 weeks / month), so the CLI sends the tightest
  bucket that covers your request and then re-filters to the exact day count.
  Beyond 30 days, Reed's largest bucket, it sends no server filter and only
  re-filters, so older postings still come back. A card whose date is missing
  or can't be parsed is kept rather than dropped, so check `date` for `null`.
- **Search cards carry no description.** Reed only shows a teaser in the list.
  `detail` fetches the posting and reads its JSON-LD, which is where the full
  description, the real application deadline (`validThrough`) and the employment
  type live.
- **Promoted listings appear twice on a page** — once in the promoted slot and
  again in normal results, with the same job id. The CLI emits them once and
  keeps the `promoted` flag. Without that, `/scrape` would store one posting
  under two keys.
- **The `company` field is the recruiter, not always the employer.** Reed is
  heavily agency-populated; `"Sagacity"` may be the agency advertising on behalf
  of an unnamed client. Read the description before treating it as the employer.
- **Dates on search cards are relative and year-less** — `"1 hr ago"`,
  `"Yesterday"`, `"3 days ago"`, `"31 July"`. The CLI normalises all of these to
  ISO, rolling a bare date back a year when it would otherwise fall in the
  future. The card date can be a later refresh rather than the first posting
  (job 57246865: card 2026-12-04, `datePosted` 2026-08-17), and `--jobage`
  filters on it. `detail` returns Reed's original `datePosted`.
- **The detail URL's slug is decorative.** `/jobs/<anything>/<id>` serves the
  posting; only `/jobs/<id>` with no slug segment 404s. `detail` takes a bare id
  or a `reed.co.uk/jobs/<slug>/<id>` URL, and drops the URL's tracking parameters.
