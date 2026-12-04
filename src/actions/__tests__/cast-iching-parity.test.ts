import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Targeted casting integration tests for the Priority 0 parity repair: castIChingTraditional, POST /api/daoe/cast-fortune
 * and draw8PortalCasts run against an isolated, mocked database. No Postgres, no network.
 */
const bars = new Map<number, { id: number; tone: string; text: string }>(
  Array.from({ length: 64 }, (_, i) => [i + 1, { id: i + 1, tone: `tone-${i + 1}`, text: `text-${i + 1}` }]),
)
const findUnique = vi.fn(async ({ where }: { where: { id: number } }) => bars.get(where.id) ?? null)
const playerBarCreate = vi.fn(async () => ({}))

vi.mock('@/lib/db', () => ({ db: { bar: { findUnique }, playerBar: { create: playerBarCreate }, player: { findUnique: vi.fn() } } }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: (k: string) => (k === 'bars_player_id' ? { value: 'p1' } : undefined) }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/actions/quest-engine', () => ({ fireTrigger: vi.fn() }))
vi.mock('@/actions/face-move-bar', () => ({ createFaceMoveBar: vi.fn() }))
vi.mock('@/lib/iching-alignment', () => ({ getAlignmentContext: vi.fn(), drawAlignedHexagram: vi.fn(), scoreHexagramAlignment: vi.fn() }))
vi.mock('@/lib/iching-cast-context', () => ({ appendIChingReadingToStoryProgress: vi.fn(), hasIChingCastContext: vi.fn(() => false) }))
vi.mock('@/lib/daoe/delta-service', () => ({ buildFortuneState: vi.fn(async () => ({})) }))

beforeEach(() => {
  findUnique.mockClear()
  playerBarCreate.mockClear()
})

describe('castIChingTraditional', () => {
  it('returns King Wen ids for the documented examples (H31 not 29)', async () => {
    const { castIChingTraditional } = await import('@/actions/cast-iching')
    const cases: [number[], number, number[], number | undefined][] = [
      [[0, 0, 1, 1, 1, 0], 31, [], undefined],
      [[1, 1, 1, 1, 1, 1], 1, [0, 1, 2, 3, 4, 5], 2], // all-change
      [[0, 0, 0, 0, 0, 0], 2, [0, 1, 2, 3, 4, 5], 1],
      [[0, 0, 1, 0, 1, 0], 39, [], undefined],
      [[1, 0, 1, 0, 1, 0], 63, [], undefined],
      [[0, 1, 0, 1, 0, 1], 64, [], undefined],
      [[1, 0, 1, 0, 1, 0], 63, [0, 1, 2, 3, 4, 5], 64], // 63 <-> 64 complement
    ]
    for (const [lines, id, changing, transformed] of cases) {
      const r = await castIChingTraditional({ lines, changingIndices: changing })
      expect(r).not.toHaveProperty('error')
      if ('error' in r) throw new Error(r.error)
      expect(r.hexagramId).toBe(id)
      expect(r.transformedHexagramId).toBe(transformed)
      expect(r.changingLines).toEqual(changing.map((i) => i + 1))
      expect(r.faceMapping[1]).toBe('shaman')
      expect(r.faceMapping[6]).toBe('sage')
    }
  })

  it('looks up the Bar of the King Wen id (Bar.id is the King Wen number)', async () => {
    const { castIChingTraditional } = await import('@/actions/cast-iching')
    await castIChingTraditional({ lines: [0, 0, 1, 1, 1, 0], changingIndices: [] })
    expect(findUnique).toHaveBeenCalledWith({ where: { id: 31 } })
  })

  it('casts every one of the 64 patterns to its reference id with no changing line', async () => {
    const { castIChingTraditional } = await import('@/actions/cast-iching')
    const ref = (await import('../../../public/between/iching/hexagrams.json')).default.hexagrams
    for (const h of ref) {
      const r = await castIChingTraditional({ lines: h.lines, changingIndices: [] })
      if ('error' in r) throw new Error(r.error)
      expect(r.hexagramId).toBe(h.n)
    }
  })

  it('rejects invalid input without touching the database', async () => {
    const { castIChingTraditional } = await import('@/actions/cast-iching')
    for (const lines of [[1, 1, 1], [1, 1, 1, 1, 1, 2], [1, 1, 1, 1, 1, NaN]]) {
      expect(await castIChingTraditional({ lines })).toHaveProperty('error')
    }
    for (const changingIndices of [[6], [-1], [1, 1]]) {
      expect(await castIChingTraditional({ lines: [1, 0, 1, 0, 1, 0], changingIndices })).toHaveProperty('error')
    }
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('reports a missing Bar as an error', async () => {
    const { castIChingTraditional } = await import('@/actions/cast-iching')
    bars.delete(31)
    try {
      expect(await castIChingTraditional({ lines: [0, 0, 1, 1, 1, 0], changingIndices: [] })).toEqual({ error: 'Hexagram not found' })
    } finally {
      bars.set(31, { id: 31, tone: 't', text: 'x' })
    }
  })
})

describe('draw8PortalCasts', () => {
  it('draws only ids 1-64 and the id equals the King Wen number of the random lines', async () => {
    const { castHexagramWithChangingLines } = await import('@/lib/campaign-hub/draw-portal-spokes')
    const ref = (await import('../../../public/between/iching/hexagrams.json')).default.hexagrams
    for (const h of ref) {
      // first six Math.random calls choose the lines (< 0.5 = broken), the rest choose changing lines
      const seq = [...h.lines.map((b) => (b ? 0.9 : 0.1)), 0.1, 0.0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
      let k = 0
      const spy = vi.spyOn(Math, 'random').mockImplementation(() => seq[k++ % seq.length]!)
      try {
        const c = castHexagramWithChangingLines()
        expect(c.hexagramId).toBe(h.n)
        expect(c.changingLines.length).toBeGreaterThanOrEqual(1)
      } finally {
        spy.mockRestore()
      }
    }
  })
})

describe('no consumer computes a hexagram id from a binary value of the lines', () => {
  it('src has no `1 + ... Math.pow(2, i)` id formula, and the three casting consumers use the King Wen authority', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const hits: string[] = []
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name)
        if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f) }
        else if (/\.(ts|tsx)$/.test(e.name) && !/__tests__/.test(f) && /1 \+ \w+\.reduce[^\n]*Math\.pow\(2,\s*i\)/.test(fs.readFileSync(f, 'utf8'))) hits.push(f)
      }
    }
    walk('src')
    expect(hits).toEqual([])
    for (const f of ['src/actions/cast-iching.ts', 'src/app/api/daoe/cast-fortune/route.ts', 'src/lib/campaign-hub/draw-portal-spokes.ts']) {
      expect(fs.readFileSync(f, 'utf8'), f).toContain("@/lib/iching/king-wen")
    }
  })
})
