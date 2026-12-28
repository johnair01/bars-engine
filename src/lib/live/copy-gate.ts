/**
 * The publish gate for player copy (council board row voice-gate-coverage-1, answered A on 2026-12-19).
 *
 * put_live_files runs this over every .html and .js file it is about to publish. A page with hits is refused and the
 * answer lists them, so the session rewrites the line before a player can read it. The patterns are the ones
 * scripts/copy-scan.py and .claude/skills/no-ai-slop/scan.py use; tests/test_copy_gate_parity.py keeps the two lists
 * in step. A file under `<game>/candidate/` is exploratory and is not read, the same as the inheritance gate.
 */
import { isCandidatePath } from '@/lib/work/inheritance-gate'
import voices from '@/lib/story-quest/voices.json'

export type CopyHit = { label: string; text: string }

const TRAILING = /,\s+and\s+(?=\w)/i
const JOINS = new RegExp(
  '\\band\\s+(?:the|a|an|your|his|her|their|its|this|that|these|those|you|he|she|it|we|they|there|nothing|everything|someone|' +
  'no\\s+one|each|every|one|two|three)\\s+\\w+', 'i')
const BARE_AND = /(?<![,;:])\s+and\s+(?=\w)/gi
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
]
const BANNED = /\b(delve|tapestry|testament to|seamless|robust|supercharge|unleash|elevate your|in today'?s world|navigate the landscape|leverage(?:s|d)?\s+the)\b/i
const HEDGE = /\b(it'?s worth noting|it'?s important to (?:note|consider)|moreover|furthermore|additionally)\b/i
const CODE_STRING = /[{};]|=>|\bfunction\b|\breturn\b|\bvar\s|\bconst\s|^\s*[.#[>*]|\w\(\)|^https?:|^\/|\.(?:js|css|png|jpe?g|webp|glb|json|mp3|ogg|svg)\b|^[\w./:#-]+$|[A-Za-z]+_[A-Za-z_]+|\$\{/

export function scanSentence(text: string): CopyHit[] {
  const out: CopyHit[] = []
  const t = text.trim()
  for (const s of t.split(/(?<=[.!?])\s+/).filter((x) => x.trim())) {
    if (TRAILING.test(s)) out.push({ label: 'trailing and', text: s })
    else if (JOINS.test(s)) out.push({ label: 'and joins two clauses', text: s })
    else if ((s.match(BARE_AND) ?? []).length >= 2) out.push({ label: 'and chain', text: s })
  }
  if (t.split(/\s+/).length >= 4) {
    const neg = NEGATION.find(([p]) => p.test(t))
    if (neg) out.push({ label: neg[1], text: t })
    if (BANNED.test(t)) out.push({ label: 'banned word', text: t })
    if (HEDGE.test(t)) out.push({ label: 'hedge/transition', text: t })
  }
  return out
}

/**
 * Shapes a villager may use, by the exact line they say. Wendell, card villager-speech-checker-q-1, 2026-12-28: "Yes,
 * villager by villager. Only the habits heard in lines I passed." Each shape in `pull.speech` names the passed line that
 * proves it. A line that is not in voices.json gets no leave.
 */
const LEAVE = new Map<string, Set<string>>()
const strings = (x: unknown): string[] => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : [])
for (const v of Object.values(voices.voices)) {
  const shapes = new Set<string>(v.pull.speech.map((s) => s.shape))
  const { plays, around } = v.pull as { plays: { turns: { line: string }[] }[]; around?: object }
  for (const l of [...v.passed, ...strings(v.life), ...plays.flatMap((p) => p.turns.map((t) => t.line)), ...strings(around)]) if (l.includes(' ')) LEAVE.set(l, shapes)
}
/** The reader below cuts a double-quoted line at its apostrophes too, so a piece of a villager's line counts as the line. */
const mayUse = (text: string, shape: string) => [...LEAVE].some(([l, shapes]) => shapes.has(shape) && l.includes(text))

function scriptStrings(src: string): string[] {
  const out: string[] = []
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  for (const re of [/'([^'\\\n]*(?:\\.[^'\\\n]*)*)'/g, /"([^"\\\n]*(?:\\.[^"\\\n]*)*)"/g, /`([^`$\\\n]*(?:\\.[^`$\\\n]*)*)`/g]) {
    for (const m of code.matchAll(re)) {
      const s = m[1].replace(/\\'/g, "'").replace(/\\"/g, '"')
      if (s.length >= 12 && /\s/.test(s) && /[a-z]/.test(s) && !CODE_STRING.test(s)) out.push(s)
    }
  }
  return out
}

/** The words a player reads in one published file: tag text and prose-like script strings. */
export function playerText(path: string, src: string): string[] {
  if (/\.js$/i.test(path)) return scriptStrings(src)
  const scripts: string[] = []
  const body = src
    .replace(/<script[^>]*>([\s\S]*?)<\/script>/gi, (_m, js: string) => { scripts.push(js); return ' ' })
    .replace(/<(style|template|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
  const nodes = body.split(/<[^>]+>/).map((s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim())
    .filter((s) => s.split(' ').length >= 4)
  return [...nodes, ...scripts.flatMap(scriptStrings)]
}

export function copyHits(path: string, src: string): CopyHit[] {
  const seen = new Set<string>()
  const out: CopyHit[] = []
  for (const line of playerText(path, src)) {
    if (line.split(/\s+/).length < 4 || line.includes('http')) continue
    for (const h of scanSentence(line)) {
      if (mayUse(line, h.label)) continue
      const k = h.label + '|' + h.text
      if (!seen.has(k)) { seen.add(k); out.push(h) }
    }
  }
  return out
}

/** Refusal text for the files in one put, or null when every page is clean. */
export function copyGate(files: { path: string; text?: string }[]): string | null {
  const lines: string[] = []
  for (const f of files) {
    if (typeof f.text !== 'string' || !/\.(html?|js)$/i.test(f.path) || isCandidatePath(f.path)) continue
    const hits = copyHits(f.path, f.text)
    if (hits.length) lines.push(`${f.path}: ${hits.length} line(s)`, ...hits.slice(0, 12).map((h) => `  [${h.label}] ${h.text.slice(0, 140)}`))
  }
  return lines.length
    ? 'put_live_files refused: player copy fails the voice gate (scripts/copy-scan.py rules). Rewrite each line so it names its thing in complete sentences, then publish again. ' +
      'Put a work-in-progress page under <game>/candidate/.\n' + lines.join('\n')
    : null
}
