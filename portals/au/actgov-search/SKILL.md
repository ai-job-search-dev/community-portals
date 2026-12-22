---
name: actgov-search
version: 1.0.0
description: >
  Search current ACT Government (ACT Public Service, ACTPS) vacancies in Canberra from
  the official jobs.act.gov.au feed. Invoke for ACT Government jobs, Canberra public
  service jobs, Digital Canberra, Canberra Health Services, ASO3 or ASO4 roles, or ICT
  jobs in Canberra. Trigger phrases: ACT Government jobs, ACTPS vacancies, jobs in
  Canberra, "any ACT Government IT jobs", look up this jobs.act.gov.au posting.
context: fork
enabled: false  # the site's terms allow copying for personal use only - read "Terms and robots.txt" below before setting true
allowed-tools: Bash(bun run .agents/skills/actgov-search/cli/src/cli.ts *)
---

# ACT Government Jobs Search Skill

Searches every current ACT Government vacancy through the RSS feed the site publishes.
No login, no API key, zero runtime dependencies. It does not cover Commonwealth (APS) jobs.

## Terms and robots.txt

**Personal use only.** From the site's [copyright statement](https://www.jobs.act.gov.au/copyright), read
2026-12-22: "You may download, display, print and copy, any material at this website, in unaltered form
only, for your personal use or for non-commercial use within your organisation. Except as permitted above
you must not copy, adapt, publish, distribute or commercialise any material contained on this site without
the ACT Government's permission." If your own job search fits that, set `enabled: true` above.

`robots.txt` (read 2026-12-22) allows the RSS feed and posting pages, the only two things this skill
requests, with `Crawl-delay: 20`. It disallows `/search`, `/opportunities/find-an-opportunity` and
`/archived-jobs`, among others, and the skill stays off all of them.

## Commands

```bash
bun run .agents/skills/actgov-search/cli/src/cli.ts search [flags]
bun run .agents/skills/actgov-search/cli/src/cli.ts detail <id|url> [--format json|plain]
```

Query syntax: every word must match the title, classification or agency; quotes and OR are not supported.

**For `/scrape` when the user wants IT work: run `search --ict --jobage 14` once instead of one
call per plain term.** ACT Government job names rarely match phrases like "Service Desk Analyst",
so term-by-term searches miss roles that `--ict` finds.

| Flag | Meaning |
|---|---|
| `--query`, `-q <text>` | Words to match. The feed has no description text, so only title, classification and agency are searched. |
| `--ict` | IT jobs only, recognised by an Information Technology classification or an IT job title. |
| `--jobage <days>` | Posted within N days. |
| `--page <n>` | 1-indexed, 50 per page. |
| `--limit`, `-n <n>` | Cap the results shown. |
| `--format json\|table\|plain` | Default `json`. `detail` takes `json` or `plain`. |

There is no location flag: every job is ACT Government, so `location` is always "Canberra, ACT".

## Examples

```bash
bun run .agents/skills/actgov-search/cli/src/cli.ts search --ict --jobage 14 --format table
bun run .agents/skills/actgov-search/cli/src/cli.ts search -q "administrative officer class 3" --format table
bun run .agents/skills/actgov-search/cli/src/cli.ts search -q "digital canberra" --format table
bun run .agents/skills/actgov-search/cli/src/cli.ts detail digital-canberra/temporary/73102 --format plain
```

## Notes

- Results also carry `classification`, `salary`, `employmentType` and `deadline` (the closing date).
- `--ict` can miss an IT role with a general classification and an unusual title. Use `-q` to look wider.
- The site asks crawlers to wait 20 seconds between requests. Searches share one feed download for
  15 minutes; space out `detail` calls and only run them for jobs worth reading.
- Errors go to stderr as `{ "error": "...", "code": "..." }` with exit code 1.
