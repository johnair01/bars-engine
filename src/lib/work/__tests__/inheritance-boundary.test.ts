import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UNPACKING_QUESTIONS } from '@/lib/quest-grammar/unpacking-constants'

// One in-memory store behind every reader the boundary uses: records, live files, the asset registry and pictures.
const mem = vi.hoisted(() => ({
  records: {} as Record<string, string>,
  live: {} as Record<string, { sha: string; text: string }>,
  pictures: new Set<string>(),
  /** Revision 2 of Wendell's figure as served bytes: a binary glTF whose JSON names a talking clip. */
  gmGlb: (() => {
    let json = JSON.stringify({ asset: { version: '2.0' }, animations: ['run.001', 'bow.001', 'Idle_Talking_Loop', 'Idle_Loop'].map((name) => ({ name })) })
    while (json.length % 4) json += ' '
    const body = new TextEncoder().encode(json)
    const out = new Uint8Array(20 + body.length)
    const v = new DataView(out.buffer)
    v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true)
    v.setUint32(12, body.length, true); v.setUint32(16, 0x4e4f534a, true); out.set(body, 20)
    return out
  })(),
}))
const GM_SHA = '34c664e5865cc2dd0d98b9b67068a38c8026ebc6d4d66dfe66d5816b462b7152'
const { createHash } = await import('node:crypto')
const h = (t: string) => createHash('sha256').update(t).digest('hex')

vi.mock('@/lib/board/store', () => ({ latestDoc: async (_b: string, _c: string, id: string) => (id in mem.records ? { body: mem.records[id] } : null) }))
vi.mock('@/lib/board/picture-store', () => ({ readPictureBytes: async (s: string) => (mem.pictures.has(s) ? { bytes: new Uint8Array(1), type: 'image/png' } : null) }))
vi.mock('@/lib/live/asset-foundry', () => ({ readRegistry: async () => ({ registry: { assets: [
  { id: 'anim-ual', revisions: [{ sha: '1'.repeat(64), path: '/sect/cult/ual.glb' }] },
  { id: 'wendell-gm-character', revisions: [{ sha: '34c664e5865cc2dd0d98b9b67068a38c8026ebc6d4d66dfe66d5816b462b7152', path: '/live/wendell-gm-figure-001/wendell.glb' }] },
] }, sha: null }) }))
vi.mock('@/lib/live/store', () => ({
  liveManifest: async () => ({ files: Object.fromEntries(Object.entries(mem.live).map(([p, f]) => [p, { sha: f.sha }])) }),
  readLiveFile: async (p: string) => (mem.live[p] ? { body: new Response(mem.live[p].text).body, entry: { sha: mem.live[p].sha } } : null),
  readLiveRevision: async (p: string, sha: string) => (p === 'wendell-gm-figure-001/wendell.glb' && sha === '34c664e5865cc2dd0d98b9b67068a38c8026ebc6d4d66dfe66d5816b462b7152'
    ? { body: new Response(mem.gmGlb).body } : null),
}))

const B = await import('../inheritance-boundary')
const G = await import('../inheritance-gate')

const DIR = join(__dirname, 'fixtures', 'gm-specimen-001')
const SOURCES = ['unpacking-resolution-002-ontology-coverage-proof-plan', 'wendell-gm-encounter-001-author-ruling',
  'commons-wendell-gm-interview-specimen-001-author-failure', 'character-studio-006e-receipt',
  'calrunian-interaction-gallery-008-author-qualification', 'commons-hidden-archetype-interview-author-ruling-001']
const STUDIO_TEXT = '<!doctype html><title>Character Studio 006E</title>'
const PICS = ['b'.repeat(64), 'c'.repeat(64)]
const PAGE = { path: 'gm-encounter-002/index.html', text: `<script type="module">
const studio = '../character-studio-006e/index.html'; const gm = '../wendell-gm-figure-001/wendell.glb'
const questions = ${JSON.stringify(UNPACKING_QUESTIONS.map((q) => q.label))}
</script>` }

function put(path: string, text: string) { mem.live[path] = { sha: h(text), text } }

async function submission() {
  const c = await G.compileForGame('gm-encounter-002', B.serverReader())
  if (!c.ok || !c.pin) throw new Error('no pin')
  return { pin: c.pin, sub: {
    receiver: 'claude', manifestDigest: c.pin.manifestDigest,
    sources: c.pin.manifest.map((e) => ({ ref: e.ref, digest: h(mem.records[e.ref.slice(8)]) })),
    bindings: [{ requirement: 'character-3d', target: 'live/character-studio-006e/index.html', sha: h(STUDIO_TEXT) }, { requirement: 'gm-motion', target: `uaf:wendell-gm-character@${GM_SHA}` }],
    runtime: [{ requirement: 'character-3d', kind: 'browser-preflight' as const, pictures: [PICS[0]] }, { requirement: 'gm-motion', kind: 'motion-frames' as const, pictures: PICS },
      { requirement: 'browser-preflight', kind: 'browser-preflight' as const, pictures: [PICS[0]] }],
    artDirection: 'gm-encounter-002-art-direction', files: [PAGE.path],
  } }
}

beforeEach(() => {
  mem.records = Object.fromEntries(SOURCES.map((id) => [id, `body of ${id}`]))
  mem.records['gm-encounter-002-art-direction'] = 'Cites council/aesthetic-contract.md; precedent https://example.org/a'
  mem.live = {}
  put('character-studio-006e/index.html', STUDIO_TEXT)
  for (const f of ['index.html', 'interview.js', 'portrait.js']) put(`wendell-gm-encounter-001/${f}`, readFileSync(join(DIR, f), 'utf8'))
  mem.pictures = new Set(PICS)
})

describe('inheritance boundaries', () => {
  it('governs every new Commons exhibit submission and refuses invisible game logic', async () => {
    mem.records['commons-exhibit-development-recipe-001'] = 'Exhibit recipe'
    mem.records['weed-commons-hermes-exhibit-game-design-001'] = 'Player verdict REFINE'
    mem.records['global-user-ui-bible-v0-1'] = 'UI Bible'
    mem.records['global-user-ui-bible-sheet-003-author-harvest-001'] = 'Sheet 003'
    mem.records['global-user-ui-bible-living-grammar-010-mobile-author-refine-001'] = 'Living Grammar'
    const pin = await B.pinForTicket({ artifactType: 'exhibit' })
    expect(pin.ok && pin.inheritance?.pin.requirements).toContain('exhibit-game-design')
    expect(pin.ok && pin.inheritance?.pin.requirements).toContain('ui-bible')
    const candidate = await B.gatePublication([{ path: 'commons-shared-foundation-001/candidate/rough.html', text: '<button>Borrow</button>' }], undefined)
    expect(candidate.ok).toBe(true)
    const canonical = await B.gatePublication([{ path: 'commons-shared-foundation-001/exhibit.html', text: '<button>Borrow</button>' }], undefined)
    expect(canonical.ok).toBe(false)
    const compiled = await G.compileForGame('commons-shared-foundation-001', B.serverReader())
    if (!compiled.ok || !compiled.pin) throw new Error('no exhibit pin')
    const sub = { receiver: 'claude', manifestDigest: compiled.pin.manifestDigest,
      sources: compiled.pin.manifest.map((e) => ({ ref: e.ref, digest: e.digest })),
      artDirection: 'gm-encounter-002-art-direction', runtime: [{ requirement: 'exhibit-art-direction', kind: 'browser-preflight' as const, pictures: [PICS[0]] }] }
    const tested = await B.gatePublication([{ path: 'commons-shared-foundation-001/exhibit.html', text: '<button>Borrow</button>' }], sub)
    expect(!tested.ok && tested.error).toMatch(/exhibit-game-design: missing or invalid exhibit-game.json/)
    expect(!tested.ok && tested.error).toMatch(/ui-bible: .*controls without a UI Bible citation/)
    const spec = JSON.stringify({ stateEngine: 'hermesEngine', states: ['invited', 'inspecting', 'returned'],
      transitions: [{ from: 'invited', to: 'inspecting', action: 'Inspect axe', object: 'Joiner axe', visibleConsequence: 'Maker mark revealed' },
        { from: 'inspecting', to: 'returned', action: 'Return to cabinet', object: 'Hermes cabinet', visibleConsequence: 'Joiner repairs tool' }],
      invitation: 'Help the Joiner', joyHypothesis: 'Recognition', recovery: 'Retry at bench',
      persistence: 'Restore private satchel on return', completion: 'Fit the original',
      gameDesignerReview: 'record:game-design', artDirectionRevision: 'record:art', conceptPOV: 'picture:concept' })
    const accepted = await B.gatePublication([
      { path: 'commons-shared-foundation-001/exhibit-game.json', text: spec },
      { path: 'commons-shared-foundation-001/exhibit.html', text: '<!-- @ui-bible global-user-ui-bible-v0-1 --><button class="ub-button" onclick="hermesEngine()">Inspect</button>' },
    ], sub)
    expect(accepted.ok).toBe(true)
  })
  it('canonical publication of the failed specimen is refused; a candidate path is not', async () => {
    const files = ['index.html', 'interview.js', 'portrait.js'].map((f) => ({ path: `wendell-gm-encounter-001/${f}`, text: mem.live[`wendell-gm-encounter-001/${f}`].text }))
    const none = await B.gatePublication(files, undefined)
    expect(none.ok).toBe(false)
    expect(!none.ok && none.error).toMatch(/governed game .*candidate\//)
    const { sub } = await submission()
    const claimed = await B.gatePublication(files, { ...sub, bindings: [], runtime: [], artDirection: undefined })
    expect(!claimed.ok && claimed.error).toMatch(/inheritance-missing: \d+ prerequisite/)
    expect(!claimed.ok && claimed.error).toMatch(/\[binding\] unpacking-canonical: reinvented/)
    const candidate = await B.gatePublication(files.map((f) => ({ ...f, path: f.path.replace('001/', '001/candidate/') })), undefined)
    expect(candidate).toEqual({ ok: true, receipts: [] })
    expect(await B.gatePublication([{ path: 'lantern-walk/index.html', text: 'x' }], undefined)).toEqual({ ok: true, receipts: [] })
    expect((await B.gatePublication([{ path: 'gm-encounter-002/inheritance-receipt.json', text: '{"admissible":true}' }], undefined)).ok).toBe(false)
  })

  it('a receiver that binds the actual components publishes and gets an admissible receipt', async () => {
    const { sub } = await submission()
    const r = await B.gatePublication([PAGE], sub)
    expect(r.ok).toBe(true)
    expect(r.ok && r.receipts[0].receipt.tiers.qualification.status).toBe('admissible-awaiting-author')
  })

  it('an author look on a governed page needs a receipt that still matches the served bytes', async () => {
    const look = { kind: 'questions', q: 'Does it play?', still: 'https://bars-engine.vercel.app/live/wendell-gm-encounter-001/index.html' }
    expect(await B.lookRefusal(look)).toMatch(/no admissible inheritance receipt/)
    expect(await B.lookRefusal({ q: 'see /live/gm-encounter-002/candidate/index.html' })).toMatch(/candidate page is exploratory/)
    expect(await B.lookRefusal({ q: 'see /live/lantern-walk/index.html' })).toBeNull()
    const { sub } = await submission()
    const r = await B.gatePublication([PAGE], sub)
    if (!r.ok) throw new Error(r.error)
    put(PAGE.path, PAGE.text)
    put('gm-encounter-002/inheritance-receipt.json', JSON.stringify(r.receipts[0].receipt))
    expect(await B.lookRefusal({ q: 'play /live/gm-encounter-002/index.html' })).toBeNull()
    put(PAGE.path, PAGE.text + '<!-- edited after the gate -->')
    expect(await B.lookRefusal({ q: 'play /live/gm-encounter-002/index.html' })).toMatch(/changed after gm-encounter-002 passed the gate/)
  })

  it('a pinned ticket cannot be completed without the gate or closed around it', async () => {
    const pinned = await B.pinForTicket({ artifactType: 'gm-encounter', campaign: 'commons' })
    expect(pinned.ok && pinned.inheritance?.pin.requirements.length).toBe(6)
    const basis = { inheritance: pinned.ok ? pinned.inheritance : null }
    expect(B.closeRefusal(basis)).toMatch(/close_ticket cannot finish it around the gate/)
    expect((await B.gateCompletion(basis, undefined)).ok).toBe(false)
    const { sub } = await submission()
    put(PAGE.path, PAGE.text)
    const done = await B.gateCompletion(basis, sub)
    expect(done.ok).toBe(true)
    expect(B.closeRefusal({ inheritance: { ...basis.inheritance, receipt: done.ok ? done.receipt : null } })).toBeNull()
    expect(B.closeRefusal({})).toBeNull()
    expect(await B.pinForTicket({ title: 'infrastructure' })).toEqual({ ok: true })
  })

  it('inheritance_check names what the specimen lacks without writing', async () => {
    const r = await B.inheritanceCheck({ game: 'wendell-gm-encounter-001', submission: { files: ['wendell-gm-encounter-001/index.html', 'wendell-gm-encounter-001/interview.js', 'wendell-gm-encounter-001/portrait.js'] } }, null)
    expect('receipt' in r && r.receipt?.admissible).toBe(false)
    expect('refusal' in r && r.refusal).toMatch(/\[source\] pin: mismatched-manifest/)
  })
})

describe('player surfaces without an original ticket pin', () => {
  beforeEach(() => {
    for (const id of ['pydantic-design-contracts-wake-001', 'global-user-ui-bible-v0-1',
      'global-user-ui-bible-sheet-003-author-harvest-001', 'global-user-ui-bible-living-grammar-010-mobile-author-refine-001'])
      mem.records[id] = 'current contract: ' + id
  })
  const player = { path: 'new-name/bench.html', text: '<button>Keep</button><script src="game.js"></script>' }
  it('resolves the failed Commons amendment, source ticket and game by their own signals', async () => {
    for (const result of [
      await B.inheritanceCheck({ ticketId: 'cmy99rtac04kn2jy81z9g9y63' },
        { contract: { done: 'From inside the signed-in Commons, approach and use the approved models through the inherited UI.' } }),
      await B.inheritanceCheck({ ticketId: 'cmy99nivd04em2jy8nvfi2nsy' }, {}, undefined,
        'Source BAR example, play https://bars-engine.vercel.app/live/living-bibliography-001/tool-shed.html#0, shared trial'),
      await B.inheritanceCheck({ game: 'living-bibliography-001' }, null),
      await B.inheritanceCheck({ game: 'new-name', produced: [player] }, null),
    ]) {
      expect(result).toMatchObject({ governed: true, pin: { requirements: ['ui-surface-design-contract', 'ui-bible'] } })
    }
    expect(await B.pinForTicket({ brief: 'Verify inheritance_check artifactType ui-surface.' }))
      .toMatchObject({ ok: true, inheritance: { pin: { profiles: ['ui-surface-contract-v1'] } } })
  })
  it('detects renamed player HTML and reserves gate receipts', async () => {
    expect((await B.gatePublication([player], undefined)).ok).toBe(false)
    expect((await B.gatePublication([{ path: 'fresh/game.HTM', text: '<canvas></canvas>' }], undefined)).ok).toBe(false)
    expect((await B.gatePublication([{ path: 'new-name/inheritance-receipt.json', text: '{}' }], undefined)).ok).toBe(false)
    put(player.path, player.text)
    put('other-name/index.html', player.text)
    expect(await B.inheritanceCheck({game: 'other-name'}, null)).toMatchObject({governed: true})
    expect(await B.lookRefusal({ q: '/live/new-name/bench.html#0' })).toMatch(/no admissible/)
  })
  it('permits exploration while preventing candidate qualification', async () => {
    const path = 'new-name/candidate/bench.html'
    expect(await B.gatePublication([{ ...player, path }], undefined)).toEqual({ok:true, receipts:[]})
    expect(await B.lookRefusal({ q: '/live/' + path })).toMatch(/exploratory/)
    const check = await B.inheritanceCheck({produced:[{...player, path}]}, null)
    expect(check).toMatchObject({governed: true, receipt:{admissible:false}})
    expect('receipt' in check && check.receipt?.missing.some(m => m.reason === 'candidate page is exploratory')).toBe(true)
  })
  it('does not infer UI from status reports, docs, non-HTML files or existing infrastructure', async () => {
    const files = [{ path: 'docs/index.html', text: '<p>Controls</p><!-- <canvas> -->' },
      { path: 'raw/spec.json', text: '<canvas>' }, { path: 'misc/tool.js', text: 'document.createElement("button")' }]
    expect(await B.gatePublication(files, undefined)).toEqual({ok:true, receipts:[]})
    expect(await B.inheritanceCheck({ produced: files }, {}, undefined, 'Update worker health for the Commons')).toMatchObject({ governed:false })
  })
})
