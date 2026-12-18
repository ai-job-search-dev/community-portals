import { expect, test } from "bun:test"
import { parseDetail, visibleHtml } from "../src/helpers.ts"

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
  '<div hidden>HIDDEN before a hyphenated close</div-x>HIDDEN after it</div>',
  '<template><template>HIDDEN in an inner template</template>HIDDEN after an inner template</template>',
  '<section hidden><template></section></template>HIDDEN after a close tag in a template</section>',
  '<div hidden><div title=a"b></div>HIDDEN after a quote in an unquoted value</div>',
  // A tag-like string inside a quoted value is text. Read as markup, it would
  // drop everything after it, the visible element below included.
  '<p title="<iframe>"></p>',
  '<p title="<!--"></p>',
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

// How a browser reads tags and inline styles, checked on visibleHtml itself.
test("visibleHtml reads tags and inline styles as a browser does", () => {
  const text = (html: string) => visibleHtml(`<b>Before</b>${html}`).replace(/<[^>]*>/g, " ")
  // A browser drops a tag left open at the end, and everything after it.
  expect(text('<div hidden title="x>HIDDEN</div>after')).not.toContain("HIDDEN")
  expect(text('<p title="x>HIDDEN in an unclosed tag')).not.toContain("HIDDEN")
  // A CSS comment between `display:` and `none` still hides.
  expect(text('<p style="display:/**/none">HIDDEN</p>')).not.toContain("HIDDEN")
  // Each of these renders: HTML and CSS whitespace is ASCII only, a `;` inside
  // a CSS string starts no declaration, and a tag-like string in a quoted
  // value is text.
  for (const html of [
    "<div\u00a0hidden>Shown</div>",
    "<p title=x\u00a0hidden>Shown</p>",
    '<p style="display&#160;:none">Shown</p>',
    '<p style="font-family:&quot;a;display:none&quot;">Shown</p>',
    // An invalid value that only starts with `none` hides nothing.
    '<p style="display:/**/none-block">Shown</p>',
    '<p title="<iframe>">Shown</p>',
  ]) {
    expect(text(html)).toContain("Before")
    expect(text(html)).toContain("Shown")
  }
})
