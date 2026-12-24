import { readFileSync } from 'node:fs'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ bars: [] as Record<string, unknown>[], player: null as null | { id: string } }))
vi.mock('@/lib/db', () => ({
  db: {
    customBar: {
      findFirst: async ({ where }: { where: { creatorId: string; rootId: string } }) =>
        state.bars.find((b) => b.creatorId === where.creatorId && b.rootId === where.rootId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const bar = { id: `bar${state.bars.length + 1}`, ...data }
        state.bars.push(bar)
        return bar
      },
    },
  },
}))
vi.mock('@/lib/between/store', () => ({ currentPlayer: async () => state.player }))

import { POST } from '@/app/api/card-copy/route'
import { FACES } from '@/lib/self-allyship/oracle'
import deck from '../../../../public/allyship-deck/allyship-deck.json'

const ask = (body: unknown, type = 'application/json') =>
  POST(new Request('http://x/api/card-copy', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) }) as never)
const root = path.resolve(__dirname, '../../../..')

describe('card copy', () => {
  beforeEach(() => { state.bars = []; state.player = { id: 'p1' } })

  it('gives a signed-in player the card and keeps one private BAR per player and card', async () => {
    const first = await (await ask({ set: 'oracle', cardId: FACES[0].id })).json()
    const again = await (await ask({ set: 'oracle', cardId: FACES[0].id })).json()
    expect(first.card.invocation).toBe(FACES[0].invocation)
    expect(again.barId).toBe(first.barId)
    expect(state.bars).toHaveLength(1)
    expect(state.bars[0]).toMatchObject({ creatorId: 'p1', claimedById: 'p1', visibility: 'private', type: 'bar' })
    state.player = { id: 'p2' }
    await ask({ set: 'ucg', cardId: 'WAKE-GR-SHAMAN' })
    expect(state.bars).toHaveLength(2)
  })

  it('refuses a visitor, a form post and an unknown card, and saves nothing', async () => {
    expect((await ask({ set: 'oracle', cardId: 'nope' })).status).toBe(404)
    expect((await ask({ set: 'oracle', cardId: FACES[0].id }, 'text/plain')).status).toBe(400)
    state.player = null
    expect((await ask({ set: 'oracle', cardId: FACES[0].id })).status).toBe(401)
    expect(state.bars).toHaveLength(0)
  })

  it('publishes an oracle bundle that still loads and rolls', () => {
    const html = readFileSync(path.join(root, 'public/self-allyship-oracle-001/index.html'), 'utf8')
    const bundle = html.slice(html.indexOf('<script>') + 8, html.indexOf('</script>'))
    const sandbox: Record<string, unknown> = { structuredClone, TextEncoder }
    sandbox.globalThis = sandbox
    runInNewContext(bundle, sandbox)
    const SO = sandbox.SO as typeof import('@/lib/self-allyship/oracle')
    const rolled = SO.rollDirection(SO.startSession(SO.SYNTHETIC_PATREON_BAR, ['RAISE_AWARENESS']), () => 0)
    expect(rolled.rolls[0].faceId).toBe(FACES[0].id)
    expect(SO.deckCandidates(rolled)[0].cardIds.length).toBeGreaterThan(0)
  })

  it('publishes no card wording in either page or its data files', () => {
    const cards = (deck.cards as { kind: string; primaryQuestion?: string; campaignQuestion?: string }[]).filter((c) => c.kind === 'move')
    const wording = [...FACES.flatMap((f) => [f.invocation, f.done]), ...cards.flatMap((c) => [c.primaryQuestion!, c.campaignQuestion!])]
    for (const file of ['self-allyship-oracle-001/index.html', 'ucg-foundry-001/index.html', 'ucg-foundry-001/atlas.json', 'ucg-foundry-001/dialects.json', 'ucg-foundry-001/audit.json']) {
      const text = readFileSync(path.join(root, 'public', file), 'utf8')
      expect(wording.filter((w) => text.includes(w)), file).toEqual([])
    }
  })
})
