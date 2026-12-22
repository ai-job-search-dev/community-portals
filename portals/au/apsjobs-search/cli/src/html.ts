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

/** Named references for U+00A0 to U+00FF, in code point order. */
const LATIN1 = `
  nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute
  micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring
  AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml
  times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil
  egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash
  ugrave uacute ucirc uuml yacute thorn yuml
`
/** The rest of HTML 4's names, and HTML 5's for ASCII punctuation, as name:hex. Rarer names stay as written. */
const OTHER = `
  Tab:9 NewLine:a excl:21 QUOT:22 quot:22 num:23 dollar:24 percnt:25 AMP:26 amp:26 apos:27 lpar:28 rpar:29
  ast:2a plus:2b comma:2c period:2e sol:2f colon:3a semi:3b LT:3c lt:3c equals:3d GT:3e gt:3e quest:3f
  commat:40 lbrack:5b lsqb:5b bsol:5c rbrack:5d rsqb:5d Hat:5e lowbar:5f grave:60 lbrace:7b lcub:7b verbar:7c
  vert:7c rbrace:7d rcub:7d OElig:152 oelig:153 Scaron:160 scaron:161 Yuml:178 fnof:192 circ:2c6 tilde:2dc
  Alpha:391 Beta:392 Gamma:393 Delta:394 Epsilon:395 Zeta:396 Eta:397 Theta:398 Iota:399 Kappa:39a Lambda:39b
  Mu:39c Nu:39d Xi:39e Omicron:39f Pi:3a0 Rho:3a1 Sigma:3a3 Tau:3a4 Upsilon:3a5 Phi:3a6 Chi:3a7 Psi:3a8
  Omega:3a9 alpha:3b1 beta:3b2 gamma:3b3 delta:3b4 epsilon:3b5 zeta:3b6 eta:3b7 theta:3b8 iota:3b9 kappa:3ba
  lambda:3bb mu:3bc nu:3bd xi:3be omicron:3bf pi:3c0 rho:3c1 sigmaf:3c2 sigma:3c3 tau:3c4 upsilon:3c5 phi:3c6
  chi:3c7 psi:3c8 omega:3c9 thetasym:3d1 upsih:3d2 piv:3d6 ensp:2002 emsp:2003 numsp:2007 puncsp:2008
  thinsp:2009 hairsp:200a zwnj:200c zwj:200d lrm:200e rlm:200f dash:2010 hyphen:2010 ndash:2013 mdash:2014
  horbar:2015 lsquo:2018 rsquo:2019 sbquo:201a ldquo:201c rdquo:201d bdquo:201e dagger:2020 Dagger:2021
  bull:2022 hellip:2026 permil:2030 prime:2032 Prime:2033 lsaquo:2039 rsaquo:203a oline:203e frasl:2044
  euro:20ac image:2111 weierp:2118 real:211c trade:2122 alefsym:2135 larr:2190 uarr:2191 rarr:2192 darr:2193
  harr:2194 crarr:21b5 lArr:21d0 uArr:21d1 rArr:21d2 dArr:21d3 hArr:21d4 forall:2200 part:2202 exist:2203
  empty:2205 nabla:2207 isin:2208 notin:2209 ni:220b prod:220f sum:2211 minus:2212 lowast:2217 radic:221a
  prop:221d infin:221e ang:2220 and:2227 or:2228 cap:2229 cup:222a int:222b there4:2234 sim:223c cong:2245
  asymp:2248 ne:2260 equiv:2261 le:2264 ge:2265 sub:2282 sup:2283 nsub:2284 sube:2286 supe:2287 oplus:2295
  otimes:2297 perp:22a5 sdot:22c5 lceil:2308 rceil:2309 lfloor:230a rfloor:230b lang:27e8 rang:27e9 loz:25ca
  star:2606 spades:2660 clubs:2663 hearts:2665 diams:2666 check:2713 cross:2717
`
const NAMED_ENTITIES = new Map<string, string>([
  ...LATIN1.trim().split(/\s+/).map((name, i): [string, string] => [name, String.fromCodePoint(0xa0 + i)]),
  ...OTHER.trim().split(/\s+/).map((entry): [string, string] => {
    const [name, hex] = entry.split(":")
    return [name, String.fromCodePoint(parseInt(hex, 16))]
  }),
])

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]*));/g, (m, dec, hex, name) =>
    dec ? numericEntity(parseInt(dec, 10)) : hex ? numericEntity(parseInt(hex, 16)) : (NAMED_ENTITIES.get(name) ?? m),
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

/**
 * Elements dropped whole. SVG and MathML can render text, but they hide it in ways of their own (<desc>,
 * <defs>, attributes, separate parsing rules), so no wording is taken from them. Collapsed <details>
 * stays: its reader can open it.
 */
const UNSEEN = new Set(["template", "datalist", "canvas", "audio", "video", "object", "svg", "math"])
/** Elements whose content is not parsed as markup. Only a textarea's is shown to a reader. */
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
      if (!seen.has(attr) && (attr === "hidden" || attr === "popover" || (attr === "style" && hidingStyle(value)))) hidden = true
      seen.add(attr)
    }
    // Input that ends inside a tag holds no such tag.
    if (i >= html.length) return
    // A dialog shows only once opened.
    if (name === "dialog" && !seen.has("open")) hidden = true
    at = i + 1
    yield { kind: close ? "close" : "open", name, hidden }
    if (!close && RAW.has(name)) {
      const from = at
      skipPast(new RegExp(`</${name}(?=[\\t\\n\\f\\r />])[^>]*>`, "gi"), from)
      if (name === "textarea" && !hidden) yield { kind: "text", text: html.slice(from, at).replace(/<\/textarea[^>]*>$/i, " ") }
    }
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
