---
name: apsjobs-search
version: 1.0.0
description: >
  Search current Australian Government (Australian Public Service, APS) vacancies in every
  state and territory on APSJobs (apsjobs.gov.au), and read a vacancy in full. Invoke for APS
  jobs, federal or Commonwealth government jobs in Australia, public service jobs in Canberra,
  APS3 to APS6, EL1, EL2 or SES roles, or government ICT jobs. Trigger phrases: APS jobs,
  APSJobs, Australian Government jobs, public service vacancies, "APS4 jobs in Canberra",
  look up this apsjobs.gov.au vacancy.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/apsjobs-search/cli/src/cli.ts *)
---

# APSJobs Search Skill

Searches live Australian Government vacancies on [APSJobs](https://www.apsjobs.gov.au), run by the
Australian Public Service Commission. No login, no API key, zero runtime dependencies. It does not
cover state, territory or council jobs.

## Terms and robots.txt

**Use it for your own job search, and keep volume low.** From the
[terms](https://www.apsjobs.gov.au/s/terms-and-conditions), read 2026-12-22: "only use the website and
its information in a manner consistent with your recruitment activity or the recruitment of Australian
Government employees generally", and "Material displayed on APSJobs is subject to copyright. No
unauthorised use is permitted." They have no clause against automated access.

`robots.txt` (read 2026-12-22) says `Allow: /` for all robots and disallows only
`*/secur/forgotpassword.jsp?*`. The skill sends requests to one address, the search service that the
site's own pages use, and only reads.

## Commands

```bash
bun run .agents/skills/apsjobs-search/cli/src/cli.ts search [flags]
bun run .agents/skills/apsjobs-search/cli/src/cli.ts detail <id|url> [--format json|plain]
```

Query syntax: every word must match; double quotes inside the argument narrow to a phrase, word order included; `OR` between terms works; single quotes are ignored; the words `or`, `and` and `not` act as operators in any case and `*` ends a word stem, so leave them out of plain terms; other punctuation is ignored, so `C++` searches for `C`.

| Flag | Meaning |
|---|---|
| `--query`, `-q <text>` | Words to match anywhere in the vacancy, including its description. At least two characters. |
| `--location`, `-l <state>` | `ACT`, `NSW`, `NT`, `QLD`, `SA`, `TAS`, `VIC`, `WA` or `International`. For a city, add it to `--query`. |
| `--category <name>` | APSJobs category, or a part that fits only one, such as `ict` or `finance`. |
| `--level <codes>` | `APS1` to `APS6`, `EL1`, `EL2`, `SES1` to `SES3`. Separate several with commas. |
| `--jobage <days>` | Posted within N days, counted in Canberra calendar days. Jobs without a readable posting date are left out. |
| `--page <n>` | 1-indexed, 45 per page, newest first. |
| `--limit`, `-n <n>` | Cap the results shown, up to 45. The board sends 15 at a time, so 20 takes two requests. |
| `--format json\|table\|plain` | Default `json`. `detail` takes `json` or `plain`. |

## Examples

```bash
bun run .agents/skills/apsjobs-search/cli/src/cli.ts search --category ict -l ACT --level aps4,aps5 --format table
bun run .agents/skills/apsjobs-search/cli/src/cli.ts search -q '"service desk"' --format table
bun run .agents/skills/apsjobs-search/cli/src/cli.ts search -q "policy officer" -l VIC --jobage 14 --format table
bun run .agents/skills/apsjobs-search/cli/src/cli.ts search -q "Townsville" --level aps3,aps4 --format table
bun run .agents/skills/apsjobs-search/cli/src/cli.ts detail a05OY00000SNk5FYAT --format plain
```

## Notes

- **Check `initiatives` before recommending a job.** "Identified Indigenous Position", "Affirmative Measure
  vacancy" and "APS Employees Only" limit who may apply, and the advertisement does not always repeat it.
  Table and plain output mark these jobs with `*`.
- `meta.hasMore` is `true` when more jobs may match. Raise `--limit` first: `--page 2` always starts at the
  46th job, whatever the limit.
- Results also carry `classification`, `salary`, `employmentType`, `category`, `deadline` (the closing
  date) and `vacancyNumber`. `detail` adds `description`, `contact`, `officeArrangement` and `applyUrl`.
- `meta.total` is `null` with `--jobage`, because the board's count ignores posting age.
- Temporary employment registers stay open for months, so an old posting date can still be a live vacancy.
  They usually fall outside `--jobage 14`; search `-q "employment register"` to see them.
- For graduate programs use `--category graduate`.
- A job open in several states matches each of them.
- APSJobs publishes nothing new over the Christmas closure (17 December 2026 to 4 January 2027).
- Errors go to stderr as `{ "error": "...", "code": "..." }` with exit code 1.
