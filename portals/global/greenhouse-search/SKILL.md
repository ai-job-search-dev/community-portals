---
name: greenhouse-search
version: 1.0.0
description: >
  Use this skill whenever the user wants to search open jobs at any company that hosts its
  careers page on Greenhouse (job-boards.greenhouse.io or boards.greenhouse.io), filter a
  company's Greenhouse postings by keyword, location, department, or recency, or fetch the
  full description of a Greenhouse job URL. Trigger phrases include: greenhouse jobs,
  job-boards.greenhouse.io, boards.greenhouse.io, search greenhouse board, company jobs on
  greenhouse.
context: fork
enabled: false  # Generic ATS portal - opt-in; enable when tracking companies on Greenhouse
allowed-tools: Bash(bun run .agents/skills/greenhouse-search/cli/src/cli.ts *)
---

# Greenhouse Search Skill

Search live job listings on any company's public Greenhouse job board via Greenhouse's
official public Job Board API (`boards-api.greenhouse.io`). No authentication needed,
**zero runtime dependencies** - it runs with just `bun`.

Because Greenhouse is an applicant tracking system (ATS) rather than a single aggregated
board, `search` takes a `--company <board-token>` parameter (the slug in
`https://job-boards.greenhouse.io/<board-token>`).

## Personal use, low volume

Per Greenhouse's Job Board API documentation (`docs.greenhouse.io/job-board.html`,
checked 2026-12-27), read (`GET`) endpoints on `boards-api.greenhouse.io` are public
without authentication and *"Requests may be rate limited for security and traffic
reasons"* (only `POST` application submission requires an API key).
`boards-api.greenhouse.io/robots.txt` (checked 2026-12-27) only disallows `/embed/`.
Resulting scope: use this CLI strictly for low-volume, read-only personal job search, not
bulk harvesting or commercial aggregation. The CLI contacts only
`https://boards-api.greenhouse.io/v1/boards/...`, refuses every other host including via
redirects, never submits applications, backs off on `429`/`5xx`, and sends an honest
personal-tool User-Agent.

## When to use this skill

- Search open roles at any company using Greenhouse by passing its board token (`--company`)
- Filter a company's open roles by keyword, location, department, or recency (`--jobage`)
- Fetch the full, cleaned description and metadata of any Greenhouse job board URL

## Commands

### Search job listings for a company

```bash
bun run .agents/skills/greenhouse-search/cli/src/cli.ts search --company <board-token> [flags]
```

Key flags:

- `--company <token>` / `-c <token>` (required) - Greenhouse board token from the company's
  careers URL (for example `stripe`, `deepintent`, `airbnb`).
- `--query <text>` / `-q <text>` - Case-insensitive substring matched within each
  individual field: title, location, or department name.
- `--location <text>` / `-l <text>` - Case-insensitive substring matched against the job's
  location string (for example `"Pune"`, `"Remote"`, `"London"`).
- `--department <text>` / `-d <text>` - Case-insensitive substring matched against
  department names returned by the board.
- `--jobage <days>` - Only postings updated within the last N days.
- `--limit <n>` / `-n <n>` - Cap the number of results emitted after filtering.
- `--format json|table|plain` - Output format (default `json`).

Query syntax: no phrase quoting and no boolean operators (no `OR`, `AND`, or `-exclude`).
The entire `--query` value is matched as one case-insensitive substring within a single
field (title, location, or department name) and will not match across field boundaries.

### Fetch full job detail

```bash
bun run .agents/skills/greenhouse-search/cli/src/cli.ts detail <url-or-board/id> [--company <board-token>] [--format json|plain]
```

Accepts any of:

- A full Greenhouse job URL (`https://job-boards.greenhouse.io/<board>/jobs/<id>`,
  `https://job-boards.eu.greenhouse.io/<board>/jobs/<id>`,
  `https://boards.greenhouse.io/<board>/jobs/<id>`, or
  `https://boards.eu.greenhouse.io/<board>/jobs/<id>`)
- `<board>/<id>` (for example `deepintent/6241731004`)
- Numeric `<id>` paired with `--company <board>`

## Usage examples

```bash
# Search Software Engineer roles on a company's Greenhouse board
bun run .agents/skills/greenhouse-search/cli/src/cli.ts search -c deepintent -q "Software" -l Pune --format table

# Filter by department and recency
bun run .agents/skills/greenhouse-search/cli/src/cli.ts search -c deepintent -d Engineering --jobage 14 --format table

# Fetch full description for a specific Greenhouse posting URL
bun run .agents/skills/greenhouse-search/cli/src/cli.ts detail "https://job-boards.greenhouse.io/deepintent/jobs/6241731004" --format plain
```
