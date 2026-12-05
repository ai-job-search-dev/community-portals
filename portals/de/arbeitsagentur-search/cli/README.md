# arbeitsagentur-cli

CLI for the **Bundesagentur für Arbeit Jobsuche**, the job board of Germany's
public employment service.

**Data source**: the JSON interface behind arbeitsagentur.de/jobsuche (`rest.arbeitsagentur.de`, search v6, detail v4).
**Authentication**: none (a fixed public client id header the BA web app also sends).
**Dependencies**: none at runtime (plain `bun` + `fetch`). `bun install` only pulls TypeScript dev types.

> **Ships disabled.** The BA's terms of use (2a Abs. 3, as of 10.11.2026) forbid
> robots and unauthorised use of programming interfaces. Enable it only for
> low-volume personal job searching, on your own responsibility. Details and
> the quoted clause: `../SKILL.md`.

## Installation

```bash
cd .agents/skills/arbeitsagentur-search/cli
bun install   # optional - only installs TypeScript dev types
```

## Commands

| Command | Description |
|---------|-------------|
| `search` | Search postings (`--query` and/or `--location` required) |
| `detail <id\|url>` | Full posting by BA reference number or arbeitsagentur.de job-detail URL |

`search` accepts `--format json|table|plain` (default `json`); `detail` accepts `--format json|plain`.
Run `bun run src/cli.ts --help` for all flags.

## Errors

Written to stderr as `{"error": "...", "code": "..."}`, exit code 1:

| Code | When |
|------|------|
| `BAD_ARG`, `UNKNOWN_FLAG`, `DUPLICATE_FLAG`, `BAD_CMD`, `NO_QUERY`, `NO_ID`, `BAD_ID` | Invalid invocation (no request made) |
| `LOCATION_NOT_FOUND` | The BA did not recognise `--location` |
| `NOT_FOUND` | Detail: reference unknown or posting expired |
| `SEARCH_FAILED`, `DETAIL_FAILED` | Network error, non-2xx after retries, or a redirect (never followed) |
| `INTERNAL_ERROR` | Unexpected error in the CLI itself (a bug - please report it) |

## Behaviour

- Backoff with jitter on 429/5xx (500 ms doubling to 8 s, six retries), 15 s timeout per request.
- Requests only `https://rest.arbeitsagentur.de`; redirects are reported, not followed.
- Hidden markup in descriptions is removed before output: comments, `<script>`/`<style>`/`<template>` blocks, and elements with a `hidden` attribute or an inline `display:none`, `visibility:hidden` or `mso-hide:all` style. Invisible Unicode characters are removed too. Text hidden any other way (a CSS class, an external stylesheet, off-screen positioning, zero size or other inline styles) is not detected and stays in the output.

## Tests

```bash
bun run typecheck
bun test
```

Tests are network-free: captured responses in `tests/fixtures/` are served from
a loopback server, and any request to another URL fails the test. See
`tests/fixtures/README.md` for their provenance.
