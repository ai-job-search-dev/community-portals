# rozee-cli

Part of the `rozee-search` skill. Zero runtime dependencies — `bun` is the only requirement.

```bash
bun install          # dev types only (TypeScript, @types/bun)
bun run typecheck
bun run test         # network-free: parser, guard, argument and mocked-fetch CLI tests
PORTAL_LIVE_TESTS=1 bun run test   # adds a live smoke test against rozee.pk
bun run src/cli.ts --help
```

See `../url-reference.md` for the `apResp` payload and endpoint quirks, and
`../SKILL.md` for the full flag reference and access notes.
