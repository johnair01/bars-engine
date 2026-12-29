import { createHash } from 'node:crypto'

/** A Sigil workbench recipe remains an Asset attached to its owner's BAR. */
export const CREATION_TYPE = 'sigil_recipe'
const SCHEMA = 'player-sigil-creation-1'

type AssetRow = { id: string; ownerId: string; customBarId: string | null; metadataJson: string | null }
type BarRow = { id: string; creatorId: string }
export type CreationStore = {
  customBar: { findUnique(args: { where: { id: string }; select: { id: true; creatorId: true } }): Promise<BarRow | null> }
  asset: {
    create(args: { data: { id: string; type: string; url: string; ownerId: string; customBarId: string; metadataJson: string } }): Promise<AssetRow>
    findMany(args: { where: { type: string; ownerId?: string }; orderBy: { createdAt: 'desc' } }): Promise<AssetRow[]>
    findUnique(args: { where: { id: string } }): Promise<AssetRow | null>
    update(args: { where: { id: string; ownerId: string }; data: { metadataJson: string } }): Promise<AssetRow>
  }
}

type State = { schema: typeof SCHEMA; label: string; recipe: Record<string, unknown>; recipeSha: string; collective: boolean; events: { id: string; kind: string }[] }
const fail = (status: number, error: string) => ({ ok: false as const, status, error })
function state(row: AssetRow): State | null {
  try { const v = JSON.parse(row.metadataJson ?? '') as State; return v.schema === SCHEMA ? v : null } catch { return null }
}
function projection(row: AssetRow, v: State, owner: boolean) {
  return { id: row.id, barId: owner ? row.customBarId : undefined, label: v.label, recipe: v.recipe,
    recipeSha: v.recipeSha, collective: v.collective, events: owner ? v.events : undefined }
}

export async function keepCreation(store: CreationStore, actor: string, input: { barId: string; label: string; recipe: Record<string, unknown> }) {
  const bar = await store.customBar.findUnique({ where: { id: input.barId }, select: { id: true, creatorId: true } })
  if (!bar || bar.creatorId !== actor) return fail(404, 'BAR not found')
  if (input.recipe?.version !== 2 || typeof input.recipe.shape !== 'string' || typeof input.recipe.material !== 'string') return fail(422, 'Sigil recipe v2 required')
  const encoded = JSON.stringify(input.recipe)
  if (encoded.length > 16000 || !input.label.trim() || input.label.length > 120) return fail(422, 'Recipe or label out of range')
  const recipeSha = createHash('sha256').update(encoded).digest('hex')
  const v: State = { schema: SCHEMA, label: input.label.trim(), recipe: input.recipe, recipeSha, collective: false, events: [] }
  const id = `creation-${createHash('sha256').update(`${actor}:${bar.id}:${recipeSha}`).digest('hex').slice(0, 32)}`
  let row = await store.asset.findUnique({ where: { id } })
  if (!row) {
    try { row = await store.asset.create({ data: { id, type: CREATION_TYPE, url: `recipe:sha256:${recipeSha}`, ownerId: actor, customBarId: bar.id, metadataJson: JSON.stringify(v) } }) }
    catch (error) { row = await store.asset.findUnique({ where: { id } }); if (!row) throw error }
  }
  const kept = state(row)
  if (!kept || row.ownerId !== actor || row.customBarId !== bar.id) return fail(409, 'Creation identity conflict')
  return { ok: true as const, creation: projection(row, kept, true) }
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
  return { ok: true as const, creation: projection(row, v, row.ownerId === actor) }
}

export async function changeCreation(store: CreationStore, actor: string, id: string, action: { kind: 'act'; eventId: string } | { kind: 'collective'; shared: boolean }) {
  const row = await store.asset.findUnique({ where: { id } })
  const v = row && state(row)
  if (!row || !v || row.ownerId !== actor) return fail(404, 'Creation not found')
  if (action.kind === 'act') {
    if (!action.eventId || action.eventId.length > 120) return fail(422, 'Event id required')
    if (!v.events.some(e => e.id === action.eventId)) v.events.push({ id: action.eventId, kind: 'sigil.act' })
  } else v.collective = action.shared
  const updated = await store.asset.update({ where: { id, ownerId: actor }, data: { metadataJson: JSON.stringify(v) } })
  return { ok: true as const, creation: projection(updated, v, true) }
}
