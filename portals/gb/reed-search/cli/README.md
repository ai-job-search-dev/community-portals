# reed-cli

Part of the `reed-search` skill. Zero runtime dependencies — `bun` is the only requirement.

```bash
bun install          # dev types only (TypeScript, @types/bun)
bun run typecheck
bun run test         # network-free: parser, guard and argument tests
PORTAL_LIVE_TESTS=1 bun run test   # adds the live smoke tests against reed.co.uk
bun run src/cli.ts search --help
```

See `../url-reference.md` for the response shape and parsing gotchas, and
`../SKILL.md` for the full flag reference and access notes.
