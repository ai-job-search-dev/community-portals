import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# The statement has to be on the line itself: `\s*` also matches a line
# break, so a bare `Query syntax:` passed on the strength of the next line.
QUERY_SYNTAX_LINE = re.compile(r"^Query syntax:[ \t]*\S", re.MULTILINE)


def search_fields(code):
    # Most portals type the normalized card. For the untyped mappers, look
    # only at the returned object, ignoring inputs and nested properties.
    card = re.search(r"^export interface (?:JobCard|JobResult|PortalResult) \{\n(.*?)^\}", code, re.M | re.S)
    if card:
        return set(re.findall(r"^  (\w+):", card[1], re.M))

    mapper = re.search(
        r"^export function (?:normalizeSearchItem|normalizeItem|createSearchOutput|searchResult)\(.*?^\}",
        code, re.M | re.S,
    )
    if not mapper:
        return set()
    result = re.search(r"^( +)return (?:stripInvisible\()?\{\n(.*?)^\1\}", mapper[0], re.M | re.S)
    if not result:
        return set()
    indent = result[1] + "  "
    keys = set(re.findall(rf"^{indent}(\w+)[:,]", result[2], re.M))
    if f"{indent}...card," in result[2]:
        summary = re.search(r"^export interface JobSummary \{\n(.*?)^\}", code, re.M | re.S)
        if summary:
            keys.update(re.findall(r"^  (\w+):", summary[1], re.M))
    return keys


class PortalSkillTests(unittest.TestCase):
    def test_every_portal_declares_scrape_search_fields(self):
        # Pinned from ai-job-search's .claude/skills/job-scraper/SKILL.md,
        # Step 2. This checks declarations, not values in a live response.
        fields = ("title", "company", "location", "date", "url")
        portals = sorted(ROOT.glob("portals/*/*-search/cli"))
        self.assertTrue(portals, "no portal CLIs found")
        for cli in portals:
            with self.subTest(portal=cli.parent.name):
                sources = [cli / "src/commands/search.ts", cli / "src/helpers.ts"]
                code = "\n".join(path.read_text(encoding="utf-8") for path in sources if path.is_file())
                missing = sorted(set(fields) - search_fields(code))
                self.assertEqual([], missing, f"{cli.parent.name} missing search fields: {missing}")

    def test_inputs_and_nested_fields_do_not_count_as_output(self):
        code = """export interface ApiJob {
  url: string
}
export function normalizeItem(item: ApiJob) {
  return {
    title: item.title,
    metadata: {
      url: item.url,
    },
  }
}
"""
        self.assertEqual({"title", "metadata"}, search_fields(code))

    def test_every_portal_skill_states_its_query_syntax(self):
        skills = sorted(ROOT.glob("portals/*/*-search/SKILL.md"))
        self.assertTrue(skills, "no portal skills found")
        missing = [
            path.relative_to(ROOT).as_posix()
            for path in skills
            if not QUERY_SYNTAX_LINE.search(path.read_text(encoding="utf-8"))
        ]
        self.assertEqual(
            [],
            missing,
            "portal SKILL.md files without a `Query syntax:` line (/scrape follows it for quoting): "
            + ", ".join(missing),
        )

    def test_a_bare_query_syntax_line_does_not_count(self):
        self.assertIsNone(QUERY_SYNTAX_LINE.search("Query syntax:\n\nKey flags:\n"))
        self.assertIsNone(QUERY_SYNTAX_LINE.search("Query syntax: \t\nKey flags:\n"))
        self.assertIsNotNone(QUERY_SYNTAX_LINE.search("intro\nQuery syntax:\tphrases in quotes; no operators.\n"))


if __name__ == "__main__":
    unittest.main()
