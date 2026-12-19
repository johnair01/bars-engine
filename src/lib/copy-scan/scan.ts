/**
 * The publish-time copy gate: a TypeScript port of the page half of scripts/copy-scan.py and scripts/copy_scan_live.py.
 * put_live_files runs it on every .html page it is about to publish, so a page with an "and" chain, a trailing and,
 * a negation pair, a line with no concrete referent or a banned word never goes live. voice-gate-coverage-1, answered A
 * by Wendell on 2026-12-19. The Python files stay the source of the rules; tests/copy-scan-parity.test.ts-style checks
 * live in __tests__/scan.test.ts and compare both on the same sentences.
 */

import { COPY_ALLOW } from './allow'

export const loadCopyAllow = (): string[] => COPY_ALLOW

export type CopyHit = { label: string; sentence: string; line: number; where: 'visible' | 'script' }

const TRAILING = /,\s+and\s+(?=\w)/i
const JOINS = /\band\s+(?:the|a|an|your|his|her|their|its|this|that|these|those|you|he|she|it|we|they|there|nothing|everything|someone|no\s+one|each|every|one|two|three)\s+\w+/i
const BARE_AND = /(?<![,;:])\s+and\s+(?=\w)/gi
const VERBS = '(?:means?|matters?|moves?|opens?|settles?|shifts?|changes?|happens?|works?|counts?|lands?|flows?|pulls?|holds?|stands?|comes?|goes?|gets?|feels?)'
const VAGUE_SUBJECT = new RegExp('^(?:and\\s+|but\\s+|so\\s+)?(?:it|this|that|something(?:\\s+\\w+)?|things|everything|nothing|what\\s+(?:was|is)\\s+\\w+|what\\s+matters)\\s+' + VERBS + '\\b', 'i')
const VAGUE_PHRASE = /\b(?:means? something|it matters|what matters|the whole\s*[.,]|something new|something that|your power|the shape of|feels? alive|the kind of help|its meaning|a sense of|show up fully|in a way that|on a deeper level|the one that is there|share it|rest in (?:it|them)|step into it|what you care about|something in (?:you|me)|what you brought)\b/i
const BARE_FEELING = /^(?:you|it|a \w+|the \w+)\s+(?:feel|feels|are|is|get to|see|have)\s+(?:\w+\s*){1,3}[.!]?$/i
const ABSTRACT = new Set('delight power boundary meaning presence settled present whole something things everything nothing feeling feelings energy space journey shape kind way sense care calm peace joy growth value truth honoured clearly cleanly risk nerve close play matters'.split(' '))
const STOP = new Set('your you that this with what have from into they them will when then there their about just even more been were being does could would should'.split(' '))
const PRESUMED = /\bthe\s+(?:thing|one|part|step|stuff|work|week|call|box|no)\s+(?:that|you|which|got|made|shipped|said|of|on)\b/i
const FRAGMENT = [/^(?:one|two|three|four|five)\s+\w+:\s/i, /^[A-Z]\w*\s+\w+,\s+\w+\s+\w+[.!]$/, /^(?:still|not yet|already)\s+\w+\?$/i]

const NEGATION: [RegExp, string][] = [
  [/,\s*(?:not|never)\s+(?:a|an|the|one)\b/i, 'X, not Y'],
  [/—\s*(?:not|never)\s+/i, 'X — not Y'],
  [/\b(?:is|was|are|were)\s+(?:not|never)\s+(?:a|an|the)\b.*?[,.]\s*(?:it|they|that)\s+(?:is|are)\b/i, 'is not X, it is Y'],
  [/^\s*Not\s+(?:a|an|the)?\s*\w/i, 'Not X. Y.'],
  [/\brather than\b/i, 'X rather than Y'],
  [/\bnot\s+\w+[^.?!]{0,40},\s*(?:but|just)\b/i, 'not X, but Y'],
  [/\b(?:you're|you are|we're|we are|they're|it's|this is|that's|i'm)\s+not\b/i, "you're not X, you're Y"],
  [/\b(?:isn't|aren't|wasn't|weren't|don't|doesn't|didn't|won't|can't|cannot)\b/i, 'contracted negation'],
  [/\b(?:instead of|more than just|isn't just|not just|not only)\b/i, 'X instead of Y'],
  [/\b(?:is|are|was|were|does|do|did|has|have|can|could|will|would|chose|choose)\s+(?:not|never)\b/i, 'plain negation'],
  [/\bthere\s+(?:is|are)\s+no\b/i, 'there is no X'],
  [/\bnot\s+yet\b/i, 'not yet'],
  [/\bnever\b/i, 'never'],
]
const BANNED = /\b(delve|tapestry|testament to|seamless|robust|supercharge|unleash|elevate your|in today'?s world|navigate the landscape|leverage(?:s|d)?\s+the)\b/i
const HEDGE = /\b(it'?s worth noting|it'?s important to (?:note|consider)|moreover|furthermore|additionally)\b/i

const trimQuotes = (s: string) => s.trim().replace(/^['"‘’“”]+|['"‘’“”]+$/g, '')

function noReferent(s: string): string | null {
  const t = trimQuotes(s)
  if (VAGUE_SUBJECT.test(t)) return 'no concrete referent (vague subject)'
  if (VAGUE_PHRASE.test(t)) return 'no concrete referent (vague phrase)'
  if (t.split(/\s+/).length <= 5 && BARE_FEELING.test(t)) return 'no concrete referent (a feeling with nothing it is about)'
  const content = (t.match(/[A-Za-z’']+/g) ?? []).map((w) => w.toLowerCase()).filter((w) => w.length > 3 && !STOP.has(w))
  if (content.length && content.every((w) => ABSTRACT.has(w))) return 'no concrete referent (abstract words only)'
  return null
}

export function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter((s) => s.trim())
}

export function shapes(text: string): [string, string][] {
  const out: [string, string][] = []
  for (const s of sentences(text)) {
    if (TRAILING.test(s)) out.push(['trailing and', s])
    else if (JOINS.test(s)) out.push(['and joins two clauses', s])
    else if ((s.match(BARE_AND) ?? []).length >= 2) out.push(['and chain', s])
    const nr = noReferent(s)
    if (nr) out.push([nr, s])
    if (PRESUMED.test(s)) out.push(['presumed "the" (the reader was never shown it)', s])
    const t = trimQuotes(s)
    if (FRAGMENT.some((f) => f.test(t))) out.push(['fragment (not a complete sentence)', s])
  }
  return out
}

export function scanText(text: string, allow: string[] = []): [string, string][] {
  const low = text.toLowerCase()
  if (allow.some((a) => a && low.includes(a))) return []
  const hits = shapes(text)
  const t = text.trim()
  if (t.split(/\s+/).length >= 4) {
    for (const [pat, label] of NEGATION) if (pat.test(t)) { hits.push([label, t]); break }
    if (BANNED.test(t)) hits.push(['banned word', t])
    if (HEDGE.test(t)) hits.push(['hedge/transition', t])
  }
  return hits
}

// ---- pages -----------------------------------------------------------------------------------------------------

const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))
const SKIP = new Set(['style', 'template', 'noscript', 'svg'])
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden/i
const CODE_STRING = /[{};]|=>|\bfunction\b|\breturn\b|\bvar\s|\bconst\s|^\s*[.#[>*]|\w\(\)|[\w-]+\s*:\s*[#\w.%()-]+\s*;|^https?:|^\/|\.(?:js|css|png|jpe?g|webp|glb|json|mp3|ogg|svg)\b|^[\w./:#-]+$|[A-Za-z]+_[A-Za-z_]+|\$\{/
const TAGSTRIP = /<[^>]+>/g
const norm = (s: string) => decodeEntities(s.replace(TAGSTRIP, ' ')).replace(/\s+/g, ' ').trim()

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp|rsquo|lsquo|rdquo|ldquo|mdash|ndash|hellip);/gi, (_m, e: string) => {
    const k = e.toLowerCase()
    if (k.startsWith('#x')) return String.fromCodePoint(parseInt(k.slice(2), 16))
    if (k.startsWith('#')) return String.fromCodePoint(parseInt(k.slice(1), 10))
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' } as Record<string, string>)[k] ?? _m
  })
}

type Seg = { line: number; text: string; where: 'visible' | 'hidden' | 'script' }

/** What a player reads on a page: visible text nodes, plus the words inside quoted script strings. */
export function extract(html: string): Seg[] {
  const segs: Seg[] = []
  const stack: { tag: string; hidden: boolean; skip: boolean }[] = []
  const lineAt = (i: number) => html.slice(0, i).split('\n').length
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)|</g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) {
      if (stack.some((s) => s.skip)) continue
      const t = norm(m[4])
      if (t) segs.push({ line: lineAt(m.index), text: t, where: stack.some((s) => s.hidden) ? 'hidden' : 'visible' })
      continue
    }
    if (!m[2]) continue
    const closing = m[1] === '/', tag = m[2].toLowerCase()
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag === tag) { stack.length = i; break }
      continue
    }
    if (VOID.has(tag)) continue
    if (tag === 'script' || tag === 'style') {
      const end = html.toLowerCase().indexOf('</' + tag, re.lastIndex)
      const body = html.slice(re.lastIndex, end < 0 ? html.length : end)
      if (tag === 'script') scriptStrings(body, lineAt(re.lastIndex), segs)
      re.lastIndex = end < 0 ? html.length : end
      continue
    }
    const attrs = m[3] ?? ''
    const hidden = /\bhidden\b/i.test(attrs) || /aria-hidden\s*=\s*["']true/i.test(attrs) || HIDDEN_STYLE.test(attrs) || /type\s*=\s*["']hidden/i.test(attrs)
    if (!/\/\s*$/.test(attrs)) stack.push({ tag, hidden, skip: SKIP.has(tag) })
  }
  return segs
}

const STRINGS = [/'([^'\\\n]*(?:\\.[^'\\\n]*)*)'/g, /"([^"\\\n]*(?:\\.[^"\\\n]*)*)"/g, /`([^`$\\\n]*(?:\\.[^`$\\\n]*)*)`/g]

function scriptStrings(body: string, baseLine: number, segs: Seg[]) {
  body.split('\n').forEach((line, i) => {
    if (line.trimStart().startsWith('//')) return
    for (const pat of STRINGS) {
      for (const m of line.matchAll(pat)) {
        let raw = m[1].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\`/g, '`')
        if (raw.includes('<') && raw.includes('>')) raw = norm(raw)
        else if (CODE_STRING.test(raw)) continue
        const t = norm(raw)
        if (t.split(/\s+/).length >= 4) segs.push({ line: baseLine + i - 1, text: t, where: 'script' })
      }
    }
  })
}

/** Findings in one page's text, deduplicated by sentence and label. Hidden text is not counted. */
export function scanPage(html: string, allow: string[] = []): CopyHit[] {
  const seen = new Set<string>(), out: CopyHit[] = []
  for (const s of extract(html)) {
    if (s.where === 'hidden') continue
    for (const [label, sentence] of scanText(s.text, allow)) {
      const key = norm(sentence).toLowerCase() + '|' + label
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ label, sentence: norm(sentence).slice(0, 200), line: s.line, where: s.where })
    }
  }
  return out
}

/** The `<game>/<file>` paths the gate reads: .html pages, except a game's exploratory candidate/ folder. */
export function copyGated(path: string): boolean {
  return /\.html?$/i.test(path) && !/\/candidate\//.test(path)
}

export function refusal(path: string, hits: CopyHit[]): string {
  const lines = hits.slice(0, 8).map((h) => `  line ${h.line} [${h.label}] ${h.sentence.slice(0, 140)}`)
  const more = hits.length > 8 ? `\n  and ${hits.length - 8} more` : ''
  return `${path}: refused, ${hits.length} copy finding${hits.length === 1 ? '' : 's'} (voice gate, .claude/skills/no-ai-slop/concrete-referent.md). Rewrite each line, then publish again; `
    + `candidate/ pages are exploratory and are not read.\n${lines.join('\n')}${more}`
}
