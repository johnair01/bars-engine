/**
 * Look lineage at post time (Wendell, 2026-12-07: "a lot of the looks need to be grouped together and organized. Many
 * supersede each other and they aren't inheriting the changes"; also 2026-11-29 and 2026-12-01 "a new look supersedes
 * older ones on the same thing and must inherit their changes").
 *
 * The board folds a look only when its row names the older look in `supersedes` (a list of ids). Agents wrote `replaces`,
 * a bare string, or nothing, and the older looks stayed open (patreon-phone-walk-look-4 named 24 looks in `replaces`;
 * none folded). So post_rows now normalises the field and, for a look that names nothing, replaces the open looks of the
 * same strand by default. `supersedes: []` is the explicit way to post a parallel look. Pure rules; the store half is in
 * the post_rows handler.
 */

const ALIASES = ['replaces', 'replace', 'supersede', 'replaced'] as const

const idList = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).filter((s): s is string => typeof s === 'string').map(s => s.trim()).filter(Boolean)

export interface Normalised { data: Record<string, unknown>; changed: boolean; from: string[] }

/** `replaces` (and its cousins) and a bare-string `supersedes` become one `supersedes` list; self-links drop out. */
export function normaliseSupersedes(docId: string, data: Record<string, unknown>): Normalised {
  const from: string[] = []
  let named: string[] | undefined = 'supersedes' in data ? idList(data.supersedes) : undefined
  const wasList = Array.isArray(data.supersedes)
  const out: Record<string, unknown> = { ...data }
  for (const a of ALIASES) {
    if (!(a in out)) continue
    named = [...(named ?? []), ...idList(out[a])]
    delete out[a]
    from.push(a)
  }
  if (named === undefined) return { data, changed: false, from }
  const clean = [...new Set(named)].filter(s => s !== docId)
  out.supersedes = clean
  const changed = from.length > 0 || !wasList || clean.length !== idList(data.supersedes).length
  return { data: changed ? out : data, changed, from }
}

/** `abc-look-3` gives stem `abc` and n 3; ids that do not end in `-look-N` have no strand. */
export function lookStrand(id: string): { stem: string; n: number } | null {
  const m = /^(.+)-look-(\d+)$/.exec(id)
  return m ? { stem: m[1], n: Number(m[2]) } : null
}

/**
 * The older open looks of the same strand a new look replaces when it names nothing. `siblings` are the ids found for the
 * stem (any state); `open` the ones with no answer. A look that already has a `supersedes` field (even an empty one)
 * keeps what it said.
 */
export function impliedPredecessors(docId: string, data: Record<string, unknown>, siblings: string[], open: Set<string>): string[] {
  if (data.look !== true || 'supersedes' in data) return []
  const me = lookStrand(docId)
  if (!me) return []
  return siblings.filter(s => {
    const o = lookStrand(s)
    return o && o.stem === me.stem && o.n < me.n && open.has(s)
  }).sort()
}

export interface Predecessor { id: string; state: string; choice?: string; steer?: string; then?: string }

/** What a new look must carry from the looks it replaces: his answers and notes, and what each one had promised. */
export function carryForwardNote(preds: Predecessor[]): string | null {
  const lines = preds.filter(p => p.steer || (p.state === 'answered' && p.choice)).map(p =>
    `${p.id}: ${p.state}${p.choice ? ` ${p.choice}` : ''}${p.steer ? ` — his note: "${p.steer}"` : ''}`)
  return lines.length ? `Carry these forward in the new look's why or checklist: ${lines.join('; ')}.` : null
}

/**
 * The records a look serves: its `links: [{to: "record:<id>", kind: "serves"}]` (the plan "How every look can name the
 * BAR it serves", Dec 12). A look's BAR is the research record behind it, so its picture and his answer join that BAR.
 */
export function recordsServed(data: Record<string, unknown>): string[] {
  const out: string[] = []
  if (Array.isArray(data.links)) for (const l of data.links) {
    const o = (l ?? {}) as Record<string, unknown>
    if (o.kind === 'serves' && typeof o.to === 'string' && o.to.trim().startsWith('record:')) out.push(o.to.trim())
  }
  return [...new Set(out)]
}

/**
 * A new look that names no record takes the records its predecessors served, so a strand keeps its BAR from look to
 * look. A look that already names one keeps what it said.
 */
export function inheritRecordLinks(data: Record<string, unknown>, preds: (Record<string, unknown> | null)[]): { data: Record<string, unknown>; copied: string[] } {
  if (recordsServed(data).length) return { data, copied: [] }
  const copied = [...new Set(preds.flatMap(p => (p ? recordsServed(p) : [])))]
  if (!copied.length) return { data, copied }
  const links = [...(Array.isArray(data.links) ? data.links : []), ...copied.map(to => ({ to, kind: 'serves' }))]
  return { data: { ...data, links }, copied }
}
