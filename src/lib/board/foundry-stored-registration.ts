import 'server-only'
import { resolveStoredReference } from './foundry-stored-reference'
import { publishFoundryEvidence, verifiedReference } from './foundry-images'
import { listResearchReferences } from './store'

/** Internal adapter: the caller supplies a server-reviewed, authorized association.
 * Never deserialize this object directly from an MCP or HTTP request. */
export type ReviewedStoredAssociation = {
  manifestPath: string
  manifestSha: string
  artifactPath: string
  expectedOriginalSha: string
  researchId: string
  title: string
  classification: string
  approval: 'approved' | 'candidate' | 'unapproved'
  approvalScope: string
  decisions: string
}
export async function registerReviewedStoredReference(association: ReviewedStoredAssociation, dryRun = true) {
  const resolved = await resolveStoredReference(association)
  const {researchId, title, classification, approval, approvalScope, decisions} = association
  if (!researchId || !title || !classification || !approvalScope ||
      !['approved','candidate','unapproved'].includes(approval) ||
      (approval === 'approved' && !decisions.trim())) throw new Error('Missing reviewed association authority.')
  const existing = []
  for (let offset = 0; ; offset += 50) {
    const page = await listResearchReferences(researchId, 50, offset)
    for (const row of page) {
      const original = row.data.original as {sha?: string} | undefined
      if (original?.sha === resolved.sha256) existing.push(row.id)
    }
    if (page.length < 50) break
    if (offset >= 4950) throw new Error('Reference inventory exceeds review bound.')
  }
  if (existing.length) {
    if (!(await verifiedReference(resolved.sha256))) throw new Error('Existing association has missing original bytes.')
    return {status:'existing' as const, referenceIds:existing, sha256:resolved.sha256, size:resolved.size}
  }
  const source = `Pinned manifest ${association.manifestPath} sha256:${resolved.manifestSha}; original ${resolved.artifactPath}; authority scope: ${approvalScope}`
  if (dryRun) return {status:'resolved' as const, sha256:resolved.sha256, size:resolved.size, researchId, approval, approvalScope}
  const receipt = await publishFoundryEvidence(resolved.bytes, {
    researchId, title, classification, approval, decisions, source, role:'reference',
    expectedOriginalSha:resolved.sha256
  })
  return {status:'registered' as const, receipt}
}
