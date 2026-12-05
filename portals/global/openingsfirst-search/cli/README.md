# openingsfirst-cli

Zero-runtime-dependency Bun CLI for OpeningsFirst's public job pages. See
[SKILL.md](../SKILL.md) for flags, output fields and limits, and
[url-reference.md](../url-reference.md) for the verified page shapes.

From this `cli` directory:

```bash
bun run src/cli.ts search --city "Seattle, Washington" --role python --limit 5 --format table
```

Installed as a skill, the same CLI runs as
`bun run .agents/skills/openingsfirst-search/cli/src/cli.ts ...` from your project root.

For development, with Bun on PATH:

```bash
bun install
bun run typecheck
bun test
bun run test:live
```

The last command explicitly opts into one live search and one detail read.
Default tests use reduced fixtures of real pages and injected HTTP responses,
without network access. TypeScript and Bun types are development-only.
