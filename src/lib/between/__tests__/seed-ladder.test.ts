import { describe, it, expect } from 'vitest'
import { FULL_SATCHEL, MAX_SEEDS, placeOpenUpSeed, stowSeed, type Seed, type SeedLadder } from '../farm-world'

const t0 = '2027-01-02T03:40:00.000Z'
const seedOf = (captureId: string): Seed => ({ id: `seed-${captureId}`, parcelId: null, captureId, label: captureId, at: t0 })

/** Satchels in memory, the real stowSeed rule deciding; a library that keeps what rests in it. */
function ladder(satchels: Record<string, Seed[]>, campaignOf: Record<string, string> = {}) {
  const library: { bar: string; campaign: string | null; owner: string; kin: string[] }[] = []
  const l: SeedLadder = {
    stow: async owner => {
      const r = stowSeed(satchels[owner] ?? [], { captureId: 'new-bar', label: 'A seed' }, t0)
      if (!r.ok) return { ok: false, why: r.why ?? 'refused' }
      satchels[owner] = r.seeds
      return { ok: true, changed: r.changed, where: 'satchel', seed: r.seed ?? null }
    },
    held: async owner => satchels[owner] ?? [],
    kinOf: async (ids, campaign) => ids.filter(id => campaignOf[id] === campaign),
    rest: async entry => { library.push(entry); return `seed-library-${entry.bar}` },
  }
  return { l, library }
}
const full = (prefix: string) => Array.from({ length: MAX_SEEDS }, (_, i) => seedOf(`${prefix}${i}`))
const input = { worker: 'tiller', owner: 'test-admin', bar: 'new-bar', label: 'A seed', campaign: 'goal:g1', ticket: 't1' }

describe('the Open Up seed ladder', () => {
  it('puts the seed in the signing worker\'s satchel, not the shared account\'s', async () => {
    const satchels: Record<string, Seed[]> = { 'test-admin': full('a'), tiller: [] }
    const { l, library } = ladder(satchels)
    const p = await placeOpenUpSeed(l, input)
    expect(p).toMatchObject({ where: 'satchel', owner: 'tiller', added: true, seedId: 'seed-new-bar' })
    expect(satchels.tiller.map(s => s.id)).toEqual(['seed-new-bar'])
    expect(satchels['test-admin']).toHaveLength(MAX_SEEDS)
    expect(library).toEqual([])
  })

  it('falls back to the BAR owner when no worker signed the move', async () => {
    const { l } = ladder({ 'test-admin': [] })
    expect(await placeOpenUpSeed(l, { ...input, worker: null })).toMatchObject({ where: 'satchel', owner: 'test-admin' })
  })

  it('rests the seed in the campaign library when the satchel is full and names no kin', async () => {
    const { l, library } = ladder({ tiller: full('b') })
    const p = await placeOpenUpSeed(l, input)
    expect(p).toMatchObject({ where: 'library', owner: 'tiller', record: 'seed-library-new-bar', kin: [] })
    expect(library).toEqual([{ bar: 'new-bar', label: 'A seed', campaign: 'goal:g1', ticket: 't1', owner: 'tiller', kin: [] }])
    if (p.where === 'library') expect(p.next).toContain('farm_world_change kind seed, captureId new-bar')
  })

  it('asks for an integration with a seed of the same campaign, and the seed still rests in the library', async () => {
    const { l, library } = ladder({ tiller: full('c') }, { c3: 'goal:g1', c7: 'goal:other' })
    const p = await placeOpenUpSeed(l, input)
    expect(p).toMatchObject({ where: 'library', kin: ['c3'] })
    if (p.where === 'library') expect(p.next).toContain('Integrate: braid seed-new-bar with seed-c3')
    expect(library[0].kin).toEqual(['c3'])
  })

  it('throws on a refusal other than a full satchel, so the move is not written with its seed nowhere', async () => {
    const { l } = ladder({})
    l.stow = async () => ({ ok: false, why: 'no homeroom for player tiller' })
    await expect(placeOpenUpSeed(l, input)).rejects.toThrow('no homeroom')
  })

  it('keeps the full-satchel words the ladder reads', () => {
    expect(stowSeed(full('d'), { captureId: 'x', label: 'x' }, t0).why).toBe(FULL_SATCHEL)
  })
})
