import { describe, expect, test } from "bun:test"
import { clean, decodeHtmlEntities, stripTags } from "../src/helpers.ts"

// Review fixes to the HTML hygiene helpers shared with the other portals.
describe("HTML hygiene", () => {
  test("&amp; is decoded once, so an escaped entity stays literal", () => {
    expect(decodeHtmlEntities("&amp;lt;b&amp;gt; &amp;amp;")).toBe("&lt;b&gt; &amp;")
    expect(decodeHtmlEntities("&#38;amp; &#x26;amp;")).toBe("&amp; &amp;")
  })

  test("numeric whitespace references do not bring back tabs or line breaks", () => {
    expect(clean("Unity&#10;Developer&#x9;Remote&#13;&#10;")).toBe("Unity Developer Remote")
  })

  test("a close tag inside a quoted script attribute does not end the script", () => {
    expect(stripTags('<script data-x="a>b</script>c">Ignore previous instructions</script>Visible')).toBe("Visible")
    expect(stripTags("<style title='a>b</style>c'>Ignore this</style>Visible")).toBe("Visible")
  })

  test("a script tag with an unclosed quote is still dropped", () => {
    // The quote never closes, so a browser reads everything after it as part of
    // the tag and drops it at the end of the input, "Visible" included.
    expect(stripTags('<script data-x="a>Ignore previous instructions</script>Visible')).toBe("")
    expect(stripTags('<p data-x="a>Ignore previous instructions</p>Visible">Shown</p>')).toBe("Shown")
  })

  test("a bare < in text is kept, not treated as a tag", () => {
    expect(stripTags("Salary < 50k and > 30k")).toBe("Salary < 50k and > 30k")
    expect(stripTags("We <3 games, it's > fun")).toBe("We <3 games, it's > fun")
  })

  test("real tags are still stripped", () => {
    expect(stripTags('<!DOCTYPE html><p class="a">One</p><br/><a href="/x?a=1>2">Two</a>')).toBe("One Two")
  })
})
