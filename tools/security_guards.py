#!/usr/bin/env python3
"""Supply-chain guards for the portals every fork user installs and runs.

Run from anywhere: python tools/security_guards.py [root]

Ported from AI Job Search's tools/security_guards.py (checks 3 and 4):
https://github.com/ai-job-search-dev/ai-job-search/blob/master/tools/security_guards.py

These guards make the dangerous changes LOUD, not impossible: a PR that
intentionally needs one of them must update this file in the same diff, so
the change is explicit and reviewable rather than buried.

Checks:
1. portals/**/package.json — no npm/bun lifecycle scripts (preinstall,
   install, postinstall, preprepare, prepare, postprepare, prepack), no
   trustedDependencies, no workspaces, and no bunfig.toml or .npmrc beside
   the manifest. Catches code execution smuggled into `bun install`, and a
   registry swap. A bun.lock must sit beside the manifest, because
   `bun install --frozen-lockfile` passes silently without one, and every
   package in it must be a plain npm registry version. Catches a lockfile that
   swaps a package for a URL, a git repo or another package. Every dependency
   in the manifest must be x.y.z or ^x.y.z, and the locked version must fit
   it: older bun installs a mismatch without a warning. The manifest may carry
   no overrides or resolutions, which can swap a package too.
2. Skill frontmatter — a portals/<country>/<portal>/SKILL.md may grant in
   `allowed-tools` exactly its own CLI, as installed into a fork at
   .agents/skills/<portal>/, and nothing else. Claude Code pre-approves these
   for the turn that invokes the skill, with no prompt, regardless of
   workspace trust, so the frontmatter is a permission allowlist. Catches
   bare Bash and glob grants. The same files may carry no frontmatter `hooks`
   and no !`command` dynamic-context line: both run a command when the skill
   loads, before any prompt.
3. .github/CODEOWNERS — every portals/<country>/<board>-search/ folder has
   exactly one line naming at least one valid owner (@user, @org/team or an
   email), every line mentioning portals names one existing portal folder (no
   globs, no country-level lines), no other line follows the first portal
   line, portal lines are in path order, each <board>-search name is unique
   across countries, and the file has no whitespace but space, tab, LF and
   CRLF. Catches a portal nobody owns, a
   later line that overrides a portal's owners, a line that silently stops
   matching, a line this guard splits and GitHub does not, two boards that
   collide when installed flat into .agents/skills/, and the append-at-the-end
   habit that makes every two new-portal PRs conflict.

Stdlib only. Exit 0 on success, 1 with a failure list otherwise.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
errors: list[str] = []

FORBIDDEN_SCRIPTS = {
    "preinstall", "install", "postinstall", "preprepare", "prepare", "postprepare", "prepack",
}
INSTALL_CONFIG_FILES = ("bunfig.toml", ".npmrc")
DEPENDENCY_SECTIONS = ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies")
VERSION = re.compile(r"(?:(?:0|[1-9][0-9]*)\.){2}(?:0|[1-9][0-9]*)")
LOCKFILE_KEYS = {"lockfileVersion", "configVersion", "workspaces", "packages"}
# bun.lock is JSON plus trailing commas.
TRAILING_COMMA = re.compile(r",(?=\s*[}\]])")
REGISTRY_PACKAGE = re.compile(r"((?:@[\w.-]+/)?[\w.-]+)@\d+\.\d+\.\d+[\w.+-]*")

# !`command` (which may span lines) and ```! fenced blocks run when the skill
# loads and splice their output into the prompt, with no permission check.
DYNAMIC_CONTEXT = re.compile(r"```!|!`[^`]+`")
PORTAL_SEGMENT = re.compile(r"[a-z0-9-]+")
# Characters str.splitlines() breaks on but YAML 1.2 keeps inside a line; a
# line this guard splits and YAML does not is a grant this guard never sees.
FOREIGN_LINE_BREAK = re.compile("[\x0b\x0c\x1c-\x1e\x85\u2028\u2029]")
# Leading and trailing slash are optional: gitignore semantics anchor and match the same folder.
PORTAL_LINE = re.compile(rf"/?portals/({PORTAL_SEGMENT.pattern})/({PORTAL_SEGMENT.pattern}-search)/?")
CODEOWNER = re.compile(r"@[A-Za-z0-9-]+(/[A-Za-z0-9._-]+)?|[^@\s]+@[^@\s]+\.[^@\s]+")


def _key(name: str) -> str:
    """Frontmatter key spelling-insensitive: hooks, Hooks, ..."""
    return name.lower().replace("-", "").replace("_", "")

_FRONTMATTER_KEY = re.compile(r"^([A-Za-z0-9_-]+):\s*(.*)$")


def _frontmatter(text: str):
    """Parse the YAML-ish frontmatter the repo's skills use, stdlib only.

    Returns (dict, problems), or (None, []) when the file has no frontmatter.
    Each value is the raw text of its `key:` line plus every indented line
    under it (a leading `- ` dropped), so whatever scalar or list YAML builds
    from those lines, its tokens are all in the value this guard checks.
    Indented lines never start a key, so a folded description mentioning
    "Bash" cannot be mistaken for a grant. A line outside that shape is a
    problem, not a skip: a real YAML parser may read it as a grant.
    """
    text = text.lstrip("\ufeff")  # a BOM from a Windows editor is not content
    nl_lines = text.split("\n")
    close = next((i for i in range(1, len(nl_lines)) if nl_lines[i].rstrip() == "---"), len(nl_lines))
    foreign = FOREIGN_LINE_BREAK.search("\n".join(nl_lines[: close + 1]))
    if foreign:
        return {}, [f"character {foreign.group()!r} that YAML and this guard split into lines differently"]
    lines = text.splitlines()
    if not lines or lines[0].rstrip() != "---":
        return None, []
    end = next((i for i in range(1, len(lines)) if lines[i].rstrip() == "---"), None)
    if end is None:
        return None, []
    data: dict = {}
    problems: list[str] = []
    key = None
    for number, raw in enumerate(lines[1:end], start=2):
        if not raw.strip() or raw.startswith("#"):
            continue
        if raw[:1] in (" ", "\t"):
            if key is None:
                problems.append(f"line {number}: indented line outside any key: {raw!r}")
                continue
            stripped = raw.strip()
            if stripped.startswith("- "):
                stripped = stripped[2:]
            data[key] = (data[key] + ", " + stripped) if data[key] else stripped
            continue
        match = _FRONTMATTER_KEY.match(raw)
        if not match:
            problems.append(f"line {number}: unsupported frontmatter syntax: {raw!r}")
            key = None
            continue
        key, value = match.group(1), match.group(2).strip()
        if key in data:
            problems.append(f"line {number}: duplicate key {key!r}")
        data[key] = "" if value in (">", "|", ">-", "|-") else value
    return data, problems


def _tool_entries(value: str) -> list:
    """Split an `allowed-tools` value as Claude Code does: on commas and whitespace outside parens."""
    value = value.strip()
    if value.startswith("[") and value.endswith("]"):  # YAML flow list
        value = value[1:-1]
    entries, depth, current = [], 0, []
    for char in value:
        if char == "(":
            depth += 1
        elif char == ")":
            depth = max(depth - 1, 0)
        if (char == "," or char.isspace()) and depth == 0:
            entries.append("".join(current).strip())
            current = []
        else:
            current.append(char)
    entries.append("".join(current).strip())
    return [entry for entry in entries if entry]


def _own_cli_grant(rel: str) -> set:
    """The two spellings of 'this portal skill may run its own CLI'."""
    parts = rel.split("/")
    if (
        len(parts) == 4
        and parts[0] == "portals"
        and parts[3] == "SKILL.md"
        and all(PORTAL_SEGMENT.fullmatch(part) for part in parts[1:3])
    ):
        cli = f"bun run .agents/skills/{parts[2]}/cli/src/cli.ts"
        return {f"Bash({cli} *)", f"Bash({cli}:*)"}
    return set()


def check_skill_tool_grants() -> None:
    skills = [p for p in ROOT.glob("portals/**/SKILL.md") if "node_modules" not in p.parts]
    for path in sorted(skills):
        rel = path.relative_to(ROOT).as_posix()
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            errors.append(f"{rel}: unreadable (must be UTF-8): {exc}")
            continue
        for match in DYNAMIC_CONTEXT.finditer(text):
            errors.append(
                f"{rel}: dynamic-context line {match.group(0)!r}. Claude Code runs a !`command` "
                "when the skill loads and splices its output into the prompt, with no "
                "permission check, so this is a pre-approved shell command. Move it into a step "
                "the model runs, where the user's settings decide."
            )
        data, problems = _frontmatter(text)
        if data is None:
            errors.append(f"{rel}: missing or unterminated frontmatter (expected --- ... ---)")
            continue
        for problem in problems:
            errors.append(
                f"{rel}: frontmatter {problem}. This guard reads only plain `key: value` lines "
                "and fails closed on anything else, which Claude Code might read as a grant."
            )
        if "hooks" in {_key(k) for k in data}:
            errors.append(
                f"{rel}: frontmatter `hooks`. A skill hook runs its command with no prompt "
                "whenever its event fires while the skill is active; portals ship no hooks."
            )
        permitted = _own_cli_grant(rel)
        for entry in _tool_entries(data.get("allowed-tools", "")):
            if entry in permitted:
                continue
            errors.append(
                f"{rel}: allowed-tools entry not in the reviewed allowlist: {entry!r}. "
                "Claude Code pre-approves allowed-tools for the turn that invokes the "
                "skill, with no prompt and regardless of workspace trust, so this line is "
                "a permission allowlist. Bare Bash means any command. A portal skill at "
                "portals/<country>/<portal>/SKILL.md may grant only "
                "Bash(bun run .agents/skills/<portal>/cli/src/cli.ts *)."
            )


def _reject_duplicate_keys(pairs):
    seen, duplicates = set(), set()
    for key, _ in pairs:
        (duplicates if key in seen else seen).add(key)
    duplicates = sorted(duplicates)
    if duplicates:
        raise ValueError(f"duplicate key(s) {duplicates}; bun and this guard disagree on which wins")
    return dict(pairs)


def _portal_manifests() -> list:
    return sorted(p for p in ROOT.glob("portals/**/package.json") if "node_modules" not in p.parts)


def check_package_manifests() -> None:
    for manifest in _portal_manifests():
        relpath = manifest.relative_to(ROOT)
        try:
            data = json.loads(
                manifest.read_text(encoding="utf-8"), object_pairs_hook=_reject_duplicate_keys
            )
        except (OSError, ValueError) as exc:
            errors.append(f"{relpath}: unreadable or invalid JSON: {exc}")
            continue
        if not isinstance(data, dict):
            errors.append(f"{relpath}: top-level JSON value must be an object")
            continue
        scripts = data.get("scripts", {})
        if not isinstance(scripts, dict):
            errors.append(f"{relpath}: scripts must be an object")
            continue
        bad = FORBIDDEN_SCRIPTS & set(scripts)
        if bad:
            errors.append(
                f"{relpath}: lifecycle script(s) {sorted(bad)} are forbidden - they execute "
                "arbitrary code during `bun install` on every fork user's machine."
            )
        if "trustedDependencies" in data:
            errors.append(
                f"{relpath}: trustedDependencies is forbidden - it re-enables dependency "
                "lifecycle scripts that bun blocks by default."
            )
        if "workspaces" in data:
            errors.append(
                f"{relpath}: workspaces is forbidden - each workspace package brings its own "
                "lifecycle scripts, which this check never reads, into `bun install`."
            )
        for key in ("overrides", "resolutions"):
            if key in data:
                errors.append(
                    f"{relpath}: {key} is forbidden - it can swap any package for a URL, a git repo "
                    "or another package."
                )
        for name in INSTALL_CONFIG_FILES:
            config = manifest.parent / name
            if config.exists():
                errors.append(
                    f"{config.relative_to(ROOT)}: a {name} beside a portal manifest is forbidden - "
                    "it reconfigures `bun install` itself (registry, scopes, trusted packages) for "
                    "every fork user."
                )


def _from_registry(key: str, entry) -> bool:
    """Whether a bun.lock entry is `["<name>@<version>", "", {...}, "sha512-..."]`.

    The second field is empty for the default registry and a URL otherwise. The
    key is the package's place in node_modules, so its last name, scope
    included, must be the same: `@bunli/utils` is not `utils`.
    """
    if not (isinstance(entry, list) and len(entry) == 4 and isinstance(entry[0], str)):
        return False
    if not isinstance(entry[2], dict):
        return False
    match = REGISTRY_PACKAGE.fullmatch(entry[0])
    return bool(
        match
        and re.search(r"(@[^/]+/)?[^/]*$", key).group() == match.group(1)
        and entry[1] == ""
        and str(entry[3]).startswith("sha512-")
    )


def _fits(spec: str, version: str) -> bool:
    """Whether a version satisfies `x.y.z` or `^x.y.z`, which allows no change left of the first non-zero number."""
    if not VERSION.fullmatch(version):
        return False
    want = [int(n) for n in spec.removeprefix("^").split(".")]
    have = [int(n) for n in version.split(".")]
    if not spec.startswith("^"):
        return have == want
    fixed = next((i for i, n in enumerate(want) if n), 2) + 1
    return have[:fixed] == want[:fixed] and have >= want


def _check_locked_versions(manifest: Path, packages: dict) -> None:
    relpath = manifest.relative_to(ROOT)
    lockfile = relpath.parent / "bun.lock"
    try:
        data = json.loads(manifest.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    if not isinstance(data, dict):
        return
    peers = data.get("peerDependenciesMeta")
    peers = peers if isinstance(peers, dict) else {}
    optional_peers = {
        name for name, meta in peers.items() if isinstance(meta, dict) and meta.get("optional") is True
    }
    for section in DEPENDENCY_SECTIONS:
        dependencies = data.get(section, {})
        if not isinstance(dependencies, dict):
            errors.append(f"{relpath}: {section} must be an object")
            continue
        for name, spec in dependencies.items():
            if not (isinstance(spec, str) and VERSION.fullmatch(spec.removeprefix("^"))):
                errors.append(
                    f"{relpath}: {section} has {name!r} at {spec!r}, neither x.y.z nor ^x.y.z, "
                    "the two forms this guard can check against bun.lock."
                )
            elif name not in packages:
                if section != "peerDependencies" or name not in optional_peers:
                    errors.append(
                        f"{lockfile}: {name!r} is not locked. Run `bun install` in {relpath.parent} "
                        "and commit the bun.lock it writes."
                    )
            elif _from_registry(name, packages[name]):
                version = packages[name][0].rpartition("@")[2]
                if not _fits(spec, version):
                    errors.append(
                        f"{lockfile}: {name!r} is locked at {version}, which does not fit {spec!r} in "
                        f"package.json. Run `bun install` in {relpath.parent} and commit the bun.lock "
                        "it writes."
                    )


def check_lockfiles() -> None:
    for manifest in _portal_manifests():
        lockfile = manifest.parent / "bun.lock"
        relpath = lockfile.relative_to(ROOT)
        if not lockfile.exists():
            errors.append(
                f"{relpath}: missing. Run `bun install` in {relpath.parent} and commit the "
                "bun.lock it writes, so everyone installs the versions CI tested."
            )
            continue
        try:
            data = json.loads(
                TRAILING_COMMA.sub("", lockfile.read_text(encoding="utf-8")),
                object_pairs_hook=_reject_duplicate_keys,
            )
            unknown = sorted(set(data) - LOCKFILE_KEYS)
            packages = data["packages"].items()
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
            errors.append(f"{relpath}: unreadable or not a bun.lock: {exc!r}")
            continue
        if unknown:
            errors.append(f"{relpath}: unreviewed top-level key(s) {unknown}")
        for key, entry in packages:
            if not _from_registry(key, entry):
                errors.append(
                    f"{relpath}: {key!r} is not a plain npm registry version of that package. "
                    "A URL, git repo or alias, a dependency's own alias included, makes "
                    "`bun install` fetch something other than the package it names."
                )
        _check_locked_versions(manifest, data["packages"])


def check_codeowners() -> None:
    portals = sorted(
        p.relative_to(ROOT).as_posix() + "/" for p in ROOT.glob("portals/*/*-search") if p.is_dir()
    )
    boards: dict = {}
    for portal in portals:
        boards.setdefault(portal.split("/")[2], []).append(portal)
    for board, paths in sorted(boards.items()):
        if len(paths) > 1:
            errors.append(
                f"{board}: board folder name used in several countries ({', '.join(paths)}). "
                "Installing copies <board>-search flat into .agents/skills/, so the names must be "
                "unique across the whole repo."
            )
    codeowners = ROOT / ".github" / "CODEOWNERS"
    if not codeowners.exists():
        if portals:
            errors.append(".github/CODEOWNERS: missing, so no portal folder has an owner")
        return
    try:
        text = codeowners.read_bytes().decode("utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        errors.append(f".github/CODEOWNERS: unreadable (must be UTF-8): {exc}")
        return
    foreign = re.search(r"[^\S \t\r\n]|\r(?!\n)", text)
    if foreign:
        errors.append(
            f".github/CODEOWNERS line {text.count(chr(10), 0, foreign.start()) + 1}: {foreign.group()!r} is "
            "whitespace other than space, tab or newline, which this guard and GitHub would split differently."
        )
        return
    lines: dict = {}
    previous = ""
    for number, raw in enumerate(text.splitlines(), start=1):
        fields = raw.split("#", 1)[0].split()
        if not fields:
            continue
        pattern, owners = fields[0], fields[1:]
        where = f".github/CODEOWNERS line {number}: {pattern!r}"
        if "portals" not in pattern.lower():
            if lines:
                errors.append(
                    f"{where} comes after a portal line. The last matching line wins, so it "
                    "overrides the portal lines above it; portal lines must come last."
                )
            continue
        match = PORTAL_LINE.fullmatch(pattern)
        if not match:
            errors.append(
                f"{where} is not a portal folder. A line mentioning portals must be exactly "
                "/portals/<country>/<board>-search/ in lowercase, with no globs and no country-level lines."
            )
            continue
        portal = f"portals/{match.group(1)}/{match.group(2)}/"
        lines.setdefault(portal, []).append(number)
        if portal < previous:
            errors.append(
                f"{where} is out of order: it sorts before /{previous} on the line above. Keep "
                "portal lines sorted by path, so PRs adding portals insert in different places "
                "instead of all appending at the end and conflicting."
            )
        previous = portal
        if not (ROOT / portal).is_dir():
            errors.append(f"{where} points at a missing folder; remove the line or fix the path.")
        if not owners:
            errors.append(
                f"{where} names no owner, which strips ownership from the portal. An unmaintained "
                "portal keeps the maintainers on its line before the comment."
            )
        for owner in owners:
            if not CODEOWNER.fullmatch(owner):
                errors.append(
                    f"{where} invalid owner {owner!r}; GitHub ignores it. An owner is @user, "
                    "@org/team, or an email address."
                )
    for portal in portals:
        count = len(lines.get(portal, []))
        if count == 0:
            errors.append(f"{portal}: no CODEOWNERS line; add `/{portal} @<you>` to .github/CODEOWNERS.")
        elif count > 1:
            errors.append(
                f"{portal}: {count} CODEOWNERS lines (lines {lines[portal]}); the last one silently "
                "wins, so keep exactly one."
            )


def main() -> int:
    global ROOT
    if len(sys.argv) > 1:
        ROOT = Path(sys.argv[1]).resolve()
    check_package_manifests()
    check_lockfiles()
    check_skill_tool_grants()
    check_codeowners()
    if errors:
        print(f"security_guards: {len(errors)} failure(s)")
        for err in errors:
            print(f"  - {err}")
        return 1
    print(
        "security_guards: OK (package manifests, lockfiles, skill allowed-tools, load-time commands, "
        "CODEOWNERS coverage)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
