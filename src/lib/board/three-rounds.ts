/**
 * Three rounds before he looks. Wendell, 2027-01-01 18:43 PT (record opencv-three-rounds-before-review-ruling-20270101-001):
 * an asset "being built without a reference and asks for satisfaction is should fail because it didn't run an OpenCV round",
 * and "we check three times before it gets in front of me".
 *
 * A look says what it is `about`. An asset carries its `reference` and at least three `rounds`, each with the picture before,
 * the picture after, the one thing that changed and the sheet that sets them beside the reference. He sees the last sheet.
 * Numbers never reach him (copier-own-eyes-until-satisfied-ruling-20270101-001), so nothing here reads or asks for a score.
 *
 * What this can tell: the rounds are there, they join up, and each one changed the picture. It cannot tell that the reference
 * was the right one. scripts/looks/rounds.py makes all of it.
 */
export const ABOUT = ['asset', 'reference', 'words', 'play'] as const
export type About = (typeof ABOUT)[number]
export const LEAST_ROUNDS = 3

type Data = Record<string, unknown>
const STORED = /^https:\/\/bars-engine\.vercel\.app\/board\/stills\/sha\/([0-9a-f]{64})\.(?:jpe?g|png|webp|gif)$/i
const PRIVATE = /^sha256:([0-9a-f]{64})$/i
/** A picture is named by its content, so "nothing changed" can be read from the name. A private drawing gives its hash alone. */
const shaOf = (v: unknown): string | null => typeof v === 'string' ? (STORED.exec(v) ?? PRIVATE.exec(v))?.[1].toLowerCase() ?? null : null
const said = (v: unknown, least = 3) => typeof v === 'string' && v.trim().length >= least
const PERCENT = /\bper ?cent\b|%/i

const HOW = 'run scripts/looks/rounds.py (start, round, close): it compares, makes the sheets and prints these fields'

/** Why a look may not go in front of him yet. Empty when it may. `before` is the row as the board holds it now. */
export function roundErrors(data: Data, before: Data | null): string[] {
  // A look that was on the board before this rule keeps its words; the next look in its strand follows the rule.
  if (before && before.about === undefined && data.about === undefined) return []
  const about = data.about
  if (!ABOUT.includes(about as About))
    return [`LOOK NOT POSTED: say what it is \`about\`: asset (a built thing he judges by eye), reference (he picks what to build toward), words or play`]
  const asks = [data.q, ...(Array.isArray(data.options) ? data.options.map(o => (o as Data | null)?.label) : [])].some(t => typeof t === 'string' && PERCENT.test(t))
  if (about === 'reference')
    return asks ? ['LOOK NOT POSTED: it asks for a percent, so it is about an asset and needs its reference and three rounds'] : []
  if (about !== 'asset')
    return said(data.why_no_reference, 12) ? [] : [`LOOK NOT POSTED: a look about ${about} says in \`why_no_reference\` why there is no picture to hold it against`]

  const out: string[] = []
  const reference = shaOf(data.reference)
  if (!reference) out.push('it has no `reference` (a picture in the board\'s store, or sha256:<hash> for a private drawing). With none, post a look about `reference` first')
  const rounds = Array.isArray(data.rounds) ? data.rounds as (Data | null)[] : []
  if (rounds.length < LEAST_ROUNDS) out.push(`it has ${rounds.length} of the ${LEAST_ROUNDS} rounds it needs`)
  const sheets = new Set<string>()
  let last: string | null = null
  rounds.forEach((r, i) => {
    const n = `round ${i + 1}`, was = shaOf(r?.before), now = shaOf(r?.after), sheet = shaOf(r?.sheet)
    if (!was || !now || !sheet) { out.push(`${n} needs \`before\`, \`after\` and \`sheet\`, each a stored picture`); last = now; return }
    if (!said(r?.changed)) out.push(`${n} does not say what \`changed\``)
    if (was === now) out.push(`${n} has the same picture before and after, so nothing changed and it does not count`)
    if (last && was !== last) out.push(`${n} does not start from the picture round ${i} ended on`)
    if (reference && (was === reference || now === reference)) out.push(`${n} uses the reference as its own picture`)
    if ([was, now, reference].includes(sheet) || sheets.has(sheet)) out.push(`${n}'s \`sheet\` is not a new comparison`)
    sheets.add(sheet)
    last = now
  })
  const shown = shaOf(rounds.at(-1)?.sheet)
  if (shown && !String(rounds.at(-1)?.sheet).startsWith('sha256:') && shaOf(data.still) !== shown)
    out.push('its `still` is not the last round\'s sheet, so he would not see the reference beside it')
  if (shown && String(rounds.at(-1)?.sheet).startsWith('sha256:') && !/^https:\/\/claude\.ai\//.test(String(data.href ?? '')))
    out.push('its pictures are private, so `href` has to open the private page where he sees them beside the reference')
  return out.length ? [`LOOK NOT POSTED: ${out.join('; ')}. To fix it, ${HOW}`] : []
}
