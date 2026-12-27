import 'server-only'
import { latestDoc } from '@/lib/board/store'
import { finalizeFoundryFile } from '@/lib/board/foundry-files'
import { registerProtectedPreview, ownerState, editExhibit, type Deps } from '@/lib/live/ledger'
import { capabilityOf, type Who } from '@/lib/live/worldsmith'

type Item = { id: string; label: string; sha: string; bytes: number; name: string; kind: 'concept' | 'bar' }
const SHA = /^[a-f0-9]{64}$/
const ID = /^[a-z0-9][a-z0-9._-]{1,79}$/
type RecordData = Record<string, unknown>
const fail = (status: number, error: string) => ({ ok: false as const, status, error })
const asObject = (v: unknown): RecordData => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Invalid custody entry')
  return v as RecordData
}

/** Only import a held Council custody receipt. Never accept client-provided bytes, file IDs,
 * hashes or approval. The caller must be an authenticated room owner. */
export async function importPrivateCustody(d: Deps, room: string, who: Who, receiptId: string) {
  if (capabilityOf(who) !== 'owner') return fail(who ? 403 : 401, 'Room owner authorization required')
  if (!ID.test(receiptId)) return fail(400, 'Invalid custody receipt ID')
  const state = await ownerState(d, room, who)
  if (!state.ok) return state
  const record = await latestDoc('council', 'records', receiptId)
  if (!record || record.kind !== 'research' || record.status !== 'reference' || typeof record.body !== 'string') return fail(404, 'Custody receipt not found')
  const receipt = asObject(JSON.parse(record.body))
  if (!Array.isArray(receipt.components) || receipt.components.length < 1 || receipt.components.length > 39 ||
      receipt.verified !== receipt.components.length + 1 || receipt.publicSharingChange !== false || receipt.chargeChange !== 0) return fail(422, 'Not a complete private custody receipt')
  const original = asObject(receipt.original)
  const entries: Item[] = []
  const seen = new Set<string>()
  function add(id: string, label: string, raw: RecordData, name: string, kind: Item['kind']) {
    if (!ID.test(id) || seen.has(id) || typeof raw.sha256 !== 'string' || !SHA.test(raw.sha256) ||
        typeof raw.bytes !== 'number' || !Number.isSafeInteger(raw.bytes) || raw.bytes < 1 || raw.bytes > 3 * 1024 * 1024 ||
        !/^[a-z0-9._-]+\.png$/i.test(name)) throw new Error('Invalid or duplicate private custody entry')
    seen.add(id)
    entries.push({ id, label, sha: raw.sha256, bytes: raw.bytes, name, kind })
  }
  // The original is the collection's concept; component identities are the existing BAR IDs.
  const parentId = typeof record.parentId === 'string' ? record.parentId : ''
  if (!ID.test(parentId)) return fail(422, 'Missing integration parent')
  const parent = await latestDoc('council', 'records', parentId)
  if (!parent || typeof parent.title !== 'string') return fail(422, 'Integration parent missing')
  const root = parentId.replace(/-bible-integration-\d+$/, '')
  add(root + '-concept', parent.title.split(' — ')[0] + ' — original concept', original, 'original.png', 'concept')
  for (const v of receipt.components) {
    const c = asObject(v), id = String(c.barId ?? '')
    if (!ID.test(id)) return fail(422, 'Invalid BAR identity')
    const bar = await latestDoc('council', 'records', id)
    if (!bar || typeof bar.body !== 'string' || typeof bar.title !== 'string') return fail(422, 'Missing constituent BAR')
    const body = asObject(JSON.parse(bar.body))
    if (body.cropSha256 !== c.sha256 || body.sourceSha256 !== original.sha256 || body.chargePoolRef !== receipt.chargePoolRef) return fail(422, 'Constituent provenance mismatch')
    add(id, bar.title, c, String(c.archiveEntry ?? '').split('/').pop() ?? '', 'bar')
  }
  if (state.exhibit.pins.length + entries.filter(e => !state.exhibit.pins.some(p => p.ref.startsWith('uaf:' + e.id + '@'))).length > 60) return fail(422, 'Insufficient room exhibit capacity')
  // Finalize the already deposited private objects. This re-reads and hashes every byte;
  // no public storage, new upload or fake Foundry record is involved.
  const files = []
  for (const e of entries) {
    const f = await finalizeFoundryFile({ researchId: receiptId, title: e.label, source: 'Private Council custody receipt ' + receiptId + '; constituent ' + e.id, name: e.name, type: 'image/png', classification: 'private aesthetic evidence', sha: e.sha, chunks: [e.sha] })
    if (!f.verified || f.file.sha !== e.sha || f.file.size !== e.bytes) return fail(422, 'Private file verification failed')
    files.push({ e, f })
  }
  const refs: { ref: string; label: string }[] = []
  for (const { e, f } of files) {
    const result = await registerProtectedPreview(d, who, { id: e.id, label: e.label, fileId: f.fileId, sha: e.sha, kind: e.kind })
    if (!result.ok) return result
    refs.push({ ref: result.ref, label: e.label })
  }
  // Replay is idempotent; preserve all prior pins and sharing choices.
  const current = await ownerState(d, room, who)
  if (!current.ok) return current
  const ops = refs.filter(r => !current.exhibit.pins.some(p => p.ref === r.ref)).map(r => ({ op: 'pin' as const, ...r, shared: false }))
  if (ops.length) {
    const result = await editExhibit(d, room, who, ops, current.sha ?? '')
    if (!result.ok) return result
  }
  return { ok: true as const, receiptId, count: refs.length, refs, newlyPinned: ops.length }
}
