/**
 * The Commons computer opens to qualified characters (Wendell, 2027-01-02: "Open the computer to all qualified
 * characters and have a quest/campaign that qualifies characters to use it"). Orientation is the qualifying quest.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))

import { callComputerStatus, callMarkWeed, qualificationOf, slugOf, weedRecord, type WeedDoc } from '../commons-computer'
import { orientationStatus, type OrientationBar } from '@/lib/orientation/checks'
import { ORIENTATION_STEPS } from '@/lib/orientation/steps'
import { COMPUTER_TOOLS, NEWCOMER_TOOLS, SCOPE_NEWCOMER } from '@/lib/mcp-oauth'
import { toolAllowedForWho, type Principal } from '@/lib/mcp/council-route-core-a'

const MOVES = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] as const
const bar = (id: string, extra: Partial<OrientationBar> = {}): OrientationBar =>
  ({ id, type: 'vibe', moveType: null, campaignRef: null, strandMetadata: null, ...extra })

/** Every step but the walk, which needs a real quest link. */
const almostDone = (): OrientationBar[] => [
  ...MOVES.map((m) => bar(`m-${m}`, { moveType: m })),
  bar('q', { type: 'quest' }),
  bar('c', { campaignRef: 'q' }),
]

const newcomer = (computerQualified?: boolean): Principal => ({
  via: 'oauth', playerId: 'p1', clientId: 'c', scope: SCOPE_NEWCOMER, access: 'newcomer',
  ...(computerQualified ? { computerQualified } : {}),
})
const reader = (bars: OrientationBar[]) => ({ customBar: { findMany: async () => bars } })
const answer = (r: { content: { type: string; text?: string }[] }) => JSON.parse(r.content[0].text as string)

describe('qualification', () => {
  it('is orientation finished, and names the steps still open', () => {
    const q = qualificationOf(orientationStatus(almostDone()))
    expect(q.qualified).toBe(false)
    expect(q.of).toBe(ORIENTATION_STEPS.length)
    expect(q.stepsLeft).toEqual(['Walk the game'])
  })
})

describe('the tool gate', () => {
  it('keeps mark_weed from an unqualified newcomer and opens it to a qualified one', () => {
    expect(toolAllowedForWho(newcomer(), 'mark_weed')).toBe(false)
    expect(toolAllowedForWho(newcomer(true), 'mark_weed')).toBe(true)
  })
  it('lets every newcomer ask computer_status, and opens nothing past the computer', () => {
    expect(NEWCOMER_TOOLS).toContain('computer_status')
    expect(toolAllowedForWho(newcomer(), 'computer_status')).toBe(true)
    for (const t of ['list_tickets', 'log_move', 'post_board_docs', 'play_read']) expect(toolAllowedForWho(newcomer(true), t)).toBe(false)
    expect([...COMPUTER_TOOLS].sort()).toEqual(['computer_status', 'mark_weed'])
  })
})

describe('computer_status', () => {
  it('tells an unqualified character what is left', async () => {
    const a = answer(await callComputerStatus({}, newcomer(), reader(almostDone())))
    expect(a.qualified).toBe(false)
    expect(a.line).toContain('Walk the game')
  })
  it('refuses a token with no character', async () => {
    const r = await callComputerStatus({}, { via: 'council-token' }, reader([]))
    expect(r.isError).toBe(true)
  })
})

describe('mark_weed', () => {
  const written: WeedDoc[] = []
  const write = async (doc: WeedDoc) => { written.push(doc); return { written: [`records/${doc.docId}`], refused: [] } }
  const fixed = { now: () => new Date('2027-01-02T18:00:00Z'), tag: () => 'abc123' }

  it('refuses, and writes nothing, when the character has not finished orientation', async () => {
    written.length = 0
    // The flag alone is not trusted: the handler reads the player's orientation again.
    const r = await callMarkWeed({ title: 't', observed: 'o' }, newcomer(true), { write, store: reader(almostDone()), ...fixed })
    expect(r.isError).toBe(true)
    expect(written).toHaveLength(0)
  })

  it('marks one weed as the player, at the computer, to emerge in the Homestead', async () => {
    written.length = 0
    const admin: Principal = { via: 'oauth', playerId: 'owner', clientId: 'c', scope: 'council', access: 'admin' }
    const a = answer(await callMarkWeed(
      { title: 'Named workers have no accounts of their own', observed: 'Every lane signs in as test-admin.', where: 'Commons, Council MCP desk', character: 'Surveyor' },
      admin, { write, ...fixed }))
    expect(a.marked).toBe('weed-named-workers-have-no-accounts-of-their-own-20270102-abc123')
    expect(written).toHaveLength(1)
    const d = written[0].data
    expect(d).toMatchObject({ status: 'weed', kind: 'research', markedAt: 'commons-computer', emergesIn: 'homestead', metAt: 'Commons, Council MCP desk' })
    expect(d.markedBy).toEqual({ player: 'owner', character: 'Surveyor' })
    expect(d.path).toBe(`council/weeds/${a.marked}.md`)
  })

  it('needs a title and what was observed', async () => {
    const admin: Principal = { via: 'oauth', playerId: 'owner', clientId: 'c', scope: 'council', access: 'admin' }
    expect((await callMarkWeed({ observed: 'o' }, admin, { write, ...fixed })).isError).toBe(true)
    expect((await callMarkWeed({ title: 't' }, admin, { write, ...fixed })).isError).toBe(true)
  })

  it('refuses a read-only connection', async () => {
    const reading: Principal = { via: 'oauth', playerId: 'p', clientId: 'c', scope: 'council:read', access: 'admin' }
    expect((await callMarkWeed({ title: 't', observed: 'o' }, reading, { write, ...fixed })).isError).toBe(true)
  })
})

describe('the record', () => {
  it('slugs a title to a stable id', () => {
    expect(slugOf('  A Weed: with Punctuation!! ')).toBe('a-weed-with-punctuation')
    expect(slugOf('!!!')).toBe('weed')
    const d = weedRecord({ title: 'x', observed: 'y', playerId: 'p', now: new Date('2027-01-02T00:00:00Z'), tag: 'ff' })
    expect(d.docId).toBe('weed-x-20270102-ff')
    expect(d.data.markedBy).toEqual({ player: 'p' })
  })
})
