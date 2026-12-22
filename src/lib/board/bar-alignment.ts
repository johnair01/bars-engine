/**
 * @file Campaign alignment for BAR records (kind `bar`) at the governed write boundaries.
 * @description Wendell, 2026-12-13: "What Campaign does that BAR connect to. We need to make a ticket such that BARs
 * created and aligned toward campaigns is key." Ticket cmxmgbkm200ia1lobjwho5zxl; inherits integral-steering-contract-002
 * and gm-open-the-quest-campaign-investiture-002 ("distinguish candidate from evidenced relationships; do not invent
 * campaign identities").
 *
 * Existing convention this builds on, not a parallel ontology: a BAR record carries `parentId` (the quest or BAR it
 * grows from) and `campaignId` (the campaign it serves), and a quest carries `barType: 'quest'`. A campaign is a record
 * whose id names a campaign (`living-animation-workshop-campaign-001`) or whose `barType`/`kind` is `campaign`.
 * Before this file nothing checked those fields and nothing turned them into graph edges, so a BAR could name no
 * campaign at all (the SourceCred developmental-discernment insight BAR did exactly that).
 *
 * A NEW BAR record (or any write that carries `alignment`) must declare one of two things in `alignment`:
 *   aligned:   { status: 'aligned', campaign, parent?, milestone, secondary?: [{ campaign, evidence }] }
 *   unaligned: { status: 'unaligned', reason }     (a private or seed BAR, named as such, never given a made-up campaign)
 * `campaign` defaults to the record's `campaignId` and `parent` to its `parentId`; when both are given they must agree.
 * Every named record must exist, the parent's chain must reach the campaign, and a secondary relationship needs
 * evidence that is itself an existing record. Prose that names a campaign is a warning, never an edge: only a declared,
 * validated alignment is persisted (edgesOfAlignment, used by edgesOfRecord).
 * An existing BAR rewritten without `alignment` is left alone: no retroactive edits, no automatic mint.
 */

export type Doc = Record<string, unknown>
/** The latest stored record by id, or null when the store has none. */
export type Lookup = (docId: string) => Promise<Doc | null>

export const MAX_ANCESTRY = 12

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const ID = /^[a-z0-9][\w.-]*[\w]$/i
const list = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [])
  .filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean)

/** A campaign id by its name: `...-campaign-001`, `...-subcampaign-001`. */
export const CAMPAIGN_ID = /(^|-)(sub)?campaign(-|$)/

export function isCampaign(id: string, doc: Doc | null): boolean {
  if (!doc) return false
  return CAMPAIGN_ID.test(id) || doc.barType === 'campaign' || doc.kind === 'campaign' || doc.isCampaign === true
}

export type Secondary = { campaign: string; evidence: string[] }
export type Alignment =
  | { status: 'unaligned'; reason: string }
  | { status: 'aligned'; campaign: string; parent: string; milestone: string; secondary: Secondary[] }

export type AlignmentResult = { ok: boolean; errors: string[]; warnings: string[]; alignment: Alignment | null }

const parentOf = (d: Doc): string => str(d.parentId) || str(d.parent)
const campaignOf = (d: Doc): string => str(d.campaignId)

/**
 * The parent chain of a record, nearest first: the ids reached by following `parentId` (or `parent`) from `start`,
 * stopping at a record with none, a loop or MAX_ANCESTRY. `broken` names the first id the store does not hold.
 */
export async function walkParents(start: string, lookup: Lookup, first?: Doc | null):
  Promise<{ chain: string[]; docs: Map<string, Doc>; broken: string | null; loop: boolean }> {
  const chain: string[] = [], docs = new Map<string, Doc>()
  let id = start, doc = first ?? null, broken: string | null = null, loop = false
  for (let i = 0; i < MAX_ANCESTRY && id; i++) {
    if (chain.includes(id)) { loop = true; break }
    doc = doc ?? await lookup(id)
    if (!doc) { broken = id; break }
    chain.push(id); docs.set(id, doc)
    id = parentOf(doc); doc = null
  }
  return { chain, docs, broken, loop }
}

/** Whether `campaign` is on the path from `parent` upward: the parent is the campaign, or its chain, or a chain record's `campaignId`, reaches it. */
async function reaches(parent: string, campaign: string, lookup: Lookup, batch: Map<string, Doc>) {
  const look: Lookup = async id => batch.get(id) ?? lookup(id)
  const w = await walkParents(parent, look)
  const hit = w.chain.includes(campaign) || [...w.docs.values()].some(d => campaignOf(d) === campaign || str((d.alignment as Doc | undefined)?.campaign) === campaign)
  return { hit, ...w }
}

/**
 * Judge the alignment a BAR record declares. `data` is the whole document as it will stand; `lookup` finds stored
 * records; `batch` holds records written in the same call, so a campaign and its first BAR can land together.
 */
export async function alignmentCheck(docId: string, data: Doc, lookup: Lookup, batch: Map<string, Doc> = new Map()): Promise<AlignmentResult> {
  const errors: string[] = [], warnings: string[] = []
  const fail = (m: string) => { errors.push(m) }
  const look: Lookup = async id => batch.get(id) ?? lookup(id)
  const a = data.alignment
  if (a === undefined || a === null) {
    return { ok: false, errors: ['a new bar record declares its campaign: alignment {status:"aligned", campaign, milestone} or {status:"unaligned", reason}; '
      + 'text that mentions a campaign is not a link'], warnings, alignment: null }
  }
  if (typeof a !== 'object' || Array.isArray(a)) return { ok: false, errors: ['alignment is an object'], warnings, alignment: null }
  const o = a as Doc
  const status = str(o.status)

  if (status === 'unaligned') {
    for (const k of ['campaign', 'parent', 'milestone', 'secondary'] as const)
      if (o[k] !== undefined) fail(`alignment is unaligned and also names ${k}: pick one (an unaligned BAR names no campaign)`)
    if (campaignOf(data)) fail(`alignment is unaligned but campaignId is ${campaignOf(data)}`)
    if (!str(o.reason)) fail('an unaligned bar says why in alignment.reason (a private seed, not yet placed)')
    const named = new Set((str(data.body).match(/[a-z0-9][a-z0-9-]*-(?:sub)?campaign-\d+/gi) ?? []).map(s => s.toLowerCase()))
    for (const id of named) if ((await look(id)) && isCampaign(id, await look(id))) warnings.push(`the text names campaign ${id} but no edge is declared; the text alone is not a link`)
    return errors.length ? { ok: false, errors, warnings, alignment: null } : { ok: true, errors, warnings, alignment: { status: 'unaligned', reason: str(o.reason) } }
  }
  if (status !== 'aligned') return { ok: false, errors: ['alignment.status is "aligned" or "unaligned"'], warnings, alignment: null }

  const topCampaign = campaignOf(data), campaign = str(o.campaign) || topCampaign
  if (str(o.campaign) && topCampaign && str(o.campaign) !== topCampaign)
    fail(`alignment.campaign ${str(o.campaign)} contradicts campaignId ${topCampaign}`)
  if (!campaign) fail('an aligned bar names its campaign (alignment.campaign or campaignId)')
  const topParent = parentOf(data)
  const parent = str(o.parent) || topParent || campaign
  if (str(o.parent) && topParent && str(o.parent) !== topParent) fail(`alignment.parent ${str(o.parent)} contradicts parentId ${topParent}`)
  const milestone = str(o.milestone)
  if (!milestone) fail('an aligned bar says what it contributes to: alignment.milestone, the current milestone or quest it moves')
  for (const [k, v] of [['campaign', campaign], ['parent', parent]] as const)
    if (v && !ID.test(v)) fail(`alignment ${k} is a record id, not prose: "${v.slice(0, 40)}"`)
  if (campaign === docId || parent === docId) fail('a bar cannot be its own campaign or parent')

  let campaignDoc: Doc | null = null
  if (campaign && ID.test(campaign) && campaign !== docId) {
    campaignDoc = await look(campaign)
    if (!campaignDoc) fail(`campaign ${campaign} is not a record the store holds (dangling); name an existing campaign, never a new id`)
    else if (!isCampaign(campaign, campaignDoc)) fail(`${campaign} is a record but not a campaign (its id names no campaign and its barType is ${str(campaignDoc.barType) || 'unset'})`)
  }
  if (parent && ID.test(parent) && parent !== docId && campaignDoc) {
    const r = await reaches(parent, campaign, look, batch)
    if (r.broken) fail(`parent chain breaks at ${r.broken}, which the store does not hold (dangling)`)
    else if (r.loop) fail('parent chain loops')
    else if (!r.hit) fail(`parent ${parent} does not lead to campaign ${campaign} (its chain: ${r.chain.join(' > ') || parent}); the claim contradicts the ancestry`)
  }

  const secondary: Secondary[] = []
  if (o.secondary !== undefined && !Array.isArray(o.secondary)) fail('alignment.secondary is a list of {campaign, evidence}')
  for (const s of Array.isArray(o.secondary) ? o.secondary : []) {
    const so = (s ?? {}) as Doc, sc = str(so.campaign), ev = list(so.evidence)
    if (!sc || !ID.test(sc)) { fail('a secondary relationship names a campaign id'); continue }
    if (sc === campaign) { fail(`secondary campaign ${sc} repeats the primary one`); continue }
    const sd = await look(sc)
    if (!sd || !isCampaign(sc, sd)) { fail(`secondary campaign ${sc} is not a campaign record the store holds`); continue }
    if (!ev.length) { fail(`secondary ${sc} needs evidence: the id of a record showing the contribution`); continue }
    const missing: string[] = []
    for (const e of ev) if (!ID.test(e) || !(await look(e))) missing.push(e)
    if (missing.length) { fail(`secondary ${sc} cites evidence the store does not hold: ${missing.join(', ')}`); continue }
    secondary.push({ campaign: sc, evidence: ev })
  }
  if (errors.length) return { ok: false, errors, warnings, alignment: null }
  return { ok: true, errors, warnings, alignment: { status: 'aligned', campaign, parent, milestone, secondary } }
}

/**
 * The edges a validated alignment persists. The primary campaign is `serves`; the parent is `parent`; a secondary
 * campaign and its evidence are `cites` (a candidate relationship, weaker than serves). The milestone is stored on the
 * record, not made into a node, unless it is itself a record id.
 */
export function edgesOfAlignment(docId: string, data: Doc): { from: string; to: string; kind: 'serves' | 'parent' | 'cites' }[] {
  const from = `record:${docId}`, out: { from: string; to: string; kind: 'serves' | 'parent' | 'cites' }[] = []
  const a = data.alignment as Doc | undefined
  const campaign = str(a?.campaign) || campaignOf(data)
  const parent = str(a?.parent) || parentOf(data)
  const rec = (id: string) => (ID.test(id) && id !== docId ? `record:${id}` : '')
  if (str(a?.status) === 'unaligned') return out
  if (rec(campaign)) out.push({ from, to: rec(campaign), kind: 'serves' })
  if (rec(parent)) out.push({ from, to: rec(parent), kind: 'parent' })
  if (a && Array.isArray(a.secondary)) for (const s of a.secondary as Doc[]) {
    if (rec(str(s.campaign))) out.push({ from, to: rec(str(s.campaign)), kind: 'cites' })
    for (const e of list(s.evidence)) if (rec(e)) out.push({ from, to: rec(e), kind: 'cites' })
  }
  const ms = str(a?.milestone)
  if (rec(ms)) out.push({ from, to: rec(ms), kind: 'cites' })
  const seen = new Set<string>()
  return out.filter(e => { const k = `${e.to}|${e.kind}`; return seen.has(k) ? false : (seen.add(k), true) })
}

export type Gated = { docId: string; refusal: string; warnings: string[] } | { docId: string; refusal: null; warnings: string[] }

/**
 * Judge every BAR in a write. A document is checked when it is a new BAR (the store holds no record of that id) or when
 * it carries `alignment`; an existing BAR rewritten without one passes, so nothing is edited retroactively. `docs` are the
 * records of one call, in order. Returns one verdict per checked BAR.
 */
export async function gateBars(docs: { collection: string; docId: string; mode?: string; data: unknown }[], lookup: Lookup): Promise<Gated[]> {
  const batch = new Map<string, Doc>()
  for (const d of docs) if (d.collection === 'records' && d.data && typeof d.data === 'object') batch.set(d.docId, d.data as Doc)
  const out: Gated[] = []
  for (const d of docs) {
    if (d.collection !== 'records' || !d.data || typeof d.data !== 'object' || Array.isArray(d.data)) continue
    const data = d.data as Doc
    // A document that is not a BAR and cannot merge onto one costs no store read.
    if (data.kind !== 'bar' && d.mode !== 'update') continue
    const prior = await lookup(d.docId)
    // An update merges onto the stored record, so judge the whole document as it will stand.
    const whole: Doc = d.mode === 'update' && prior ? { ...prior, ...data } : data
    if (whole.kind !== 'bar') continue
    if (prior && whole.alignment === undefined) continue
    const r = await alignmentCheck(d.docId, whole, lookup, batch)
    out.push({ docId: d.docId, refusal: r.ok ? null : `bar alignment refused: ${r.errors.join('; ')}`, warnings: r.warnings })
  }
  return out
}

/**
 * Read a BAR's campaign ancestry back from the store and from the edges it persisted: what it declares, the chain from the
 * record up to its campaign, which declared links have a persisted edge, and campaigns its text names with no edge.
 */
export async function readAlignment(docId: string, lookup: Lookup, edgesOut: (node: string) => Promise<{ node: string; kind: string }[]>) {
  const doc = await lookup(docId)
  if (!doc) return null
  const declared = doc.alignment as Doc | undefined
  const campaign = str(declared?.campaign) || campaignOf(doc)
  const w = await walkParents(docId, lookup, doc)
  const edges = await edgesOut(`record:${docId}`)
  const has = (to: string, kind: string) => edges.some(e => e.node === `record:${to}` && e.kind === kind)
  const wantedEdges = edgesOfAlignment(docId, doc).map(e => ({ to: e.to.slice('record:'.length), kind: e.kind }))
  const legacy = !declared
  const named = [...new Set((str(doc.body).match(/[a-z0-9][a-z0-9-]*-(?:sub)?campaign-\d+/gi) ?? []).map(s => s.toLowerCase()))]
  const textOnly = named.filter(id => id !== campaign && !has(id, 'serves') && !has(id, 'cites'))
  return {
    docId,
    status: declared ? str(declared.status) : (campaign ? 'legacy-campaignId' : 'undeclared'),
    campaign: campaign || null,
    isCampaign: isCampaign(docId, doc),
    milestone: str(declared?.milestone) || null,
    ancestry: w.chain, ancestryBrokenAt: w.broken, ancestryLoops: w.loop,
    campaignOnChain: campaign ? w.chain.includes(campaign) || [...w.docs.values()].some(d => campaignOf(d) === campaign) : false,
    declaredEdges: wantedEdges.map(e => ({ ...e, persisted: has(e.to, e.kind) })),
    legacy,
    textMentionsWithoutEdge: textOnly,
  }
}

/** The stored latest record by id, through the board's save log. */
export function storeLookup(db: { boardSave: { findFirst: (a: never) => Promise<{ data: unknown } | null> } }): Lookup {
  return async docId => {
    const row = await db.boardSave.findFirst({ where: { board: 'council', collection: 'records', docId }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] } as never)
    const d = row?.data
    return d && typeof d === 'object' && !Array.isArray(d) ? d as Doc : null
  }
}
