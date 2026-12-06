import { describe, expect, it } from 'vitest'
import { manifestDigest, validateManifest } from '../manifest'

const e = { ref: 'records/cap-1', digest: 'b'.repeat(64), profile: 'body-utf8-v1', maxBytes: 100, required: true, scope: ['w'] }

describe('inheritance manifest', () => {
  it('accepts a typed entry and computes a digest independent of key order', () => {
    const a = validateManifest([e]), b = validateManifest([{ scope: ['w'], required: true, maxBytes: 100, profile: 'body-utf8-v1', digest: e.digest, ref: e.ref }])
    expect(a.ok && b.ok && a.digest === b.digest).toBe(true)
    expect(a.ok && a.digest).toBe(manifestDigest([e] as never))
  })
  it('matches the Python resolver digest (sorted keys, compact separators)', () => {
    // python3 -c "import json,hashlib;print(hashlib.sha256(json.dumps([{...}],sort_keys=True,separators=(',',':')).encode()).hexdigest())"
    expect(manifestDigest([e] as never)).toBe('3407c344eeea130e30f57e77e74c0324cd716639a812d714a73848c1b2ea8c0c')
  })
  it('takes a live file ref only with the live-text profile', () => {
    const live = { ...e, ref: 'live/village-inhabitants-002/state.js', profile: 'live-text-v1' }
    expect(validateManifest([live]).ok).toBe(true)
    expect(validateManifest([{ ...live, profile: 'record-json-v1' }]).ok).toBe(false)
    expect(validateManifest([{ ...e, profile: 'live-text-v1' }]).ok).toBe(false)
  })
  it.each([
    ['no manifest', []], ['not an array', {}], ['ref outside collections', [{ ...e, ref: 'council/x.md' }]],
    ['short digest', [{ ...e, digest: 'abc' }]], ['uppercase digest', [{ ...e, digest: 'B'.repeat(64) }]],
    ['missing profile', [{ ...e, profile: undefined }]], ['zero budget', [{ ...e, maxBytes: 0 }]],
    ['wildcard scope', [{ ...e, scope: ['*'] }]], ['empty scope', [{ ...e, scope: [] }]],
    ['non-ascii scope', [{ ...e, scope: ['wörker'] }]], ['duplicate ref', [e, e]], ['required not boolean', [{ ...e, required: 'yes' }]],
  ])('refuses %s', (_n, m) => { expect(validateManifest(m).ok).toBe(false) })
})
