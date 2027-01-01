import { createHash } from 'node:crypto'
import { COMMONS_SEED_QUEST } from './commons-first-adventure-seed'
import { BENCH_BAR_SOURCE, BENCHES, isBench, type Bench } from './bench-bars'

/** A Sigil workbench recipe remains an Asset attached to its owner's BAR. */
export const CREATION_TYPE = 'sigil_recipe'
const SCHEMA = 'player-sigil-creation-1'

type AssetRow = { id: string; ownerId: string; customBarId: string | null; metadataJson: string | null }
type BarRow = { id: string; creatorId: string }
type LineRow = { id: string; title: string; description: string; status: string; createdAt: Date; questSource: string | null; agentMetadata: string | null }
type NewBar = { id: string; creatorId: string; title: string; description: string; type: 'bar'; status: 'active'; visibility: 'private'
  reward: 0; inputs: '[]'; rootId: string; parentId: string; questSource: string; agentMetadata: string }
export type CreationStore = {
  customBar: {
    findUnique(args: { where: { id: string }; select: { id: true; creatorId: true } }): Promise<BarRow | null>
    findMany(args: { where: { id: { in: string[] }; creatorId: string }; select: Record<keyof LineRow, true> }): Promise<LineRow[]>
    create(args: { data: NewBar }): Promise<unknown>
  }
  asset: {
    create(args: { data: { id: string; type: string; url: string; ownerId: string; customBarId: string; metadataJson: string } }): Promise<AssetRow>
    findMany(args: { where: { type: string; ownerId?: string }; orderBy: { createdAt: 'desc' } }): Promise<AssetRow[]>
    findUnique(args: { where: { id: string } }): Promise<AssetRow | null>
    update(args: { where: { id: string; ownerId: string }; data: { metadataJson: string } }): Promise<AssetRow>
  }
  $queryRaw(strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}
/** The database itself, which can also hold one creation still while it changes. */
export type CreationDb = CreationStore & { $transaction<T>(work: (tx: CreationStore) => Promise<T>): Promise<T> }

type State = { schema: typeof SCHEMA; label: string; recipe: Record<string, unknown>; recipeSha: string; collective: boolean; events: { id: string; kind: string }[]
  /** The workbench BARs on this creation, oldest first. A creation kept before workbenches left BARs has none. */
  line?: string[] }
const fail = (status: number, error: string) => ({ ok: false as const, status, error })
function state(row: AssetRow): State | null {
  try { const v = JSON.parse(row.metadataJson ?? '') as State; return v.schema === SCHEMA ? v : null } catch { return null }
}
function projection(row: AssetRow, v: State, owner: boolean) {
  return { id: row.id, barId: owner ? row.customBarId : undefined, label: v.label, recipe: v.recipe,
    recipeSha: v.recipeSha, collective: v.collective, events: owner ? v.events : undefined }
}

function checkRecipe(recipe: Record<string, unknown>) {
  if (recipe?.version !== 2 || typeof recipe.shape !== 'string' || typeof recipe.material !== 'string') return fail(422, 'Sigil recipe v2 required')
  const encoded = JSON.stringify(recipe)
  if (encoded.length > 16000) return fail(422, 'Recipe or label out of range')
  return { ok: true as const, recipeSha: createHash('sha256').update(encoded).digest('hex') }
}

// A creation is named once, from what it was when it was made, and keeps that name however it changes later.
// `turn` is 0 for the first one, so every creation kept before this rule keeps its id.
const nameCreation = (actor: string, barId: string, recipeSha: string, turn: number) =>
  `creation-${createHash('sha256').update(`${actor}:${barId}:${recipeSha}${turn ? `:${turn}` : ''}`).digest('hex').slice(0, 32)}`

/** Change one creation while nothing else can. Two changes sent together are made one after the other, and both are kept. */
async function whileHeld<T>(db: CreationDb, actor: string, id: string, change: (v: State, tx: CreationStore, barId: string) => T | ReturnType<typeof fail> | Promise<T | ReturnType<typeof fail>>) {
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM assets WHERE id = ${id} FOR UPDATE`
    const row = await tx.asset.findUnique({ where: { id } })
    const v = row && state(row)
    if (!row || !v || row.ownerId !== actor || !row.customBarId) return fail(404, 'Creation not found')
    const refused = await change(v, tx, row.customBarId)
    if (refused && typeof refused === 'object' && 'ok' in refused) return refused as ReturnType<typeof fail>
    const updated = await tx.asset.update({ where: { id, ownerId: actor }, data: { metadataJson: JSON.stringify(v) } })
    return { ok: true as const, creation: projection(updated, v, true) }
  })
}

export type Kept = { eventId: string; bench: Bench; decided: string; changed: string; recipe?: Record<string, unknown> }
const MOST_KEPT = 500
const said = (v: unknown, most: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= most
const benchBarId = (creationId: string, eventId: string) => `bench-${createHash('sha256').update(`${creationId}:${eventId}`).digest('hex').slice(0, 32)}`

/**
 * The one action every workbench uses. The player keeps a change: the creation takes it, and one private BAR says which
 * bench, what they decided and what changed. The BAR's root is the seed the creation grew from and its parent is the BAR
 * before it. Sent twice, it is kept once. It pays nothing: making earns nothing extra (commons-craft-earn-q-1).
 */
export async function keepAtBench(db: CreationDb, actor: string, id: string, kept: Kept) {
  if (!isBench(kept.bench)) return fail(422, 'Unknown workbench')
  if (!said(kept.eventId, 120)) return fail(422, 'Event id required')
  if (!said(kept.decided, 280) || !said(kept.changed, 280)) return fail(422, 'Say what was decided and what changed')
  const checked = kept.recipe ? checkRecipe(kept.recipe) : null
  if (checked && !checked.ok) return checked
  const barId = benchBarId(id, kept.eventId), changed = kept.changed.trim(), decided = kept.decided.trim()
  return whileHeld(db, actor, id, async (v, tx, rootId) => {
    const line = v.line ??= []
    if (line.includes(barId)) return
    if (line.length >= MOST_KEPT) return fail(409, 'This creation holds all the BARs it can')
    await tx.customBar.create({ data: { id: barId, creatorId: actor, title: `${BENCHES[kept.bench]}: ${changed}`.slice(0, 160),
      description: `${decided}\n\n${changed}`, type: 'bar', status: 'active', visibility: 'private', reward: 0, inputs: '[]',
      rootId, parentId: line.at(-1) ?? rootId, questSource: BENCH_BAR_SOURCE,
      agentMetadata: JSON.stringify({ schema: 'bench-bar-1', creationId: id, bench: kept.bench, decided, changed }) } })
    line.push(barId)
    // The same event says where the creation stands now, so a page can set it out again. Saved together, or not at all.
    v.events.push({ id: kept.eventId, kind: 'bench.keep' })
    if (kept.recipe && checked) { v.recipe = kept.recipe; v.recipeSha = checked.recipeSha }
  })
}

/** Where a creation came from, oldest first: the BAR it grew from, then one for each change kept at a workbench. */
async function readLine(store: CreationStore, actor: string, rootId: string, line: string[]) {
  const rows = await store.customBar.findMany({ where: { id: { in: [rootId, ...line] }, creatorId: actor },
    select: { id: true, title: true, description: true, status: true, createdAt: true, questSource: true, agentMetadata: true } })
  return [rootId, ...line].flatMap(barId => {
    const bar = rows.find(r => r.id === barId)
    if (!bar) return []
    const at = bar.createdAt.toISOString()
    if (barId === rootId) {
      const planted = bar.questSource === COMMONS_SEED_QUEST && bar.status === 'active'
      return [{ barId, at, bench: planted ? 'garden-of-ideas' as const : null, title: bar.title, decided: bar.description,
        changed: planted ? 'Planted in the Garden of Ideas' : bar.questSource === COMMONS_SEED_QUEST ? 'Given by the Seed Keeper' : 'Where it began' }]
    }
    let said: { bench?: unknown; decided?: string; changed?: string } = {}
    try { said = JSON.parse(bar.agentMetadata ?? '{}') } catch { /* the title and description still tell it */ }
    return [{ barId, at, bench: isBench(said.bench) ? said.bench : null, title: bar.title, decided: said.decided ?? bar.description, changed: said.changed ?? bar.title }]
  })
}

/** Keep a new creation from the Sigil Foundry, and leave the Foundry's BAR on it. */
export async function makeCreation(db: CreationDb, actor: string, input: { barId: string; label: string; recipe: Record<string, unknown>; decided?: string }) {
  const kept = await keepCreation(db, actor, input)
  // A creation from before this rule has no line, and stays as it was.
  if (!kept.ok) return kept
  if (!kept.lined) return { ok: true as const, creation: kept.creation }
  const { material } = input.recipe, shape = /^d\d+$/.test(String(input.recipe.shape)) ? 'die' : String(input.recipe.shape)
  return keepAtBench(db, actor, kept.creation.id, { eventId: 'made', bench: 'sigil-foundry', decided: said(input.decided, 280) ? input.decided : input.label.trim(),
    changed: `Made ${/^[aeiou]/i.test(shape) ? 'an' : 'a'} ${shape} in ${String(material)}`.slice(0, 280) })
}

export async function keepCreation(store: CreationStore, actor: string, input: { barId: string; label: string; recipe: Record<string, unknown> }) {
  const bar = await store.customBar.findUnique({ where: { id: input.barId }, select: { id: true, creatorId: true } })
  if (!bar || bar.creatorId !== actor) return fail(404, 'BAR not found')
  const checked = checkRecipe(input.recipe)
  if (!checked.ok) return checked
  if (!input.label.trim() || input.label.length > 120) return fail(422, 'Recipe or label out of range')
  const { recipeSha } = checked
  const v: State = { schema: SCHEMA, label: input.label.trim(), recipe: input.recipe, recipeSha, collective: false, events: [], line: [] }
  for (let turn = 0; turn < 100; turn++) {
    const id = nameCreation(actor, bar.id, recipeSha, turn)
    let row = await store.asset.findUnique({ where: { id } })
    if (!row) {
      try { row = await store.asset.create({ data: { id, type: CREATION_TYPE, url: `recipe:sha256:${recipeSha}`, ownerId: actor, customBarId: bar.id, metadataJson: JSON.stringify(v) } }) }
      catch (error) { row = await store.asset.findUnique({ where: { id } }); if (!row) throw error }
    }
    const kept = state(row)
    if (!kept || row.ownerId !== actor || row.customBarId !== bar.id) return fail(409, 'Creation identity conflict')
    if (kept.recipeSha === recipeSha) return { ok: true as const, creation: projection(row, kept, true), lined: !!kept.line }
    // The one with this name has since become something else, so this is a new creation with the next name.
  }
  return fail(409, 'Too many creations started from this recipe')
}

export async function myCreations(store: CreationStore, actor: string) {
  const rows = await store.asset.findMany({ where: { type: CREATION_TYPE, ownerId: actor }, orderBy: { createdAt: 'desc' } })
  return { ok: true as const, creations: rows.flatMap(row => { const v = state(row); return v ? [projection(row, v, true)] : [] }) }
}

export async function collectiveCreations(store: CreationStore) {
  const rows = await store.asset.findMany({ where: { type: CREATION_TYPE }, orderBy: { createdAt: 'desc' } })
  return { ok: true as const, creations: rows.flatMap(row => { const v = state(row); return v?.collective ? [projection(row, v, false)] : [] }) }
}

export async function readCreation(store: CreationStore, actor: string | null, id: string) {
  const row = await store.asset.findUnique({ where: { id } })
  const v = row && state(row)
  if (!row || !v || (row.ownerId !== actor && !v.collective)) return fail(404, 'Creation not found')
  const owner = row.ownerId === actor
  return { ok: true as const, creation: projection(row, v, owner),
    ...(owner && actor && row.customBarId ? { line: await readLine(store, actor, row.customBarId, v.line ?? []) } : {}) }
}

export async function changeCreation(db: CreationDb, actor: string, id: string, action: { kind: 'act'; eventId: string } | { kind: 'collective'; shared: boolean }) {
  if (action.kind === 'act' && (!action.eventId || action.eventId.length > 120)) return fail(422, 'Event id required')
  return whileHeld(db, actor, id, v => {
    if (action.kind === 'collective') v.collective = action.shared
    else if (!v.events.some(e => e.id === action.eventId)) v.events.push({ id: action.eventId, kind: 'sigil.act' })
  })
}
