# roleweek-cli

Zero-runtime-dependency Bun CLI for the developer jobs on [RoleWeek](https://roleweek.com).
See [SKILL.md](../SKILL.md) for flags, output fields and limits, and
[url-reference.md](../url-reference.md) for the two addresses it asks and the forms of
their answers.

From this `cli` directory:

```bash
bun run src/cli.ts search --query python --location Seattle --limit 5 --format table
```

Installed as a skill, the same CLI runs as
`bun run .agents/skills/roleweek-search/cli/src/cli.ts ...` from your project root.

For development, with Bun on PATH:

```bash
bun install --ignore-scripts
bun run typecheck
bun test
```

Tests use no network: `tests/site.ts` stands in for roleweek.com and throws at every
address but the two. Its answers in `tests/fixtures/` have the form of real ones from
December 22, 2026, with invented employers and roles. TypeScript and Bun types are
development-only.
