import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseJobDetail } from "../src/helpers.ts";

// Hidden in a browser, but each got past the regex helper: a character
// reference in the style, a tag name outside [a-zA-Z0-9-], a close tag whose
// name only starts like the hidden element's, and fallback content of
// elements whose body is never rendered.
const BROWSER_HIDDEN = [
  '<p style="display&#58;none">HIDDEN behind a numeric reference</p>',
  '<p style="display&colon;none">HIDDEN behind a named reference</p>',
  '<my_el hidden>HIDDEN in an underscored tag</my_el>',
  '<w:p hidden>HIDDEN in a prefixed tag</w:p>',
  '<div hidden>HIDDEN before a near-namesake close</div_x>HIDDEN after it</div>',
  '<iframe>HIDDEN iframe fallback</iframe>',
  '<noembed>HIDDEN noembed</noembed>',
  '<noframes>HIDDEN noframes</noframes>',
  '<noscript>HIDDEN noscript</noscript>',
  '<my_el style="font-family:&quot;Calibri&quot;">Visible custom element.</my_el>',
].join("");

test("a posting's description drops what a browser hides, keeping the visible text", () => {
  const page = readFileSync(join(import.meta.dir, "fixtures", "detail-synthetic.html"), "utf8")
    .replace("<p>Başvurularınızı bekliyoruz.</p>", `${BROWSER_HIDDEN}<p>Başvurularınızı bekliyoruz.</p>`);
  const job = parseJobDetail(page, "1000005", "https://www.kariyer.net/is-ilani/x-1000005");
  expect(JSON.stringify(job)).not.toContain("HIDDEN");
  expect(job.description).toContain("Visible custom element.");
  expect(job.description).toContain("Başvurularınızı bekliyoruz.");
});
