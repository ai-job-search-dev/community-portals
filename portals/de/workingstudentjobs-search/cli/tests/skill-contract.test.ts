import { describe, expect, test } from "bun:test";
import { join } from "path";

// Mirrors the framework's portal-skill contract: every portal SKILL.md needs a
// `Query syntax:` line with a value on the same line, under the search command.
describe("SKILL.md contract", () => {
  test("states its query syntax under the search command", async () => {
    const skill = await Bun.file(join(import.meta.dir, "../../SKILL.md")).text();
    const start = skill.search(/^### Search job listings/m);
    expect(start).toBeGreaterThanOrEqual(0);
    // Everything after the heading line, up to the next heading of level 1-3.
    const rest = skill.slice(skill.indexOf("\n", start) + 1);
    const next = rest.search(/^#{1,3} /m);
    const section = next < 0 ? rest : rest.slice(0, next);
    expect(section).toMatch(/^Query syntax:[ \t]*\S/m);
  });
});
