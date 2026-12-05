---
name: into-design-systems-search
version: 1.0.0
description: >
  Use this skill whenever the user is looking for Design System roles, design
  tokens work, design engineering, or AI-adjacent product design jobs — anywhere
  in the world, and even if they never mention Into Design Systems by name. The
  board is a hand-verified, global directory of Design System roles for both
  designers and engineers, so it is the right source for a specialization search
  rather than a country search. Trigger phrases include: design systems jobs,
  design system role, design systems engineer, design systems designer, design
  tokens job, design engineer job, design ops job, component library role,
  Figma systems role, product designer design systems, staff design systems,
  AI design jobs, agentic design jobs, MCP design role, design system architect,
  into design systems, IDS jobs.
context: fork
enabled: true  # set to false to keep this portal installed but have /scrape skip it
allowed-tools: Bash(bun run .agents/skills/into-design-systems-search/cli/src/cli.ts *)
---

# Into Design Systems Search

Searches the [Into Design Systems](https://jobs.intodesignsystems.com) job board,
a curated, hand-verified directory of Design System roles worldwide. Unlike the
national portals in this framework, this one is scoped by **specialization**
rather than by country — use `--country` to narrow it to a market.

This is an MCP adapter: its Bun CLI calls the board's public, read-only MCP
server and normalises responses into the portal `search`/`detail` contract, so
`/scrape` can deduplicate, rank, and track these results alongside every other
portal. Do not replace it with page scraping. No account, key, or login.

## Commands

```bash
# Search — every flag is optional, but a query or country keeps results useful.
bun run .agents/skills/into-design-systems-search/cli/src/cli.ts search \
  --query "design systems" --country Germany --remote remote --jobage 14 --limit 20

# Read one posting by slug or by its Into Design Systems detail URL.
bun run .agents/skills/into-design-systems-search/cli/src/cli.ts detail \
  <slug-from-search> --format plain
```

Query syntax: one case-insensitive substring matched against title, company and
summary. Phrase quoting is not honoured — quote characters are matched literally.
No boolean operators, no negation, no wildcards, and no word-boundary matching, so
a multi-word query matches only as one contiguous run and word order matters —
`design tokens` matches postings that `tokens design` cannot. Send one phrase in
the order a posting would write it, and use separate searches instead of `OR`.

## Access and terms

Checked 2026-12-05. The adapter calls only the board's MCP endpoint and never
fetches a board page.

- `robots.txt` allows every path to every agent, and lists ClaudeBot, GPTBot and
  other agents under "AI / answer-engine crawlers (explicitly welcomed)".
- The [MCP page](https://jobs.intodesignsystems.com/mcp) invites agents to use the
  endpoint: "Connect Claude or Cursor once and your agent works with the whole
  board". It is free and needs no account.
- The [imprint](https://jobs.intodesignsystems.com/imprint) reserves the content:
  "All texts, images, and layouts on this website are protected by copyright. Any
  use or reproduction requires prior written permission from the author."
- The [terms](https://www.intodesignsystems.com/terms) ("Last updated: November
  2025") cover tickets, recordings and event content. They say nothing about the
  job board or automated access.

Use the results for your own job search and do not republish them.

### Examples

```bash
# Recent design-token and systems work, scanned quickly.
bun run .agents/skills/into-design-systems-search/cli/src/cli.ts search -q "design tokens" --jobage 14 --format table

# One market, one work arrangement.
bun run .agents/skills/into-design-systems-search/cli/src/cli.ts search --country Germany --remote hybrid --limit 50

# Remote-only senior roles across the whole board.
bun run .agents/skills/into-design-systems-search/cli/src/cli.ts search -q staff --remote remote --format table

# Read one posting. Slugs come from search and expire with the listing.
bun run .agents/skills/into-design-systems-search/cli/src/cli.ts detail <slug-from-search> --format plain
```

## Flags

| Flag | Meaning |
| --- | --- |
| `--query`, `-q` | Free text matched against title, company, and summary. |
| `--country`, `--location`, `-l` | One country or region, matched whole: `Germany`, `USA`, `EMEA`. |
| `--remote` | `remote`, `hybrid`, or `onsite`. Only postings that state one. |
| `--jobage <days>` | Posted within N whole days (lower bound). |
| `--before <YYYY-MM-DD>` | Posted before this day, exclusive (upper bound). |
| `--limit`, `-n` | 1–300, default 20. `300` covers the board today. |
| `--format` | `search`: `json` (default), `table`, `plain`. `detail`: `json` (default), `plain` — `table` is rejected. |

**There is no `--page`.** The board has no offset paging, so `meta.page` is
always `1`. When a search returns `"truncated": true`, repeat it with
`--limit 300`. If that is still truncated, narrow it with `--query` or `--country`.

A missing work type means the posting says nothing about the arrangement. That
is unknown, not a finding: never record such a role as onsite, and never drop it
from results for lacking the field. Report it as unstated.

## Output

`search --format json` follows the portal contract:

```json
{
  "meta": { "count": 20, "page": 1, "total": 128, "truncated": true, "withoutDetail": 4 },
  "results": [{ "id": "slug", "title": "…", "company": "…", "location": "…", "date": "YYYY-MM-DD", "url": "…" }]
}
```

`meta.withoutDetail` counts results whose `id` is `null`. The board holds some
listings without posting text; those have no slug and no detail page, so
**`detail` cannot read them** — but their title, company, location, date, and
apply URL are complete, so they are returned and worth ranking. Call `detail`
only on a result that has an `id`.

## Evidence

Use `detail` before making a fit claim. Quote requirements in the posting's own
words, preserve stated salary and currency exactly, and treat absent text, work
arrangement, salary, or company detail as unknown rather than as absent.

- `aiSkills: false` means the board has the posting text and found no AI skill.
  A listing without posting text is unknown, not false.
- `listingExpires` from `detail` is the board's own expiry date, computed 60
  days after posting. It is never an employer deadline.

For transport details, field normalisation, and error handling, read
[url-reference.md](url-reference.md).
