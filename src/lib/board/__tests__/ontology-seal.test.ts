import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { allowedPath, readObject, setBackend } from '../content-store'
import { canonBlock, ontologyProfile } from '../pipeline'
import { isLaw, putContent } from '../put-content'
import { PART_BYTES, sealOf, splitParts } from '../ontology-seal'
import { memoryBackend } from './memory-backend'

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures', n), 'utf8')
const sha = (t: string) => createHash('sha256').update(t).digest('hex')
const MANIFEST = fx('ontology-manifest.yaml')
const CANON = fx('play-canon.md')
const ATLAS = fx('atlas-slice.yaml')
const P = 'ontology/v0.1/'
const FILES: Record<string, string> = {
  'ontology/manifest.yaml': MANIFEST,
  [P + 'QUICKSTART.md']: '# Quickstart\nline\n',
  [P + 'source/design-philosophy-draft-v0.1.md']: '# Philosophy\n',
  [P + 'source/design-ontology-model-v0.1.md']: '# Model\n',
  [P + 'source/design-ontology-v0.1.yaml']: Array.from({ length: 900 }, (_, i) => `key_${i}: ${'v'.repeat(40)}`).join('\n') + '\n',
  [P + 'source/atlas-mechanics.yaml']: ATLAS,
  'canon/play-canon.md': CANON,
}
const GAME = ['QUICKSTART.md', 'source/design-philosophy-draft-v0.1.md', 'source/design-ontology-model-v0.1.md', 'source/design-ontology-v0.1.yaml'].map(f => P + f)
const revisionOf = (files: Record<string, string>, commit = 'abc1234def5678900000') => JSON.stringify({
  repo: 'wendell-britt/Six-faces-council', commit,
  files: Object.fromEntries(Object.keys(files).filter(p => p !== 'ontology/manifest.yaml').concat('ontology/manifest.yaml').map(p => [p, sha(files[p])])),
})
const seedAll = (extra: Record<string, string> = {}) => ({ ...FILES, 'ontology/revision.json': revisionOf(FILES), ...extra })

describe('the profile parser (real manifest)', () => {
  beforeEach(() => setBackend(memoryBackend(seedAll()).backend))

  it('lists exactly five profiles and game_design loads four files, not current_sources children', async () => {
    const p = await ontologyProfile('game_design')
    expect(p.kinds).toEqual(['default', 'game_design', 'council_deliberation', 'aesthetic_excavation', 'implementation_translation'])
    expect(p.loads).toEqual(GAME)
    expect(p.error).toBeNull()
    expect((await ontologyProfile('atlas_mechanics')).error).toContain('no load profile named atlas_mechanics')
  })

  it('answers an index with the revision and a lit seal by default, no text', async () => {
    const p = await ontologyProfile('game_design')
    expect(p.index?.map(i => i.path)).toEqual(GAME)
    expect(p.index?.every(i => i.in_store && i.sha)).toBe(true)
    expect(p.revision?.pushed_from).toBe('pushed from commit abc1234def56 (self-attested)')
    expect(p.seal?.state).toBe('lit')
    expect(p.read).toBeUndefined()
  })
})

describe('bounded reads', () => {
  beforeEach(() => setBackend(memoryBackend(seedAll()).backend))

  it('never answers a part over 16,384 bytes, cuts on a line, and every part is exact', async () => {
    const path = P + 'source/design-ontology-v0.1.yaml'
    const first = await ontologyProfile('game_design', { path })
    expect(first.read?.parts).toBeGreaterThan(1)
    expect(first.read?.sha).toBe(sha(FILES[path]))
    let joined = ''
    for (let n = 1; n <= first.read!.parts; n++) {
      const r = (await ontologyProfile('game_design', { path, part: n })).read!
      expect(Buffer.byteLength(r.text)).toBeLessThanOrEqual(PART_BYTES)
      expect(r.text.endsWith('\n')).toBe(true)
      joined += r.text
    }
    expect(joined).toBe(FILES[path])
    expect((await ontologyProfile('game_design', { path, part: 99 })).error).toContain('is not one of them')
  })

  it('cuts one very long line by character, under the cap', () => {
    const parts = splitParts('é'.repeat(20_000))
    expect(parts.every(p => Buffer.byteLength(p) <= PART_BYTES)).toBe(true)
    expect(parts.join('')).toBe('é'.repeat(20_000))
  })

  it('refuses a path outside the profile, and reads revision.json', async () => {
    const out = await ontologyProfile('game_design', { path: 'council/faces.yaml' })
    expect(out.error).toContain('is not in the game_design profile')
    const rev = await ontologyProfile('game_design', { path: 'ontology/revision.json' })
    expect(JSON.parse(rev.read!.text).commit).toBe('abc1234def5678900000')
  })

  it('pins a read to an old sha after a newer push', async () => {
    const { backend, objects } = memoryBackend(seedAll())
    setBackend(backend)
    const path = P + 'QUICKSTART.md'
    const old = sha(FILES[path])
    // a newer version replaces the manifest entry; the old object stays under sha/
    const newer = '# Quickstart\nchanged\n'
    objects.set('sha/' + sha(newer), { bytes: new TextEncoder().encode(newer), type: 'text/markdown; charset=utf-8' })
    const m = JSON.parse(new TextDecoder().decode(objects.get('manifest.json')!.bytes))
    m.files[path] = { sha: sha(newer), type: 'text/markdown; charset=utf-8', size: newer.length }
    objects.set('manifest.json', { bytes: new TextEncoder().encode(JSON.stringify(m)), type: 'application/json' })
    setBackend(backend)
    const pinned = await ontologyProfile('game_design', { path, sha: old })
    expect(pinned.read?.text).toBe(FILES[path])
    expect(pinned.read?.pinned).toBe(true)
    expect(pinned.read?.note).toContain('pinned to an older sha')
    expect((await ontologyProfile('game_design', { path })).read?.text).toBe(newer)
    expect((await ontologyProfile('game_design', { path, sha: 'f'.repeat(64) })).error).toContain('holds no object')
    expect(await readObject(old)).not.toBeNull()
  })
})

describe('the seal', () => {
  it('goes dark naming the path when one sha changes, and when a source is missing', async () => {
    const drift = { ...FILES, [P + 'QUICKSTART.md']: '# changed after the revision\n' }
    setBackend(memoryBackend({ ...drift, 'ontology/revision.json': revisionOf(FILES) }).backend)
    const p = await ontologyProfile('game_design')
    expect(p.seal?.state).toBe('dark')
    expect(p.seal?.drifted.map(d => d.path)).toEqual([P + 'QUICKSTART.md'])
    const gone: Record<string, string> = { ...FILES }
    delete gone['canon/play-canon.md']
    setBackend(memoryBackend({ ...gone, 'ontology/revision.json': revisionOf(FILES) }).backend)
    expect((await ontologyProfile('game_design')).seal?.missing).toEqual(['canon/play-canon.md'])
  })

  it('is dark, not silent, when no revision was pushed; and a read says the seal is dark', async () => {
    setBackend(memoryBackend({ ...FILES }).backend)
    const p = await ontologyProfile('game_design', { path: GAME[0] })
    expect(p.seal?.state).toBe('dark')
    expect(p.seal?.reason).toContain('ontology/revision.json is not in the store')
    expect(p.revision).toBeNull()
    expect(sealOf(null, {}).state).toBe('dark')
  })

  it('refuses stored bytes that do not hash to the manifest sha', async () => {
    const { backend, objects } = memoryBackend(seedAll())
    setBackend(backend)
    const m = JSON.parse(new TextDecoder().decode(objects.get('manifest.json')!.bytes))
    const e = m.files[GAME[0]]
    objects.set('sha/' + e.sha, { bytes: new TextEncoder().encode('tampered'), type: 'text/markdown; charset=utf-8' })
    setBackend(backend)
    expect((await ontologyProfile('game_design', { path: GAME[0] })).error).toContain('hash to')
  })
})

describe('canon_lookup', () => {
  beforeEach(() => setBackend(memoryBackend(seedAll()).backend))

  it('resolves a play-canon rule once the file is stored, with its sha and commit', async () => {
    const { block } = await canonBlock('Hard magic')
    expect(block?.kind).toBe('rule')
    expect(block?.file_sha).toBe(sha(CANON))
    expect(block?.pushed_from).toBe('pushed from commit abc1234def56 (self-attested)')
  })

  it('answers one atlas entry by id, with its line, bounded to that entry', async () => {
    const { block, error } = await canonBlock('allocation-area-majority')
    expect(error).toBeNull()
    expect(block?.kind).toBe('atlas')
    expect(block?.rule).toBe('Control an area by having more presence')
    expect(block?.atlas?.fit).toBe('partial')
    expect(block?.source).toMatch(/^ontology\/v0\.1\/source\/atlas-mechanics\.yaml:\d+$/)
    expect(JSON.stringify(block).length).toBeLessThan(1200)
    expect((await canonBlock('atlas:allocation-follow-phase')).block?.atlas?.fit).toBe('gap')
  })

  it('names the missing file instead of saying no rule exists', async () => {
    const bare: Record<string, string> = { ...FILES }
    delete bare['canon/play-canon.md']; delete bare[P + 'source/atlas-mechanics.yaml']
    setBackend(memoryBackend(bare).backend)
    const { block, error } = await canonBlock('Hard magic')
    expect(block).toBeNull()
    expect(error).toContain('canon/play-canon.md is not in the store')
    expect(error).toContain('atlas-mechanics.yaml is not in the store')
  })
})

describe('the write guard and the two allow lists', () => {
  beforeEach(() => setBackend(memoryBackend({}).backend))

  it('put_content refuses law paths, and still takes a spec kit', async () => {
    const { results } = await putContent([
      { path: 'ontology/manifest.yaml', text: 'x: 1\n' },
      { path: P + 'source/design-ontology-v0.1.yaml', text: 'x: 1\n' },
      { path: 'canon/play-canon.md', text: '# x\n' },
      { path: 'canon/mechanics/lading-seal.yaml', text: 'x: 1\n' },
      { path: 'council/faces.yaml', text: 'x: 1\n' },
      { path: 'council/pipeline.yaml', text: 'x: 1\n' },
      { path: 'ontology/revision.json', text: '{}' },
      { path: '.specify/specs/demo/handoff.md', text: '# ok\n' },
    ], true)
    expect(results.filter(r => r.status === 'refused').map(r => r.path)).toEqual([
      'ontology/manifest.yaml', P + 'source/design-ontology-v0.1.yaml', 'canon/play-canon.md',
      'canon/mechanics/lading-seal.yaml', 'council/faces.yaml', 'council/pipeline.yaml', 'ontology/revision.json',
    ])
    expect(results.at(-1)?.status).toBe('written')
  })

  it('allows by name, with no wildcard under ontology/ or canon/', () => {
    for (const p of [...GAME, P + 'source/atlas-mechanics.yaml', P + 'source/design-ontology-six-face-council-brief.md', P + 'source/council-phase-a/sage-canon-reconciliation.md', 'canon/play-canon.md', 'ontology/revision.json'])
      expect(allowedPath(p), p).toBe(true)
    for (const p of [P + 'source/world-grammar.md', P + 'source/design-ontology-process-log.md', 'canon/other.md', 'ontology/other.json'])
      expect(allowedPath(p), p).toBe(false)
    expect(isLaw('ontology/v0.1/QUICKSTART.md')).toBe(true)
  })
})
