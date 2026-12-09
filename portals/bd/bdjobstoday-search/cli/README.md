# bdjobstoday-cli

CLI for searching Bangladeshi job circulars on **BDJobsToday.com**, across any
sector.

**Data source**: the public server-rendered pages of `bdjobstoday.com`.
**Authentication**: none required.
**Dependencies**: none (plain `bun` + `fetch`). `bun install` only pulls TypeScript
dev types.
**Maintained by**: Shariar Islam Tutul ([@Tutul191020](https://github.com/Tutul191020))

> **Personal use only.** This reads a public job board; keep request volume low,
> don't use it commercially or for bulk data collection, and respect the site's
> `robots.txt`. The CLI requests only `/search.php` and `/job_details.php`, both
> allowed.

## Installation

```bash
cd .agents/skills/bdjobstoday-search/cli
bun install   # optional — only installs TypeScript dev types
```

The CLI runs without any install because it has zero runtime dependencies.

## Commands

| Command | Description |
| --- | --- |
| `search --query <text>` | Keyword search over position, employer and education |
| `search --query <text> --page <n>` | Later pages of the same search |
| `detail <id\|url>` | One posting's full detail |

### Flags

| Flag | Applies to | Description |
| --- | --- | --- |
| `--query`, `-q` | search | Keyword text. **Required.** |
| `--page` | search | 1-indexed page, default 1 |
| `--limit`, `-n` | search | Cap emitted results (client-side) |
| `--format` | both | `json` (default), `table`, `plain`; detail also accepts `json`/`plain` |

Errors go to **stderr** as `{"error": "...", "code": "..."}` with exit code 1.
Codes: `MISSING_REQUIRED`, `MISSING_VALUE`, `UNKNOWN_FLAG`, `UNKNOWN_COMMAND`,
`INVALID_FORMAT`, `INVALID_VALUE`, `INVALID_ID`, `NOT_FOUND`, `SEARCH_FAILED`,
`DETAIL_FAILED`, `UNEXPECTED`.

## Examples

```bash
bun run src/cli.ts search -q "programmer" --format table
bun run src/cli.ts search -q "computer" --limit 5 --format plain
bun run src/cli.ts search -q "engineer" --page 2 --format json
bun run src/cli.ts detail 294233 --format plain
```

## Query behaviour

The board matches on words, not phrases: `"software engineer"` is not an exact
phrase and there is no OR operator. Search on the title an employer would print —
`programmer` and `computer` return far more than `java` or `spring`, which
returned nothing at all on 2026-11-29.

There is no category filter to expose: `jobs.php` and `jobsbycategory.php` ignore
their `cat` parameter and return an unfiltered list.

## Development

```bash
bun test          # fixture tests, network blocked
bun run typecheck
```

Tests never hit the network: `tests/no-network.ts` is preloaded by the CLI helper
and throws on any `fetch`, and the parsers are exercised against saved excerpts in
`tests/fixtures/` (see that folder's provenance in the source comments).