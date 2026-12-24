/**
 * Reads an ontology record (kind `ontology`, see records.ts) for ontology_profile: the profile's text held in the
 * store as one record, answered in the same bounded parts the file-backed profiles use.
 */
import { splitParts } from './ontology-seal'

export type OntologyRecordRead = {
  docId: string
  profile: string
  path: string
  size: number
  part: number
  parts: number
  text: string
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Finder = { boardSave: { findFirst: (a: any) => PromiseLike<{ data: unknown } | null> } }

export async function readOntologyRecord(
  db: Finder, docId: string, part = 1,
): Promise<{ read: OntologyRecordRead | null; error: string | null }> {
  const id = docId.trim()
  if (!id || id.length > 200 || id.includes('/')) return { read: null, error: `ontology_profile: ${docId || '(blank)'} is not a record id` }
  const doc = await db.boardSave.findFirst({
    where: { board: 'council', collection: 'records', docId: id },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    select: { data: true },
  })
  const data = (doc?.data ?? null) as Record<string, unknown> | null
  if (!data) return { read: null, error: `no record at records/${id}` }
  if (data.kind !== 'ontology' || typeof data.body !== 'string')
    return { read: null, error: `records/${id} is not an ontology record (kind ${String(data.kind)})` }
  const parts = splitParts(data.body)
  if (!Number.isInteger(part) || part < 1 || part > parts.length)
    return { read: null, error: `records/${id} has ${parts.length} part${parts.length === 1 ? '' : 's'}; part ${part} is out of range` }
  return {
    read: { docId: id, profile: String(data.profile ?? ''), path: String(data.path ?? ''), size: Buffer.byteLength(data.body, 'utf8'),
            part, parts: parts.length, text: parts[part - 1] },
    error: null,
  }
}
