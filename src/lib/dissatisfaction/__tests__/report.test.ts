import { describe, expect, it } from 'vitest'
import { mintsVibeulon, isBar } from '@/lib/board/charge'
import { buildProvenance, cleanDissatisfaction, projectEntry, reportKey, BAR_TYPE } from '../report'
import { dissatisfactionGrid, fileDissatisfactionBar } from '../persist'

const good = { wording: 'The page felt horrible to use.', channel: 'anger', object: 'the custody page', desired: 'one clear next step', intensity: 3 }

function fakeDb() {
  const rows: any[] = []
  return {
    rows,
    customBar: {
      findUnique: async ({ where }: any) => rows.find(r => r.id === where.id) ?? null,
      create: async ({ data }: any) => { rows.push({ createdAt: new Date(), ...data }); return data },
      findMany: async ({ where }: any) => rows.filter(r => r.type === where.type && where.OR.some((o: any) => (o.visibility ? r.visibility === o.visibility : r.creatorId === o.creatorId))),
    },
  } as any
}

describe('dissatisfaction report', () => {
  it('requires wording, a channel and an object, and keeps wording exact', () => {
    expect(cleanDissatisfaction({ ...good, wording: '' }).ok).toBe(false)
    expect(cleanDissatisfaction({ ...good, channel: 'bliss' }).ok).toBe(false)
    expect(cleanDissatisfaction({ ...good, object: ' ' }).ok).toBe(false)
    expect(cleanDissatisfaction({ ...good, intensity: 9 }).ok).toBe(false)
    const c = cleanDissatisfaction({ ...good, wording: '  Ugh,   spacing kept.  ' })
    expect(c.ok && c.report.wording).toBe('Ugh,   spacing kept.')
  })
  it('unknown intensity stays null, not zero', () => {
    const c = cleanDissatisfaction({ ...good, intensity: undefined })
    expect(c.ok && c.report.intensity).toBeNull()
  })
  it('holds a valid charge, is a BAR, and never mints', () => {
    const c = cleanDissatisfaction(good); if (!c.ok) throw new Error()
    const p = buildProvenance('p1', 'dsr_x', c.report, '2026-12-14T10:00:00.000Z')
    expect(isBar({ provenance: p })).toBe(true)
    expect(mintsVibeulon(p.charge)).toBe(false)
    expect(p.consent).toBe(false)
  })
  it('key is stable per actor and differs between actors', () => {
    const c = cleanDissatisfaction(good); if (!c.ok) throw new Error()
    expect(reportKey('a', c.report)).toBe(reportKey('a', c.report))
    expect(reportKey('a', c.report)).not.toBe(reportKey('b', c.report))
  })
  it('is idempotent: a resubmit makes no second BAR', async () => {
    const db = fakeDb()
    const a = await fileDissatisfactionBar(db, 'p1', good)
    const b = await fileDissatisfactionBar(db, 'p1', good)
    expect(a.ok && a.created).toBe(true)
    expect(b.ok && b.created).toBe(false)
    expect(db.rows).toHaveLength(1)
    expect(db.rows[0].type).toBe(BAR_TYPE)
    expect(db.rows[0].reward).toBe(0)
    expect(db.rows[0].visibility).toBe('private')
  })
  it('refuses when not signed in', async () => {
    expect((await fileDissatisfactionBar(fakeDb(), '', good)).ok).toBe(false)
  })
  it('private by default: other viewers never see it; declined consent never leaks', async () => {
    const db = fakeDb()
    await fileDissatisfactionBar(db, 'p1', good)
    expect(await dissatisfactionGrid(db, 'p2')).toHaveLength(0)
    expect(await dissatisfactionGrid(db, null)).toHaveLength(0)
    const own = await dissatisfactionGrid(db, 'p1')
    expect(own).toHaveLength(1)
    expect(own[0]).toMatchObject({ state: 'open', cred: null, minted: false })
    expect(JSON.stringify(own[0])).not.toContain('horrible')
  })
  it('consented report shows to others, without the wording', async () => {
    const db = fakeDb()
    await fileDissatisfactionBar(db, 'p1', { ...good, consent: true })
    const seen = await dissatisfactionGrid(db, 'p2')
    expect(seen).toHaveLength(1)
    expect(seen[0].id).toBe(db.rows[0].id)
    expect(seen[0].charge.vector).toBe('anger:dissatisfied->anger:dissatisfied')
    expect(JSON.stringify(seen[0])).not.toContain('horrible')
  })
  it('a consent flag in provenance alone does not share a private BAR', () => {
    const c = cleanDissatisfaction({ ...good, consent: true }); if (!c.ok) throw new Error()
    const prov = buildProvenance('p1', 'dsr_x', c.report, '2026-12-14T10:00:00.000Z')
    const bar = { id: 'dsr_x', type: BAR_TYPE, visibility: 'private', creatorId: 'p1', strandMetadata: JSON.stringify(prov) }
    expect(projectEntry(bar, 'p2')).toBeNull()
    expect(projectEntry(bar, 'p1')).not.toBeNull()
  })
  it('a later confirmed shift reads as resolved while the vector stays', () => {
    const c = cleanDissatisfaction(good); if (!c.ok) throw new Error()
    const prov: any = buildProvenance('p1', 'dsr_x', c.report, '2026-12-14T10:00:00.000Z')
    prov.charge.shift = { dissatisfaction: [4, 1] }
    const e = projectEntry({ id: 'x', type: BAR_TYPE, visibility: 'private', creatorId: 'p1', strandMetadata: JSON.stringify(prov) }, 'p1')
    expect(e?.state).toBe('resolved')
    expect(e?.charge.vector).toBe('anger:dissatisfied->anger:dissatisfied')
  })
})
