# greenhouse-cli

Zero-runtime-dependency Bun/TypeScript CLI for Greenhouse's public Job Board API (`boards-api.greenhouse.io`). Development dependencies (`typescript`, `@types/bun`) are used only for local typechecking and tests.

## Usage

```bash
bun run src/cli.ts search --company <board-token> [--query <text>] [--location <text>] [--department <text>] [--jobage <days>] [--limit <n>] [--format json|table|plain]
bun run src/cli.ts detail <url-or-board/id> [--company <board-token>] [--format json|plain]
```

## Development

```bash
bun install --frozen-lockfile --ignore-scripts
bun run typecheck
bun test
```
