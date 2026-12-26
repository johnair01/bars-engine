/**
 * Two capacities for the blank Council Board page (Quest 1, Grow Up).
 *
 * The Diplomat's: a page blank enough for whoever signs in. `personal` lists the lines that carry a given name, he or
 * she, an email address, a phone number written 503-555-0142, a trigger id, or a latitude or longitude with decimals. It
 * does not know a street address, another country's phone number or a name spelled in code, so a person has the last look.
 * `withoutComments` serves the same program with its comments left at home.
 * The Sage's: what a page can let go of. `ifTabLeaves` says what a tab holds, which lines still reach for it, and which
 * sentences elsewhere promise it, so a tab is let go with its promises kept. An id in the middle of a list of ids, as in
 * `aria-describedby="other this"`, is not seen.
 *
 * The person's names are passed in and never written here.
 */
import { parse } from 'acorn'
import { transformSync } from 'esbuild'

const RAW = new Set(['script', 'style', 'textarea', 'title'])
const TAG = /<(\/?)([a-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/iy

/** The page in pieces: text, comments, tags, and the insides of tags whose text is not markup. Joined, they are the page. */
export function pieces(html) {
  const out = []
  let i = 0, text = 0
  const add = (kind, end, more) => { if (text < i) out.push({ kind: 'text', at: text, raw: html.slice(text, i) }); out.push({ kind, at: i, raw: html.slice(i, end), ...more }); i = text = end }
  while (i < html.length) {
    if (html[i] !== '<') { i++; continue }
    if (html.startsWith('<!--', i)) { const end = /^<!--(?:-?>|[\s\S]*?--!?>)/.exec(html.slice(i)); add('comment', end ? i + end[0].length : html.length); continue }
    TAG.lastIndex = i
    const m = TAG.exec(html)
    if (!m) { i++; continue }
    const name = m[2].toLowerCase()
    add(m[1] ? 'close' : 'open', i + m[0].length, { name, attrs: m[3] })
    if (!m[1] && RAW.has(name)) {
      const rest = html.slice(i).search(new RegExp(`</${name}[\\s>/]`, 'i'))
      if (rest !== 0) add('raw', rest < 0 ? html.length : i + rest, { name, attrs: m[3] })
    }
  }
  if (text < i) out.push({ kind: 'text', at: text, raw: html.slice(text) })
  return out
}

const attr = (attrs, name) => { const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')); return m ? (m[1] ?? m[2] ?? m[3]) : null }
/** esbuild's loader for a raw piece, or null when it is not code to read: data, an import map, a shader, a template. */
const loader = ({ name, attrs }) => name === 'style' ? 'css'
  : name === 'script' && /^(|module|(text|application)\/(java|ecma)script)$/i.test((attr(attrs, 'type') ?? '').split(';')[0].trim()) ? 'js' : null

/** Comments out, everything else the same program. A parser does it, so a `//` inside a string or a link is safe. */
export function withoutComments(html) {
  return pieces(html).map((p) => {
    if (p.kind === 'comment') return ''
    const as = p.kind === 'raw' && p.raw.trim() ? loader(p) : null
    if (!as) return p.raw
    return '\n' + transformSync(p.raw, { loader: as, legalComments: 'none', charset: 'utf8', target: 'esnext' }).code.replace(/<\/(script|style)/gi, '<\\/$1')
  }).join('')
}

const ALWAYS = [['email', /[\w.+-]+@[\w-]+\.[a-z]{2,}/i], ['trigger id', /\btrig_\w{8,}/], ['phone', /(?:\+\d{1,3}[ .-]?)?\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/],
  ['map position', /\b(?:lat|latitude|lng|lon|longitude)["']?\s*[=:]\s*["']?-?\d+\.\d+/i], ['he or she', /(?<![\w$.])(?:he|him|his|himself|she|her|hers|herself)(?![\w$])/i]]
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `names` match in any case as whole words, also inside an address or an id such as `demo-robin`. */
export function personal(html, names = []) {
  const tests = [...names.filter(Boolean).map((n) => ['name', new RegExp(`(?<!\\p{L})${escaped(n.normalize('NFC'))}(?:s)?(?!\\p{L})`, 'iu')]), ...ALWAYS]
  return html.normalize('NFC').split('\n').flatMap((line, i) => {
    const what = [...new Set(tests.filter(([, re]) => re.test(line)).map(([w]) => w))]
    return what.length ? [{ line: i + 1, what }] : []
  })
}

/** From the tag that opens the tab to the tag that shuts it, past any section inside it. */
function span(html, tab) {
  const all = pieces(html)
  const start = all.findIndex((p) => p.kind === 'open' && attr(p.attrs, 'id') === `view-${tab}`)
  if (start < 0) throw new Error(`no tab called ${tab}`)
  let depth = 0
  for (const p of all.slice(start)) {
    if (p.name !== all[start].name || (p.kind !== 'open' && p.kind !== 'close')) continue
    depth += p.kind === 'open' ? 1 : -1
    if (!depth) return [all[start].at, p.at + p.raw.length]
  }
  throw new Error(`the ${tab} tab never shuts`)
}

/** The page with its comments turned to spaces, so a line number is still the file's. Code that does not parse keeps its comments: a line too many is safe, a line missed is not. */
function hushed(html) {
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  return pieces(html).map((p) => {
    if (p.kind === 'comment') return blank(p.raw)
    const as = p.kind === 'raw' ? loader(p) : null
    if (as === 'css') return p.raw.replace(/\/\*[\s\S]*?\*\//g, blank)
    if (as !== 'js') return p.raw
    const notes = []
    try { parse(p.raw, { ecmaVersion: 'latest', sourceType: attr(p.attrs, 'type') === 'module' ? 'module' : 'script', onComment: (_, __, from, to) => notes.push([from, to]) }) } catch { return p.raw }
    let out = '', at = 0
    for (const [from, to] of notes) { out += p.raw.slice(at, from) + blank(p.raw.slice(from, to)); at = to }
    return out + p.raw.slice(at)
  }).join('')
}

/** The words on the tab itself, or its name with a capital when it has none. */
function labelOf(html, tab) {
  const all = pieces(html), at = all.findIndex((p) => p.kind === 'open' && attr(p.attrs, 'id') === `tab-${tab}`)
  const text = at < 0 ? '' : (all.slice(at + 1).find((p) => p.kind !== 'text' || p.raw.trim())?.raw ?? '').trim()
  return text && !text.startsWith('<') ? text : tab[0].toUpperCase() + tab.slice(1)
}

export function ifTabLeaves(html, tab) {
  const [open, shut] = span(html, tab)
  const holds = [...html.slice(open, shut).matchAll(/\bid=(["'])(.+?)\1/g)].map((m) => m[2])
  const ids = [...holds, `tab-${tab}`, `n-${tab}`]
  const lineOf = (at) => html.slice(0, at).split('\n').length
  const first = lineOf(open), last = lineOf(shut)
  const outside = hushed(html).split('\n').map((text, i) => ({ text, line: i + 1 })).filter(({ line }) => line < first || line > last)
  const label = labelOf(html, tab), name = escaped(label)
  // A label of two words is a promise wherever it is said. One word, such as Open, needs "tab" or a word like "on" beside it.
  const said = new RegExp(/\s/.test(label) ? `\\b${name}\\b` : `\\b${name} (?:tab|view)\\b|\\b(?:on|to|in|under) (?:the )?${name}\\b(?! [A-Z])`)
  // A page also reaches a tab by its bare name, or by an id it builds from the name: 'tab-' + which.
  const byName = new RegExp(`['"\`#]${escaped(tab)}['"\`]`), built = /['"`#](?:tab|view|n)-(?:['"`]\s*\+|\$\{)/
  const reaches = outside.flatMap(({ text, line }) => {
    const hit = ids.filter((id) => new RegExp(`['"\`#]${escaped(id)}(?![\\w-])`).test(text))
    const how = [...(hit.length ? ['id'] : []), ...(byName.test(text) ? ['name'] : []), ...(built.test(text) ? ['built id'] : [])]
    return how.length ? [{ line, how, ids: hit }] : []
  })
  return { holds, reaches, promises: outside.filter(({ text }) => said.test(text) && !text.includes(`id="tab-${tab}"`)).map(({ line }) => line) }
}
