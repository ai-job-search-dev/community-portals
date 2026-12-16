---
name: bdjobstoday-search
version: 1.0.0
description: >
  Make sure to use this skill whenever the user wants to search for jobs in
  Bangladesh, find Bangladeshi job circulars, look up a specific BDJobsToday
  posting, or asks anything about the Bangladesh job market — even if they don't
  mention bdjobstoday.com explicitly. Invoke for questions about open positions,
  vacancies, government and private circulars, hiring in Dhaka, Chattogram or any
  other Bangladeshi district, or when the user wants to find work in Bangladesh.
  Trigger phrases include: bd jobs today, bangladesh jobs, job circular
  bd, jobs in dhaka, jobs in chattogram, govt job circular, bangladesh
  government job, private job bangladesh, IT jobs bangladesh, software engineer
  job dhaka, bank job circular, NGO jobs bangladesh, "are there any jobs for X in
  Bangladesh", look up this BDJobsToday posting.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/bdjobstoday-search/cli/src/cli.ts *)
---

# BDJobsToday Search Skill

Search live Bangladeshi job circulars from BDJobsToday.com. No authentication
needed. The board aggregates newspaper circulars, government notices and online
postings, so it covers public-sector, private-sector and NGO hiring across the
country.

## When to use this skill

Invoke this skill when the user wants to:

- Search Bangladeshi job openings by job title, employer or education level
- Find government or newspaper circulars (published and deadline dates included)
- Read a specific posting's requirements and deadline
- Check the Bangladeshi market for a profession, before applying

Not covered: BDJobs.com (the largest BD board) sits behind a Cloudflare challenge
and cannot be fetched. This portal reads BDJobsToday.com only.

## Commands

### Search job listings

```bash
bun run .agents/skills/bdjobstoday-search/cli/src/cli.ts search --query "<text>" [flags]
```

Query syntax: space-separated words only — double quotes do not make a phrase and
there is no OR. A multi-word query is split into separate words (e.g.
`--query "software engineer"` searches those words, not the phrase).

Key flags:
- `--query <text>` / `-q <text>` — keyword search over position, employer and
  education. **Required.** Missing it exits with `MISSING_REQUIRED`.
- `--page <n>` — 1-indexed page of results (default 1)
- `--limit <n>` — cap results the CLI emits (client-side)
- `--format json|table|plain`

### Fetch full job detail

```bash
bun run .agents/skills/bdjobstoday-search/cli/src/cli.ts detail <id|url> [--format json|plain]
```

`id` is the numeric job ID from `search` results (e.g. `294233`). A full
`job_details.php?id=...` URL or the relative link a result row carries also works.

---

## How to use effectively

**Search on the words the board uses.** Postings are titled the way the employer
writes them, so `programmer` finds far more than `software engineer`, and
`computer` catches operator and typist roles alongside IT ones. Try several short
terms rather than one long one.

**Read the deadline before recommending a job.** A result usually carries the
circular's closing date, but `deadline` is null when that cell does not match.
Check for a missing deadline before recommending the job. Expired circulars
stay listed for a while.

**Natural workflow: `search` → `detail`.**
1. `search` to get IDs, employers and deadlines.
2. `detail <id>` for the source and the requirement text the page actually
   prints. On the postings checked, that text is only "Applicant must enclose
   his/her Photograph with CV", not the full circular.

**Government circulars dominate the board.** Expect many results for public
service, teaching, health and clerical posts. Filter by title when the user wants
private-sector or technology roles.

**Pagination is real.** A search with many matches returns a page of results and
links onward; pass `--page 2`, `--page 3` and so on.

---

## Usage examples

### Programmer roles

```bash
bun run .agents/skills/bdjobstoday-search/cli/src/cli.ts search \
  --query programmer \
  --format table
```

### Computer / IT-adjacent roles, first five

```bash
bun run .agents/skills/bdjobstoday-search/cli/src/cli.ts search \
  --query computer \
  --limit 5 \
  --format plain
```

### Engineer circulars, page 2

```bash
bun run .agents/skills/bdjobstoday-search/cli/src/cli.ts search \
  --query engineer \
  --page 2 \
  --format json
```

### Full detail for one posting

```bash
bun run .agents/skills/bdjobstoday-search/cli/src/cli.ts detail 294233 --format plain
```

---

## Output formats

| Format | Best for |
|--------|----------|
| `json` | Default — programmatic use, passing IDs to `detail` |
| `table` | Quick scanning of title, employer, deadline and posting date |
| `plain` | Reading one posting's detail |

All errors are written to **stderr** as `{ "error": "...", "code": "..." }` and the
process exits with code `1`.

---

## Notes

- Data comes from the public pages of `bdjobstoday.com`. This CLI requests only
  `/search.php` and `/job_details.php`, and does not follow redirects. Keep
  volume low; this is personal use, not bulk collection.
- Terms: no terms of use were found. `terms.php`,
  `terms-and-conditions.php`, `privacy.php`, `privacy-policy.php` and
  `about.php` all return 404, and no page links to terms (checked 2026-12-09).
  With no terms clause to quote and robots.txt disallowing none of the paths
  the CLI requests (see `url-reference.md`), the portal ships `enabled: true`.
  Recheck if the site publishes terms.
- The board has no per-posting location field, so `location` is always `null`.
  Circulars are national; read the employer or office line instead.
- Category browsing does not work: `jobs.php` and `jobsbycategory.php` ignore
  their `cat` parameter and return an unfiltered list, so the CLI does not offer
  a category flag.
- The detail page prints the source (e.g. "Daily Jugantor" or "BDJobsToday.com
  Online Job Posting") so a circular can be traced back to its newspaper.