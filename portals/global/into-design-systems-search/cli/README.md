# into-design-systems-cli

A command-line tool for searching the [Into Design Systems](https://jobs.intodesignsystems.com)
job board through its public MCP server. It needs no authentication and has
**zero runtime dependencies**: just `bun`.

```bash
bun install          # dev types only (typescript, @types/bun)
bun run src/cli.ts search -q "design tokens" --format table
bun run src/cli.ts detail <slug-from-search> --format plain
bun run typecheck
bun run test         # offline tests only (mocked fetch); no network needed
```

See `../SKILL.md` for flags and examples, and `../url-reference.md` for the
endpoint and field reference.
