// Output hygiene helpers. Entity decoding and stripInvisible are based on community-portals'
// linkedin-search (cli/src/helpers.ts); the markup reader is this portal's own.

/**
 * Convert a Unicode code point to a string. Uses `fromCodePoint` (not
 * `fromCharCode`) so supplementary-plane code points (e.g. emoji, U+1F600)
 * decode correctly, and drops out-of-range values instead of throwing.
 */
function numericEntity(cp: number): string {
  // Browsers read 128-159 as Windows-1252, where &#146; is an apostrophe.
  if (cp >= 128 && cp <= 159) return new TextDecoder("windows-1252").decode(Uint8Array.of(cp))
  return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ""
}

const NAMED_ENTITIES: Record<string, string> = {
  lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", amp: "&",
  lsquo: "\u2018", rsquo: "\u2019", sbquo: "\u201a", ldquo: "\u201c", rdquo: "\u201d", bdquo: "\u201e",
  ndash: "\u2013", mdash: "\u2014", hellip: "\u2026", bull: "\u2022", middot: "\u00b7", ensp: " ", emsp: " ", thinsp: " ",
  copy: "\u00a9", reg: "\u00ae", trade: "\u2122", deg: "\u00b0", plusmn: "\u00b1", times: "\u00d7", frac12: "\u00bd", frac14: "\u00bc", frac34: "\u00be",
  euro: "\u20ac", pound: "\u00a3", cent: "\u00a2", sect: "\u00a7", laquo: "\u00ab", raquo: "\u00bb", le: "\u2264", ge: "\u2265", rarr: "\u2192",
  aacute: "\u00e1", agrave: "\u00e0", acirc: "\u00e2", auml: "\u00e4", aring: "\u00e5", atilde: "\u00e3", ccedil: "\u00e7",
  eacute: "\u00e9", egrave: "\u00e8", ecirc: "\u00ea", euml: "\u00eb", iacute: "\u00ed", icirc: "\u00ee", iuml: "\u00ef", ntilde: "\u00f1",
  oacute: "\u00f3", ograve: "\u00f2", ocirc: "\u00f4", ouml: "\u00f6", oslash: "\u00f8", uacute: "\u00fa", ucirc: "\u00fb", uuml: "\u00fc",
  Eacute: "\u00c9", Ouml: "\u00d6", Uuml: "\u00dc", Auml: "\u00c4",
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]*));/g, (m, dec, hex, name) =>
    dec ? numericEntity(parseInt(dec, 10)) : hex ? numericEntity(parseInt(hex, 16)) : Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : m,
  )
}

/**
 * Characters a reader of the posting never sees but a model reading this
 * output does: C0/C1 controls other than tab, newline and carriage return, the
 * soft hyphen, bidi marks/embeddings/overrides/isolates, zero-width characters
 * and invisible operators, the BOM, variation selectors, and Unicode tag
 * characters (U+E0000-E007F) and blank-looking fillers, which can spell out a whole hidden instruction.
 * Listing text is third-party data, and these arrive raw in a portal's JSON or
 * markup as easily as through a numeric entity.
 */
const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­؜᠎​-‏‪-‮⁠-⁯︀-️﻿\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}\u115F\u1160\u2800\u3164\uFFA0]/gu

/** Strip INVISIBLE_CHARS from every string in a result, recursively: the CLI's output boundary. */
export function stripInvisible<T>(value: T): T {
  if (typeof value === "string") return value.replace(INVISIBLE_CHARS, "") as T
  if (Array.isArray(value)) return value.map(stripInvisible) as T
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripInvisible(v)])) as T
  }
  return value
}

/** Elements whose text a reader never sees, whatever their style. */
const UNSEEN = new Set(["template", "datalist", "canvas", "audio", "video", "object", "svg", "math"])
/** Elements whose content is not parsed as markup. None of it is part of a posting's text. */
const RAW = new Set(["script", "style", "title", "textarea", "xmp", "noscript", "iframe", "noembed", "noframes"])
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])
const BLOCK = new Set(["p", "li", "ul", "ol", "div", "h1", "h2", "h3", "h4", "h5", "h6"])
const INLINE = new Set(["a", "abbr", "b", "code", "em", "font", "i", "mark", "o:p", "s", "small", "span", "strong", "sub", "sup", "u"])

/** Whether an inline style hides its element, read the way a browser would: entities, comments and escapes resolved. */
function hidingStyle(value: string): boolean {
  const css = decodeHtmlEntities(value.replace(/&#(\d+|x[0-9a-f]+)(?![0-9a-f;])/gi, "&#$1;"))
  // A reference this file cannot decode may spell anything, so count it as hiding.
  if (/&[#a-z]/i.test(css)) return true
  const plain = css
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "")
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex) => numericEntity(parseInt(hex, 16)))
    .replace(/\\/g, "")
  if (/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|mso-hide\s*:\s*all)/i.test(plain)) return true
  return [...plain.matchAll(/(?:^|;)\s*(?:opacity|font-size)\s*:([^;]*)/gi)].some((m) => parseFloat(m[1]) <= 0)
}

type Token = { kind: "text"; text: string } | { kind: "open" | "close"; name: string; hidden: boolean }

/**
 * Split markup into text and tags by the HTML standard's tokenizer rules, so that what counts as a
 * tag, an attribute or a comment here is what counts as one in a browser. "<" starts a tag only
 * before a letter, "/", "!" or "?", which keeps text such as "salary < 100k" whole.
 */
function* tokenize(html: string): Generator<Token> {
  const space = /[\t\n\f\r ]/
  let at = 0
  /** Move past the next `end`, or to the end of the input when there is none. */
  const skipPast = (end: RegExp, from: number) => {
    end.lastIndex = from
    at = end.exec(html) ? end.lastIndex : html.length
  }
  while (at < html.length) {
    const markup = /<(?=[a-z!?/])/gi
    markup.lastIndex = at
    const start = markup.exec(html)?.index ?? html.length
    if (start > at) yield { kind: "text", text: html.slice(at, start) }
    if (start === html.length) return
    if (html.startsWith("<!--", start)) {
      skipPast(/^-?>|--!?>/g, start + 4)
      // "<!-->" and "<!--->" are whole comments.
      const empty = /^<!---?>/.exec(html.slice(start, start + 6))
      if (empty) at = start + empty[0].length
      continue
    }
    const close = html[start + 1] === "/"
    let i = start + (close ? 2 : 1)
    if (!/[a-z]/i.test(html[i] ?? "")) {
      skipPast(/>/g, i)
      continue
    }
    const nameStart = i
    while (i < html.length && !/[\t\n\f\r />]/.test(html[i])) i++
    const name = html.slice(nameStart, i).toLowerCase()
    let hidden = UNSEEN.has(name)
    const seen = new Set<string>()
    while (i < html.length && html[i] !== ">") {
      if (html[i] === "/" || space.test(html[i])) {
        i++
        continue
      }
      const attrStart = i++
      while (i < html.length && !/[\t\n\f\r />=]/.test(html[i])) i++
      const attr = html.slice(attrStart, i).toLowerCase()
      while (i < html.length && space.test(html[i])) i++
      let value = ""
      if (html[i] === "=") {
        i++
        while (i < html.length && space.test(html[i])) i++
        const quote = html[i]
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, i + 1)
          value = html.slice(i + 1, end === -1 ? html.length : end)
          i = end === -1 ? html.length : end + 1
        } else {
          const valueStart = i
          while (i < html.length && html[i] !== ">" && !space.test(html[i])) i++
          value = html.slice(valueStart, i)
        }
      }
      // A browser keeps the first of a repeated attribute.
      if (!seen.has(attr) && (attr === "hidden" || (attr === "style" && hidingStyle(value)))) hidden = true
      seen.add(attr)
    }
    // Input that ends inside a tag holds no such tag.
    if (i >= html.length) return
    at = i + 1
    yield { kind: close ? "close" : "open", name, hidden }
    if (!close && RAW.has(name)) skipPast(new RegExp(`</${name}(?=[\\t\\n\\f\\r />])[^>]*>`, "gi"), at)
  }
}

/**
 * The text a reader of the page would see, entities decoded, with "\n" where a block ends.
 * Markup hides text in ways a plain tag strip keeps, which would hand the model words the
 * posting's reader never saw. Hidden text ends only at a close tag that matches exactly: when the
 * nesting is malformed, browsers repair it by rules not repeated here, so the rest is dropped.
 * Tricks that need a renderer (off-screen, text the colour of its background, a style sheet) are not caught.
 */
function readableText(html: string): string {
  let out = ""
  /** Open elements from the hidden one inwards; empty while text is visible. */
  const hiddenIn: string[] = []
  for (const token of tokenize(html)) {
    if (hiddenIn.length > 0) {
      if (token.kind === "text") continue
      if (token.kind === "close") {
        if (hiddenIn.at(-1) === token.name) hiddenIn.pop()
      } else {
        // Raw-text elements follow other rules inside SVG and MathML, where one could fake the end.
        if (RAW.has(token.name) && hiddenIn.some((name) => name === "svg" || name === "math")) break
        if (!VOID.has(token.name) && !RAW.has(token.name)) hiddenIn.push(token.name)
      }
    } else if (token.kind === "text") {
      out += decodeHtmlEntities(token.text).replace(/\s+/g, " ")
    } else if (token.kind === "open" && token.hidden && !VOID.has(token.name)) {
      if (!RAW.has(token.name)) hiddenIn.push(token.name)
    } else if (token.name === "br" || (token.kind === "close" && BLOCK.has(token.name))) {
      out += "\n"
    } else if (token.kind === "open" && token.name === "li") {
      out += "\n- "
    } else if (!INLINE.has(token.name)) {
      out += " "
    }
  }
  return out
}

/** A one-line field as plain text. */
export function clean(html: string): string {
  return readableText(html).replace(/\s+/g, " ").trim()
}

/** Rich text to plain text, keeping paragraphs and list items on their own lines. */
export function blockText(html: unknown): string {
  if (typeof html !== "string") return ""
  return readableText(html)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
