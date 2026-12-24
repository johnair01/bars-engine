import { describe, it, expect } from 'vitest'
import { randomBytes } from 'node:crypto'
import { createHash } from 'node:crypto'
import { ArtGateError, issueAuthorization, consumeAuthorization, assertRegistrable, type Brief, type ResolvedReference } from '../foundry-art-gate'

const key = Buffer.from('k'.repeat(32))
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const mk = (id: string, over: Partial<ResolvedReference> = {}): ResolvedReference => {
  const bytes = Buffer.from('pixels-' + id)
  return { sourceBarId: id, sha256: sha(bytes), bytes, visibility: 'public', approval: 'approved', authorizedFor: [], ...over }
}
const store: Record<string, ResolvedReference> = { bench: mk('bench'), med: mk('med'), priv: mk('priv', { visibility: 'private' }), cand: mk('cand', { approval: 'candidate' }) }
const resolve = (id: string) => store[id] ?? null
const provider = { id: 'p1', referenceCapable: true }
const brief = (ids: string[], o: Partial<Brief> = {}): Brief => ({ briefText: 'workbench', bibleVersion: 'bible-v1.1', sourceBarIds: ids, affordance: 'forge here', negativeConstraints: ['no ornate'], ...o })
const issue = (b: Brief, p = provider) => issueAuthorization({ key, brief: b, provider: p, requestId: 'r1', principal: 'u', resolve })
const code = (f: () => unknown) => { try { f() } catch (e) { return (e as ArtGateError).code } return 'none' }

describe('art inheritance gate', () => {
  for (const id of ['bench', 'med']) it(`positive fixture ${id}: issue, consume, register`, () => {
    const b = brief([id]); const a = issue(b)
    const { receipt } = consumeAuthorization({ key, auth: a, brief: b, provider, requestId: 'r1', sentInputs: [store[id].bytes], spent: new Set() })
    expect(assertRegistrable({ receipt, outputSha: 'x', comparisonEvidenceSha: 'c', qualifiedBy: 'q', generatedBy: 'g' }, 'canonical')).toBe(true)
  })
  it('rejects missing, private-unauthorized, candidate refs', () => {
    expect(code(() => issue(brief([])))).toBe('missing-source-refs')
    expect(code(() => issue(brief(['nope'])))).toBe('unresolved-ref')
    expect(code(() => issue(brief(['priv'])))).toBe('unauthorized-private-ref')
    expect(code(() => issue(brief(['cand'])))).toBe('stale-or-unapproved-ref')
  })
  it('rejects text-only substitution, no capable provider, replay, unrelated brief, other request', () => {
    const b = brief(['bench']); const a = issue(b); const spent = new Set<string>()
    const c = (o: object) => code(() => consumeAuthorization({ key, auth: a, brief: b, provider, requestId: 'r1', sentInputs: [store.bench.bytes], spent, ...o }))
    expect(c({ sentInputs: [] })).toBe('provider-input-mismatch')
    expect(c({ sentInputs: [Buffer.from('other')] })).toBe('provider-input-mismatch')
    expect(c({ brief: brief(['bench'], { briefText: 'press' }) })).toBe('brief-mismatch')
    expect(c({ requestId: 'r2' })).toBe('provider-request-mismatch')
    expect(c({})).toBe('none'); expect(c({})).toBe('authorization-replayed')
    expect(c({ now: Date.now() + 1e7, spent: new Set() })).toBe('authorization-expired')
    expect(code(() => issue(b, { id: 'p2', referenceCapable: false }))).toBe('no-reference-capable-provider')
  })
  it('old press/bell/tree failures: reference-free output refuses canonical registration', () => {
    for (const n of ['press', 'bell', 'tree'])
      expect(code(() => assertRegistrable({ outputSha: n }, 'canonical'))).toBe('unbound-output')
  })
  it('exploratory needs author approval and is never promotable', () => {
    expect(code(() => issue(brief(['cand'], { exploratory: { authorApproved: false, approvalRef: '' } })))).toBe('exploratory-not-author-approved')
    const b = brief(['cand'], { exploratory: { authorApproved: true, approvalRef: 'ruling-1' } }); const a = issue(b)
    const { receipt } = consumeAuthorization({ key, auth: a, brief: b, provider, requestId: 'r1', sentInputs: [store.cand.bytes], spent: new Set() })
    expect(code(() => assertRegistrable({ receipt, outputSha: 'x', comparisonEvidenceSha: 'c' }, 'canonical'))).toBe('exploratory-not-promotable')
  })
  it('requires comparison evidence and independent qualifier', () => {
    const b = brief(['bench']); const a = issue(b)
    const { receipt } = consumeAuthorization({ key, auth: a, brief: b, provider, requestId: 'r1', sentInputs: [store.bench.bytes], spent: new Set() })
    expect(code(() => assertRegistrable({ receipt, outputSha: 'x' }, 'qualification'))).toBe('missing-comparison-evidence')
    expect(code(() => assertRegistrable({ receipt, outputSha: 'x', comparisonEvidenceSha: 'c', qualifiedBy: 'g', generatedBy: 'g' }, 'canonical'))).toBe('independent-qualification-required')
  })
  it('tampered authorization fails', () => {
    const b = brief(['bench']); const a = { ...issue(b), providerId: 'p9' }
    expect(code(() => consumeAuthorization({ key, auth: a, brief: b, provider, requestId: 'r1', sentInputs: [store.bench.bytes], spent: new Set() }))).toBe('bad-authorization')
  })
})
