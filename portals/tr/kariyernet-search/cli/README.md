# kariyernet-cli

Search Kariyer.net (Türkiye) job listings from the command line. Zero runtime
dependencies: plain `bun` + `fetch` + regex parsing of the server-rendered pages.

```bash
bun install          # dev types only (typescript, @types/bun)
bun run src/cli.ts search -q "veri mühendisi" -l istanbul --format table
bun run src/cli.ts detail 4606587 --format plain
bun run test         # network-free tests against saved fixtures
bun run typecheck
```

See `../SKILL.md` for flags and `../url-reference.md` for the endpoints and parsing
anchors. Personal use only: keep volume low.

## Tests

`tests/fixtures/` holds synthetic pages: Kariyer.net's real markup structure (captured
2026-12-03) with invented content, because the site's terms forbid republishing its
content (see `tests/fixtures/README.md`). Tests never contact the portal: CLI tests run
the real CLI through a preload that routes the expected kariyer.net path to a local
server and throws on any other request.
