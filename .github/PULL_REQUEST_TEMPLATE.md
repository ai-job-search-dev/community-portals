<!-- One portal per PR, titled as a Conventional Commit: `feat(dk): add jobindex-search`,
     `fix(global): back off on linkedin 429`. Fixing, adopting or stepping down from a
     portal? Delete the sections that don't apply. See CONTRIBUTING.md. -->

## What changed and why

## Portal

- **Board:** <!-- name and URL -->
- **Folder:** `portals/<country>/<board>-search/`
- **Owners:** <!-- your handle(s), as listed in .github/CODEOWNERS -->

## The five checks

- [ ] **The contract.** `search` (`--format json|table|plain`) and `detail` (`--format json|plain`, `table` optional), JSON errors on stderr with exit 1, backoff on 429/5xx, zero runtime dependencies, tests. Any deviation is declared below.
- [ ] **A safety pass.** No install or lifecycle scripts, no `trustedDependencies`, `bunfig.toml` or `.npmrc`, no requests beyond the declared board, nothing reading environment variables or files beyond what the skill needs.
- [ ] **Honest scoping.** A personal-use note where the board's terms call for one. Anything metered or needing an API key ships `enabled: false`, and so does a board whose terms restrict automated access or downloading its content, with the clause quoted in `SKILL.md`.
- [ ] **robots.txt and terms respected.** Documented what the site allows and what the skill stays off, quoting the current terms with their date. Paths `robots.txt` disallows are never requested, except through an official keyed API that meets the conditions in CONTRIBUTING.md, item 4. Boards whose terms restrict automated access ship `enabled: false`; boards that technically block it stay on the WebSearch fallback rather than getting a workaround.
- [ ] **Search only.** Portals read postings. Nothing fills in or submits applications.

## Ownership

- [ ] The folder has a line in `.github/CODEOWNERS` with my handle, in path order (not appended at the end), and its `<board>-search` name is unique across the repo.

## Deviations from the contract

## Verification
<!-- What you ran in the portal's cli/ folder: bun install, bun run typecheck, bun test.
     Commit the bun.lock that bun install writes.
     Tests stay network-free. -->
