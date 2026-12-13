---
name: workwithindies-search
version: 1.0.0
description: >
  Use this skill whenever the user wants to search for jobs at independent
  (indie) game studios on Work With Indies - indie game programmer, Unity or
  Godot developer, game designer, artist, audio, community and marketing roles,
  mostly remote ("work from Anywhere") - or look up a Work With Indies posting.
  Trigger phrases: indie game jobs, indie studio hiring, work with indies, remote
  indie gamedev jobs, small game studio jobs, "any indie game jobs for a Unity
  developer"; Spanish: empleos en estudios indie, trabajo en videojuegos indie,
  estudios independientes de videojuegos.
context: fork
enabled: false  # Work With Indies' terms forbid scraping its content - ships opt-in; read "Terms: off by default" below before setting true
allowed-tools: Bash(bun run .agents/skills/workwithindies-search/cli/src/cli.ts *)
---

# Work With Indies Search Skill

Search the newest job postings on [Work With Indies](https://www.workwithindies.com), a
board for jobs with independent game developers. Most postings are remote ("work from
Anywhere" or a time-zone band). No authentication, no API key, **zero runtime
dependencies**: it runs with just `bun`.

## Terms: off by default

The board's [terms](https://www.workwithindies.com/terms) (last updated November 24, 2025,
checked 2026-12-05) say, under Prohibited Uses: "you are prohibited from using the site or
its content: [...] (i) to spam, phish, pharm, pretext, spider, crawl, or scrape". The clause
covers the content as well as the site, so it applies to the RSS feed too. This portal
therefore ships with `enabled: false`. Personal use is not an exception to that clause: do
not enable it without explicit permission from Work With Indies. If you have that
permission, keep volume low and do not republish or store the results.

## Feed only

When enabled, this skill reads **only the public RSS feed** the site links in its own footer
(`/careers/rss.xml`) and never fetches or parses the site's pages. That has two consequences:

- Coverage is the **newest 100 postings** (about 6-8 weeks). Older postings that are still
  open are not visible to this skill.
- `detail` returns the feed entry: the one-paragraph summary and tags, not the full
  description. Open the posting URL to read the rest.

## Commands

### Search job listings

```bash
bun run .agents/skills/workwithindies-search/cli/src/cli.ts search [-q "<keywords>"] [flags]
```

Query syntax: matched client-side over title, company, location, summary and tags; every bare word must appear (anchored to a word start, case-insensitive), double quotes make an exact phrase with word order kept that must sit within one field or tag (also anchored to a word start, so `"unity dev"` matches "Unity Developer"), a leading minus excludes a term; no OR.

Key flags:
- `--query <text>` / `-q <text>` - keywords. Optional: with no query, every feed posting is a candidate.
- `--category <slug>` / `-c <slug>` - only postings tagged with one category: `art-animation`, `audio`, `business`, `design`, `marketing`, `production`, `programming`, `qa-cs`, `writing`.
- `--location <text>` / `-l <text>` - substring of where the job can be done from: `Anywhere`, `Europe`, `PT`, `Copenhagen`.
- `--jobage <days>` - posted within N days. Feed items without a parsable date are dropped, since their age is unknown, and so are items dated in the future.
- `--page <n>` - page of the filtered list (25 per page; the feed itself has no paging).
- `--limit <n>` / `-n <n>` - cap results emitted from the requested page (pages hold 25, so it never raises that).
- `--format json|table|plain` - default `json`.

### Look up one posting

```bash
bun run .agents/skills/workwithindies-search/cli/src/cli.ts detail <slug|url> [--format json|plain]
```

`slug` is the `id` from `search` results (e.g. `creature-unity-gameplay-tools-programmer`); a
`https://www.workwithindies.com/careers/<slug>` URL also works. Returns the feed entry with
`description` set to the feed summary and `employmentType` from the tags. A posting no
longer in the feed returns `NOT_FOUND`.

## Usage examples

```bash
# Every programming posting in the feed
bun run .agents/skills/workwithindies-search/cli/src/cli.ts search -c programming --format table

# Unity roles posted in the last 14 days
bun run .agents/skills/workwithindies-search/cli/src/cli.ts search -q unity --jobage 14 --format table

# Fully location-independent programming roles
bun run .agents/skills/workwithindies-search/cli/src/cli.ts search -c programming -l anywhere --format table

# Gameplay roles that are not senior
bun run .agents/skills/workwithindies-search/cli/src/cli.ts search -q "gameplay -senior" --format table

# One posting's summary and tags
bun run .agents/skills/workwithindies-search/cli/src/cli.ts detail creature-unity-gameplay-tools-programmer --format plain
```

## Output formats

| Format | Best for |
|--------|----------|
| `json` | Default: programmatic use, passing `id` to `detail` |
| `table` | Quick human-readable scanning |
| `plain` | Reading entries with their tags |

Search JSON is `{ "meta": { "count", "page", "total", "hasNext" }, "results": [...] }`; each
result has `id`, `title`, `company`, `location`, `date`, `url`, `summary` and `tags`
(missing values are `null`). All errors go to **stderr** as `{ "error": "...", "code": "..." }`
with exit code `1`.

## Notes

- One request per command: the feed. `robots.txt` places no restrictions; the terms are
  why this skill ships disabled (see "Terms: off by default").
- `location` is the studio's own phrasing of where you can work from: a place
  ("Copenhagen, DK"), a region ("Europe", "Brazil or LATAM") or a time-zone band
  ("PT ± 3 hours", "US/Canada time zones"). A time-zone band is not a residency rule, but
  some postings restrict applicants to one country on the posting page, which the feed
  does not carry: check the page before applying.
- Tags hold the category and the engagement (`Full Time`, `Part Time`, `Contract`,
  `Freelance`).
- The CLI retries 429/5xx with exponential backoff and jitter. It follows no redirect: a moved feed is an error. A response that is not RSS (a challenge or maintenance page) is a `FEED_UNAVAILABLE` error, not an empty result.
- Each value-taking option accepts one value; giving it twice (`-q unity -q unreal`) is a `BAD_ARG` error rather than keeping only the last.
