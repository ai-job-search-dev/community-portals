import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# The statement has to be on the line itself: `\s*` also matches a line
# break, so a bare `Query syntax:` passed on the strength of the next line.
QUERY_SYNTAX_LINE = re.compile(r"^Query syntax:[ \t]*\S", re.MULTILINE)


def has_search_syntax(markdown):
    # Some portals put search and detail together under "Commands".
    # Follow the command itself rather than assuming a particular heading.
    in_code = False
    saw_search = False
    for line in markdown.splitlines():
        if re.match(r"^ {0,3}```", line):
            in_code = not in_code
            if in_code:
                saw_search = False
        elif in_code:
            if re.match(r"^\s*bun\s+run\s+(?:\S+/)?cli\.ts\s+search(?:\s|$)", line):
                saw_search = True
        elif re.match(r"^ {0,3}#{1,6}\s", line):
            saw_search = False
        elif saw_search and QUERY_SYNTAX_LINE.match(line):
            return True
    return False


class PortalSkillTests(unittest.TestCase):
    def test_every_portal_skill_states_its_query_syntax(self):
        skills = sorted(ROOT.glob("portals/*/*-search/SKILL.md"))
        self.assertTrue(skills, "no portal skills found")
        missing = [
            path.relative_to(ROOT).as_posix()
            for path in skills
            if not has_search_syntax(path.read_text(encoding="utf-8"))
        ]
        self.assertEqual(
            [],
            missing,
            "portal SKILL.md files without a `Query syntax:` line after the search command (/scrape follows it for quoting): "
            + ", ".join(missing),
        )

    def test_query_syntax_belongs_after_the_search_command(self):
        command = "bun run cli.ts search [flags]\n"
        block = f"```bash\n{command}```\n"
        syntax = "Query syntax: no quotes or operators.\n"
        self.assertTrue(has_search_syntax("## Commands\n" + block + "\nKey flags:\n" + syntax))
        self.assertFalse(has_search_syntax(syntax + block))
        self.assertFalse(has_search_syntax(block.replace("search", "search-extra") + syntax))
        self.assertFalse(has_search_syntax(block.replace("bun run", "echo bun run") + syntax))
        self.assertFalse(has_search_syntax(block + "   ```text\n" + syntax + "   ```\n"))
        self.assertTrue(has_search_syntax(block.replace("```", "  ```") + syntax))
        self.assertFalse(has_search_syntax("```bash\n" + command + syntax + "```\n"))
        self.assertFalse(has_search_syntax(block + "### Detail\n" + syntax))
        self.assertFalse(has_search_syntax(block.replace("search", "detail") + syntax))
        self.assertFalse(has_search_syntax(block + "Query syntax: \nKey flags:\n"))

    def test_a_bare_query_syntax_line_does_not_count(self):
        self.assertIsNone(QUERY_SYNTAX_LINE.search("Query syntax:\n\nKey flags:\n"))
        self.assertIsNone(QUERY_SYNTAX_LINE.search("Query syntax: \t\nKey flags:\n"))
        self.assertIsNotNone(QUERY_SYNTAX_LINE.search("intro\nQuery syntax:\tphrases in quotes; no operators.\n"))


if __name__ == "__main__":
    unittest.main()
