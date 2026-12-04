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
  Trigger phrases include: bdjobs, bd jobs today, bangladesh jobs, job circular
  bd, chakri, jobs in dhaka, jobs in chattogram, govt job circular, bangladesh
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

- Search Bangladeshi job openings by title, skill, employer or education level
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
there is no OR (e.g. `--query "software engineer"` matches postings containing
either word).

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

**Read the deadline before recommending a job.** Every result carries the
circular's closing date; expired circulars stay listed for a while.

**Natural workflow: `search` → `detail`.**
1. `search` to get IDs, employers and deadlines.
2. `detail <id>` for the full requirement text and source.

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

- Data comes from the public pages of `bdjobstoday.com`; `robots.txt` allows
  `/search.php`, `/jobs.php` and `/job_details.php`, and this CLI requests
  nothing else. Keep volume low; this is personal use, not bulk collection.
- The board has no per-posting location field — circulars are national, and the
  employer or office name is the only location signal.
- Category browsing does not work: `jobs.php` and `jobsbycategory.php` ignore
  their `cat` parameter and return an unfiltered list, so the CLI does not offer
  a category flag.
- `location` is always `null` in results; read the employer line instead.
- The detail page prints the source (e.g. "Daily Jugantor" or "BDJobsToday.com
  Online Job Posting") so a circular can be traced back to its newspaper.