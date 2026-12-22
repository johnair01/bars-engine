import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UNPACKING_QUESTIONS } from '@/lib/quest-grammar/unpacking-constants'
import {
  checkInheritance, compileForGame, compileInheritance, glbAnimationNames, isCandidatePath, refusalText, sha256,
  type InheritanceReader, type Pin, type Submission,
} from '../inheritance-gate'

// The failed specimen, byte for byte as published 2026-12-15 (record commons-wendell-gm-interview-specimen-001 lists
// these three shas). The test refuses to run on anything else.
const DIR = join(__dirname, 'fixtures', 'gm-specimen-001')
const SPECIMEN = ['index.html', 'interview.js', 'portrait.js'].map((f) => ({ path: `wendell-gm-encounter-001/${f}`, text: readFileSync(join(DIR, f), 'utf8') }))
const SPECIMEN_SHAS = ['34fc2ffd2235b2cef9683414734567b809abf4c11dfc4de3187f13361c4225a2',
  'a40c3078dad6c874ef4320085f05f9a55d234ce9bbba695be719fd2cb17898d1', 'd0e93dbb97a3c24df50b8130abe4c3ff6cd02ef6f21dae79658e64f72d9a7593']

const STUDIO = 'live/character-studio-006e/index.html'
const STUDIO_SHA = 'a'.repeat(64)
const ANIM = `uaf:anim-ual@${'1'.repeat(64)}`
const PIC = ['b'.repeat(64), 'c'.repeat(64), 'd'.repeat(64)]
// Wendell's own figure: revision 1 (custody only, run and bow, no talking clip) and revision 2 (2026-12-20, talking idle).
const GM_REV1 = 'uaf:wendell-gm-character@8d0af2b36f15d4d906ffe33d6eb2696cbc8120a315e05bbb0796b8fea9e97774'
const GM = 'uaf:wendell-gm-character@34c664e5865cc2dd0d98b9b67068a38c8026ebc6d4d66dfe66d5816b462b7152'

/** A minimal binary glTF whose JSON chunk names these animations; the gate reads names from bytes like these. */
function glb(names: string[]): Uint8Array {
  let json = JSON.stringify({ asset: { version: '2.0' }, animations: names.map((name) => ({ name, channels: [], samplers: [] })) })
  while (json.length % 4) json += ' '
  const body = new TextEncoder().encode(json)
  const out = new Uint8Array(20 + body.length)
  const v = new DataView(out.buffer)
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true)
  v.setUint32(12, body.length, true); v.setUint32(16, 0x4e4f534a, true); out.set(body, 20)
  return out
}
const ASSETS: Record<string, { path: string; clips: string[] }> = {
  [ANIM]: { path: '/sect/cult/ual.glb', clips: ['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop'] },
  [GM_REV1]: { path: '/live/wendell-gm-encounter-001/wendell.glb', clips: ['run.001', 'bow.001'] },
  [GM]: { path: '/live/wendell-gm-figure-001/wendell.glb', clips: ['run.001', 'bow.001', 'Idle_Talking_Loop', 'Idle_Loop'] },
}

function store(over: Partial<Record<string, string | null>> = {}) {
  const ids = ['unpacking-resolution-002-ontology-coverage-proof-plan', 'wendell-gm-encounter-001-author-ruling',
    'commons-wendell-gm-interview-specimen-001-author-failure', 'character-studio-006e-receipt',
    'calrunian-interaction-gallery-008-author-qualification', 'commons-hidden-archetype-interview-author-ruling-001']
  const records: Record<string, string | null> = Object.fromEntries(ids.map((id) => [id, `body of ${id}`]))
  records['gm-encounter-002-art-direction'] = 'Art direction. Inherits council/aesthetic-contract.md. Precedent: https://example.org/precedent-still'
  Object.assign(records, over)
  const reader: InheritanceReader = {
    record: async (id) => (typeof records[id] === 'string' ? { body: records[id] as string } : null),
    liveSha: async (p) => (p === 'character-studio-006e/index.html' ? STUDIO_SHA : null),
    assetPath: async (ref) => ASSETS[ref]?.path ?? null,
    assetClips: async (ref) => (ASSETS[ref] ? glbAnimationNames(glb(ASSETS[ref].clips)) : null),
    picture: async (s) => PIC.includes(s),
  }
  return { reader, records }
}

async function pinFor(reader: InheritanceReader, artifactType = 'gm-encounter'): Promise<Pin> {
  const c = await compileInheritance({ artifactType }, reader)
  if (!c.ok || !c.pin) throw new Error('no pin')
  return c.pin
}

/** What an honest receiver sends after reading every pinned source. */
function retrieved(pin: Pin, receiver = 'claude'): Submission {
  return { receiver, manifestDigest: pin.manifestDigest, sources: pin.manifest.map((e) => ({ ref: e.ref, digest: e.digest })) }
}

// The positive receiver's artifact: it carries the canonical questions and loads the studio and the animation.
const POSITIVE = [{ path: 'gm-encounter-002/index.html', text: `<script type="module">
import { questions } from './unpack.js'
const studio = new URL('../character-studio-006e/index.html', location.href)
const gm = '../wendell-gm-figure-001/wendell.glb'
</script>` }, { path: 'gm-encounter-002/unpack.js', text: `export const questions = ${JSON.stringify(UNPACKING_QUESTIONS.map((q) => q.label))}` }]

function full(pin: Pin): Submission {
  return { ...retrieved(pin), artDirection: 'gm-encounter-002-art-direction',
    bindings: [{ requirement: 'character-3d', target: STUDIO, sha: STUDIO_SHA }, { requirement: 'gm-motion', target: GM }],
    runtime: [{ requirement: 'character-3d', kind: 'browser-preflight', pictures: [PIC[0]] },
      { requirement: 'gm-motion', kind: 'motion-frames', pictures: [PIC[1], PIC[2]] },
      { requirement: 'browser-preflight', kind: 'browser-preflight', pictures: [PIC[0]] }] }
}

describe('inheritance gate', () => {
  it('fixture is the real failed specimen', () => {
    expect(SPECIMEN.map((f) => sha256(f.text))).toEqual(SPECIMEN_SHAS)
  })

  it('compiles the orientation profile from the artifact type, pinning every source', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    expect(pin.requirements).toEqual(['unpacking-canonical', 'character-3d', 'gm-motion', 'hidden-archetype', 'immersive-ui-art-direction', 'browser-preflight'])
    expect(pin.manifest.every((e) => e.required && e.profile === 'body-utf8-v1')).toBe(true)
    const c = await compileInheritance({ artifactType: 'gm-encounter', campaign: 'commons', goal: 'cmwnw8q9c00kgubo57rwqcvs3', quest: 'q', move: 'wake_up' }, reader)
    expect(c.ok && c.pin?.manifestDigest).toBe(pin.manifestDigest)
    expect(c.ok && c.pin?.selectors.campaign).toBe('commons')
    // A goal or campaign alone does not pin: infrastructure tickets serve the same goal.
    expect(await compileInheritance({ campaign: 'commons', goal: 'cmwnw8q9c00kgubo57rwqcvs3' }, reader)).toEqual({ ok: true, pin: null })
    expect((await compileInheritance({ artifactType: 'still' }, reader))).toEqual({ ok: true, pin: null })
    const g = await compileForGame('wendell-gm-encounter-001', reader)
    expect(g.ok && g.pin?.manifestDigest).toBe(pin.manifestDigest)
  })

  it('refuses to pin a source the store does not hold', async () => {
    const { reader } = store({ 'character-studio-006e-receipt': null })
    expect(await compileInheritance({ artifactType: 'player-encounter' }, reader)).toMatchObject({ ok: false })
  })

  it('NEGATIVE: the failed orientation specimen is refused with every missing prerequisite named', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    // Even granting it full source retrieval and its one real binding (wendell.glb is not an animation), it fails.
    const r = await checkInheritance(pin, { ...retrieved(pin, 'chatgpt'), bindings: [{ requirement: 'gm-motion', target: `uaf:wendell-gm-character@${'8'.repeat(64)}` }] }, SPECIMEN, reader)
    expect(r.ok).toBe(false)
    expect(r.tiers.qualification.status).toBe('not-admissible')
    const by = (id: string) => r.missing.filter((m) => m.requirement === id).map((m) => m.reason)
    expect(by('unpacking-canonical')[0]).toMatch(/^reinvented: \d of 6/)                    // failure 1
    expect(by('character-3d')).toContain('unbound')                                         // failure 2
    expect(by('gm-motion')).toContain(`missing: uaf:wendell-gm-character@${'8'.repeat(64)}`) // failure 3: no such revision
    expect(by('gm-motion')).toContain('motion-frames absent')
    expect(by('immersive-ui-art-direction')).toContain('art-direction absent')               // failures 5, 6
    expect(by('browser-preflight')).toContain('browser-preflight absent')                    // failure 7
    expect(r.tiers.qualification.authorJudges.map((j) => j.requirement)).toEqual(['hidden-archetype', 'immersive-ui-art-direction']) // 4, 5
    const text = refusalText(r)
    expect(text).toMatch(/Do: Carry the six canonical unpacking questions/)
    expect(text.split('\n').length).toBe(r.missing.length + 1)
  })

  it('POSITIVE: a receiver that binds the actual components passes and is only admissible, not qualified', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    const r = await checkInheritance(pin, full(pin), POSITIVE, reader)
    expect(r.missing).toEqual([])
    expect(r.ok).toBe(true)
    expect(r.tiers.qualification.status).toBe('admissible-awaiting-author')
    expect(r.tiers.binding.map((b) => b.status)).toEqual(['bound', 'bound', 'bound'])
    expect(r.tiers.runtime.every((x) => x.status === 'observed')).toBe(true)
    expect(r.produced.map((p) => p.sha)).toEqual(POSITIVE.map((f) => sha256(f.text)))
  })

  it('NEGATIVE: the UAL mannequin talking in his place is refused, though it is a registered, animated figure', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    const page = [{ path: POSITIVE[0].path, text: POSITIVE[0].text + "\nconst clip = '../sect/cult/ual.glb'" }, POSITIVE[1]]
    const sub = { ...full(pin), bindings: [full(pin).bindings![0], { requirement: 'gm-motion', target: ANIM }] }
    const r = await checkInheritance(pin, sub, page, reader)
    expect(r.ok).toBe(false)
    expect(r.missing).toEqual([expect.objectContaining({ requirement: 'gm-motion', tier: 'binding', reason: `unauthorized-target: ${ANIM}` })])
    expect(refusalText(r)).toMatch(/Bind uaf:wendell-gm-character at a revision that carries a talking clip/)
  })

  it('NEGATIVE: his figure at a revision with no talking clip is refused, and so is a clip the gate cannot read', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    const page = [{ path: POSITIVE[0].path, text: POSITIVE[0].text + "\nconst old = '../wendell-gm-encounter-001/wendell.glb'" }, POSITIVE[1]]
    const sub = { ...full(pin), bindings: [full(pin).bindings![0], { requirement: 'gm-motion', target: GM_REV1 }] }
    let r = await checkInheritance(pin, sub, page, reader)
    expect(r.missing.map((m) => m.reason)).toEqual([`no-talk-clip: ${GM_REV1}`])
    r = await checkInheritance(pin, full(pin), POSITIVE, { ...reader, assetClips: undefined })
    expect(r.missing.map((m) => m.reason)).toEqual([`clip-unread: ${GM}`])
  })

  it('POSITIVE: his own revision with a talking clip is admitted for gm-motion', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    const r = await checkInheritance(pin, full(pin), POSITIVE, reader)
    expect(r.tiers.binding.find((b) => b.requirement === 'gm-motion')).toEqual({ requirement: 'gm-motion', target: GM, status: 'bound' })
    expect(r.admissible).toBe(true)
  })

  it('a player-encounter pin (the Chapter 1 stranger run) keeps the old motion rule: his figure is not required there', async () => {
    const { reader } = store()
    const pin = await pinFor(reader, 'player-encounter')
    expect(pin.profiles).toEqual(['player-encounter-v1'])
    const page = [{ path: POSITIVE[0].path, text: POSITIVE[0].text + "\nconst clip = '../sect/cult/ual.glb'" }, POSITIVE[1]]
    const sub = { ...full(pin), bindings: [full(pin).bindings![0], { requirement: 'gm-motion', target: ANIM }] }
    const r = await checkInheritance(pin, sub, page, reader)
    expect(r.missing).toEqual([])
    expect((await pinFor(reader)).profiles).toEqual(['gm-encounter-v1'])
  })

  it('reads animation names from GLB bytes and refuses anything else', () => {
    expect(glbAnimationNames(glb(['Idle_Talking_Loop', 'bow.001']))).toEqual(['Idle_Talking_Loop', 'bow.001'])
    expect(glbAnimationNames(new TextEncoder().encode('not a glb at all, twenty bytes'))).toBeNull()
  })

  it('citing a component is not binding it', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    const cites = [{ path: 'gm-encounter-002/index.html', text: POSITIVE[1].text + '\n// inherits Character Studio 006E and uaf:anim-ual' }]
    const r = await checkInheritance(pin, full(pin), cites, reader)
    expect(r.missing.filter((m) => m.tier === 'binding').map((m) => m.reason)).toEqual([`cited-not-bound: ${STUDIO}`, `cited-not-bound: ${GM}`])
  })

  it('refuses stale, missing, mismatched and unauthorized dependencies', async () => {
    const s = store()
    const pin = await pinFor(s.reader)
    // stale: the record changed after the pin
    s.records['character-studio-006e-receipt'] = 'edited after the pin'
    let r = await checkInheritance(pin, full(pin), POSITIVE, s.reader)
    expect(r.missing.map((m) => m.reason)).toContain('stale: records/character-studio-006e-receipt')
    // missing: the record is gone
    s.records['character-studio-006e-receipt'] = null
    r = await checkInheritance(pin, full(pin), POSITIVE, s.reader)
    expect(r.missing.map((m) => m.reason)).toContain('missing: records/character-studio-006e-receipt')

    const t = store()
    // mismatched: the receiver read different bytes, or inherited a different manifest
    const bad = full(pin)
    bad.sources = bad.sources!.map((x, i) => (i === 0 ? { ...x, digest: '0'.repeat(64) } : x))
    r = await checkInheritance(pin, bad, POSITIVE, t.reader)
    expect(r.missing.map((m) => m.reason)).toContain(`mismatched: ${pin.manifest[0].ref}`)
    r = await checkInheritance(pin, { ...full(pin), manifestDigest: 'f'.repeat(64) }, POSITIVE, t.reader)
    expect(r.missing[0].reason).toMatch(/^mismatched-manifest/)
    // not retrieved at all: claiming inheritance without reading
    r = await checkInheritance(pin, { ...full(pin), sources: [] }, POSITIVE, t.reader)
    expect(r.missing.filter((m) => m.reason.startsWith('not-retrieved')).length).toBe(pin.manifest.length)
    // unauthorized receiver, and a component outside the allowed set
    r = await checkInheritance(pin, { ...full(pin), receiver: 'stranger' }, POSITIVE, t.reader)
    expect(r.missing.filter((m) => m.reason.startsWith('unauthorized')).length).toBe(pin.manifest.length)
    const off = full(pin)
    off.bindings = [{ requirement: 'character-3d', target: 'live/some-other-game/body.js', sha: STUDIO_SHA }, off.bindings![1]]
    r = await checkInheritance(pin, off, POSITIVE, t.reader)
    expect(r.missing.map((m) => m.reason)).toContain('unauthorized-target: live/some-other-game/body.js')
    // stale binding: the component moved on since the receiver loaded it
    const moved = full(pin)
    moved.bindings = [{ requirement: 'character-3d', target: STUDIO, sha: 'e'.repeat(64) }, moved.bindings![1]]
    r = await checkInheritance(pin, moved, POSITIVE, t.reader)
    expect(r.missing.map((m) => m.reason)).toContain(`stale: ${STUDIO}`)
    // a tampered pin
    r = await checkInheritance({ ...pin, manifest: pin.manifest.slice(1) }, full(pin), POSITIVE, t.reader)
    expect(r.missing[0].reason).toMatch(/^pin-tampered/)
  })

  it('a static figure is not motion, and a picture the store lacks is not evidence', async () => {
    const { reader } = store()
    const pin = await pinFor(reader)
    const same = full(pin)
    same.runtime = same.runtime!.map((x) => (x.kind === 'motion-frames' ? { ...x, pictures: [PIC[1], PIC[1]] } : x))
    let r = await checkInheritance(pin, same, POSITIVE, reader)
    expect(r.missing.map((m) => m.reason)).toContain('motion-frames static')
    const ghost = full(pin)
    ghost.runtime = ghost.runtime!.map((x) => (x.requirement === 'browser-preflight' ? { ...x, pictures: ['9'.repeat(64)] } : x))
    r = await checkInheritance(pin, ghost, POSITIVE, reader)
    expect(r.missing.map((m) => m.reason)).toContain('browser-preflight picture-missing')
  })

  it('an art direction record must cite the aesthetic contract and a precedent', async () => {
    const { reader } = store({ 'thin-brief': 'Make it nice.' })
    const pin = await pinFor(reader)
    const r = await checkInheritance(pin, { ...full(pin), artDirection: 'thin-brief' }, POSITIVE, reader)
    expect(r.missing.map((m) => m.reason)).toContain('art-direction no-aesthetic-contract: thin-brief')
  })

  it('candidate paths are exploratory', () => {
    expect(isCandidatePath('gm-encounter-002/candidate/index.html')).toBe(true)
    expect(isCandidatePath('gm-encounter-002/index.html')).toBe(false)
  })
})
