import 'server-only'
import { latestDoc } from './store'
import { verifiedReference } from './foundry-images'

/** Verify the exact approved reference, never a caller-supplied verified flag.
 * Call from an already authorized Foundry construction entry point.
 */
export async function requireConstructionReference(input: {
  researchId: string; referenceId: string; expectedOriginalSha: string
}) {
  if (!/^[a-f0-9]{64}$/.test(input.expectedOriginalSha)) throw new Error('Expected original SHA required')
  const record = await latestDoc('council', 'records', input.referenceId)
  if (!record || record.recordType !== 'visual-reference' || record.researchId !== input.researchId ||
      record.approval !== 'approved' || record.status !== 'reference') {
    throw new Error('Construction requires an approved visual reference for this research')
  }
  const original = record.original as {sha?: string; size?: number; type?: string} | undefined
  const published = record.published as {sha?: string; size?: number; type?: string} | undefined
  if (original?.sha !== input.expectedOriginalSha || !published?.sha) throw new Error('Reference identity mismatch')
  for (const item of [original, published]) {
    if (!item.sha || !item.type?.startsWith('image/')) throw new Error('Invalid image reference metadata')
    const actual = await verifiedReference(item.sha)
    if (!actual || actual.type !== item.type || actual.bytes.length !== item.size) {
      throw new Error('Reference storage integrity mismatch')
    }
  }
  return { referenceId: input.referenceId, researchId: input.researchId, originalSha: original.sha, publishedSha: published.sha }
}
