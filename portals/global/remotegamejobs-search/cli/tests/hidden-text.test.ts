import { expect, test } from "bun:test"
import { parseDetail } from "../src/helpers.ts"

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
].join("")

test("a description drops what a browser hides, keeping the visible text", () => {
  const html = `<h1>T</h1><div class="trix-content"><div>Visible</div>${BROWSER_HIDDEN}<div>Also visible</div></div>`
  const { description } = parseDetail(html, "t")
  expect(description).not.toContain("HIDDEN")
  expect(description).toContain("Visible")
  expect(description).toContain("Visible custom element.")
  expect(description).toContain("Also visible")
})
