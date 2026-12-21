# nhsjobs-cli

Search NHS Jobs (`jobs.nhs.uk`) through NHSBSA's public XML feed and read adverts. Zero
runtime dependencies; runs with `bun`. See `../SKILL.md` for flags, terms and examples.

```bash
bun run src/cli.ts search -q "data analyst" -l Plymouth --distance 20 --format table
bun run src/cli.ts detail C9201-26-00134 --format plain
```

Development:

```bash
bun install
bun run typecheck
bun test
```

Tests run offline: `tests/no-network.ts` blocks `fetch`, and request tests replay the saved
responses in `tests/fixtures/` from a local `Bun.serve`.

Personal, non-commercial use (NHS Jobs terms). Keep volume low.
