import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'

vi.mock('server-only', () => ({}))

const mockState = vi.hoisted(() => {
  const players = new Map<string, { id: string; name: string | null }>([
    ['test-admin', { id: 'test-admin', name: 'Test Admin' }],
    ['godmode-admin', { id: 'godmode-admin', name: 'Godmode Admin' }],
    ['player-1', { id: 'player-1', name: 'Player One' }],
    ['player-2', { id: 'player-2', name: 'Player Two' }],
  ])
  const shares: Array<{ id: string; barId: string; fromUserId: string; toUserId: string }> = []
  const bars: Array<Record<string, unknown>> = [
    {
      id: 'bar-pub-1',
      creatorId: 'player-2',
      title: 'Public Insight',
      description: 'Shared across accounts',
      type: 'insight',
      reward: 1,
      visibility: 'public',
      status: 'active',
      moveType: 'wakeUp',
      allyshipDomain: 'GATHERING_RESOURCES',
      gmFace: 'architect',
      hexagramId: 1,
      campaignRef: 'zo-private-compute-sourcecred-campaign-001',
      parentId: null,
      rootId: 'bar-pub-1',
      strandMetadata: JSON.stringify({
        schemaVersion: 'pydantic-v2-aligned-1',
        provenance: { source: 'twitter-curated', author: '@wendell_britt', privacy_tier: 'shared_bar' },
      }),
      createdAt: new Date('2026-12-16T00:00:00Z'),
    },
    {
      id: 'bar-priv-2',
      creatorId: 'player-2',
      title: 'Player Two Private Bar',
      description: 'Never expose to player-1',
      type: 'vibe',
      reward: 1,
      visibility: 'private',
      status: 'active',
      moveType: 'cleanUp',
      allyshipDomain: 'DIRECT_ACTION',
      gmFace: 'shaman',
      hexagramId: 2,
      campaignRef: null,
      parentId: null,
      rootId: 'bar-priv-2',
      strandMetadata: null,
      createdAt: new Date('2026-12-16T01:00:00Z'),
    },
  ]
  const boardWrites: Array<Record<string, unknown>> = []
  const vibulons: Array<Record<string, unknown>> = []
  const agentPlayers = new Map<string, { id: string; name: string | null }>()
  return { players, bars, shares, boardWrites, vibulons, agentPlayers }
})

vi.mock('@/lib/db', () => ({
  db: {
    player: {
      findUnique: async ({ where }: { where: { id?: string; contactType_contactValue?: { contactValue: string } } }) => {
        if (where.contactType_contactValue) return mockState.agentPlayers.get(where.contactType_contactValue.contactValue) ?? null
        return mockState.players.get(where.id ?? '') ?? null
      },
      create: async ({ data }: { data: { contactValue: string } }) => {
        const row = { id: `agent-player-${data.contactValue}`, name: data.contactValue }
        mockState.agentPlayers.set(data.contactValue, row)
        return row
      },
    },
    invite: { findFirst: async () => ({ id: 'invite-1' }) },
    customBar: {
      findUnique: async ({
        where,
        select,
      }: {
        where: { id: string }
        select?: Record<string, unknown>
      }) => {
        const bar = mockState.bars.find((b) => b.id === where.id)
        if (!bar) return null
        if (select && typeof select.shares === 'object' && select.shares !== null) {
          const shareQuery = select.shares as { where?: { toUserId?: string } }
          const toUserId = shareQuery.where?.toUserId
          const matchedShares = mockState.shares.filter(
            (s) => s.barId === bar.id && (!toUserId || s.toUserId === toUserId),
          )
          return { ...bar, shares: matchedShares }
        }
        return bar
      },
      findMany: async ({
        where,
        take,
      }: {
        where?: Record<string, unknown>
        take?: number
      }) => {
        const matchField = (val: unknown, cond: unknown): boolean => {
          if (typeof cond === 'string') return val === cond
          if (cond && typeof cond === 'object' && Array.isArray((cond as { in?: unknown[] }).in)) {
            return (cond as { in: unknown[] }).in.includes(val)
          }
          return true
        }
        const evalClause = (b: Record<string, unknown>, clause: Record<string, unknown>): boolean => {
          if (Array.isArray(clause.AND)) {
            return (clause.AND as Array<Record<string, unknown>>).every((sub) => evalClause(b, sub))
          }
          if (Array.isArray(clause.OR)) {
            return (clause.OR as Array<Record<string, unknown>>).some((sub) => evalClause(b, sub))
          }
          if (clause.creatorId !== undefined && !matchField(b.creatorId, clause.creatorId)) return false
          if (clause.status !== undefined && !matchField(b.status, clause.status)) return false
          if (clause.type !== undefined && !matchField(b.type, clause.type)) return false
          if (clause.visibility !== undefined && !matchField(b.visibility, clause.visibility)) return false
          if (clause.shares && typeof clause.shares === 'object') {
            const some = (clause.shares as { some?: { toUserId?: unknown } }).some
            if (some?.toUserId !== undefined) {
              const hasShare = mockState.shares.some(
                (s) => s.barId === b.id && matchField(s.toUserId, some.toUserId),
              )
              if (!hasShare) return false
            }
          }
          if (clause.children && typeof clause.children === 'object') {
            const some = (clause.children as { some?: { creatorId?: unknown } }).some
            if (some?.creatorId !== undefined) {
              const hasChild = mockState.bars.some(
                (c) => c.parentId === b.id && matchField(c.creatorId, some.creatorId),
              )
              if (!hasChild) return false
            }
          }
          return true
        }
        const matches = mockState.bars.filter((b) => (!where ? true : evalClause(b, where)))
        return typeof take === 'number' ? matches.slice(0, take) : matches
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = typeof data.id === 'string' ? data.id : `bar-gen-${mockState.bars.length + 1}`
        const created = {
          status: 'active',
          createdAt: new Date('2026-12-17T00:00:00Z'),
          ...data,
          id,
        }
        mockState.bars.push(created)
        return created
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = mockState.bars.find((b) => b.id === where.id)!
        Object.assign(row, data)
        return row
      },
    },
    vibulon: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `vib-${mockState.vibulons.length + 1}`, ...data }
        mockState.vibulons.push(row)
        return row
      },
    },
    vibulonMark: {
      createMany: async ({ data }: { data: unknown[] }) => ({ count: data.length }),
    },
    boardDocHead: {
      findUnique: async () => null,
      findMany: async () => [],
    },
    workTicket: {
      findMany: async () => [],
    },
    workLane: {
      findMany: async () => [],
    },
  },
}))

vi.mock('@/lib/council/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/council/access')>()),
  resolveCouncilAccess: async () => ({ kind: 'admin' }),
}))
vi.mock('@/lib/board/session-write', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/session-write')>()),
  sessionWrite: async (_db: unknown, docs: Array<Record<string, unknown>>) => {
    mockState.boardWrites.push(...docs)
    return { written: docs.map((d) => `${d.collection}/${d.docId}`), same: 0, refused: [] }
  },
}))

import {
  arbitrateCustomBarWrite,
  callCustomBarMcpTool,
  sanitizeProvenanceForStorage,
  StrictBarProvenanceSchema,
} from '../custom-bars'
import { POST } from '@/app/api/mcp/route'
import { publicOrigin } from '@/lib/mcp-oauth'
import { signJwt } from '@/lib/wa/jwt'

const COUNCIL_KEY = 'test-council-key'

function makeOAuthToken(playerId: string, scope: 'council' | 'council:read'): string {
  const key = createHmac('sha256', COUNCIL_KEY).update('bars-engine mcp-oauth v1').digest('base64url')
  const origin = publicOrigin()
  return signJwt(
    {
      typ: 'at',
      sub: playerId,
      cid: 'client-test',
      scope,
      iss: origin,
      aud: `${origin}/api/mcp`,
      iat: 1,
      exp: 9999999999,
    },
    key,
  )
}

async function rpc(token: string, name: string, args: Record<string, unknown> = {}) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  return POST({
    url: `${origin}/api/mcp`,
    nextUrl: new URL(`${origin}/api/mcp`),
    headers: new Headers({ authorization: `Bearer ${token}`, host: new URL(origin).host }),
    json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  } as never)
}

describe('custom-bars MCP tools & strict provenance contract', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = COUNCIL_KEY
    mockState.boardWrites.length = 0
    mockState.shares.length = 0
    mockState.vibulons.length = 0
    while (mockState.bars.length > 2) mockState.bars.pop()
  })

  it('rejects private_local, missing origin, and unknown provenance keys', () => {
    const noOrigin = StrictBarProvenanceSchema.safeParse({ privacy_tier: 'shared_bar' })
    expect(noOrigin.success).toBe(false)

    const privateLocal = StrictBarProvenanceSchema.safeParse({
      source: 'local',
      privacy_tier: 'private_local',
    })
    expect(privateLocal.success).toBe(false)

    const extraKey = StrictBarProvenanceSchema.safeParse({
      source: 'twitter',
      unknownField: 'nope',
    })
    expect(extraKey.success).toBe(false)
  })

  it('strips somatic_reading and raw_prose when privacy_tier is structural_only on public write', () => {
    const prov = StrictBarProvenanceSchema.parse({
      source: 'zo-compute',
      privacy_tier: 'structural_only',
      somatic_reading: 'tight chest before calling ally',
      raw_prose: 'personal journal dump',
    })
    const sanitized = sanitizeProvenanceForStorage(prov, 'public', 'council-token')
    expect(sanitized.somatic_reading).toBeUndefined()
    expect(sanitized.raw_prose).toBeUndefined()
    expect(sanitized.redacted).toBe(true)
  })

  it('enforces account-scoped write arbitration', () => {
    expect(arbitrateCustomBarWrite({ via: 'council-token' }, undefined)).toEqual({
      decision: 'direct_write',
      creatorId: 'test-admin',
      reason: 'council-token authorized to seed test-admin',
    })
    expect(arbitrateCustomBarWrite({ via: 'council-token' }, 'player-2').decision).toBe('proposed_cross_graph_link')
    expect(arbitrateCustomBarWrite({ via: 'oauth', playerId: 'player-1', clientId: 'c1', scope: 'council' }, 'player-1')).toEqual({
      decision: 'direct_write',
      creatorId: 'player-1',
      reason: 'oauth caller owns target account graph',
    })
    expect(
      arbitrateCustomBarWrite({ via: 'oauth', playerId: 'player-1', clientId: 'c1', scope: 'council' }, 'player-2').decision,
    ).toBe('proposed_cross_graph_link')
  })

  it('seeds a strict Pydantic-aligned hexagram BAR into test-admin via council-token', async () => {
    const res = await callCustomBarMcpTool(
      'create_custom_bar',
      {
        id: 'hex-01-creative-test',
        title: 'Hexagram 01 — The Creative (Architect)',
        description: 'Pure initiation before form.',
        type: 'insight',
        visibility: 'public',
        moveType: 'wakeUp',
        allyshipDomain: 'GATHERING_RESOURCES',
        gmFace: 'architect',
        hexagramId: 1,
        campaignRef: 'zo-private-compute-sourcecred-campaign-001',
        provenance: {
          source: 'twitter-curated',
          author: '@wendell_britt',
          privacy_tier: 'shared_bar',
          hex_id: 1,
          tweet_id: '1980000000000000001',
        },
      },
      { via: 'council-token' },
    )
    expect(res?.isError).toBe(false)
    const body = JSON.parse(res!.content[0].text)
    expect(body.ok).toBe(true)
    expect(body.bar.creatorId).toBe('test-admin')
    expect(body.bar.hexagramId).toBe(1)
    expect(body.bar.gmFace).toBe('architect')
    expect(body.bar.rootId).toBe('hex-01-creative-test')
  })

  it('accepts openUp and signs the agent into the author stamp so shared-sign-in BARs name who made them', async () => {
    const res = await callCustomBarMcpTool(
      'create_custom_bar',
      {
        id: 'open-up-agent-stamp-test',
        title: 'Open Up: agent stamp',
        description: 'An Open Up move made through the shared sign-in.',
        moveType: 'openUp',
        agent: 'claude/test-thread',
        provenance: { source: 'test', author: 'claude-thread' },
      },
      { via: 'oauth', playerId: 'test-admin', clientId: 'https://claude.ai/oauth/x', scope: 'council' },
    )
    expect(res?.isError).toBe(false)
    const stored = mockState.bars.find((b) => b.id === 'open-up-agent-stamp-test')!
    expect(stored.moveType).toBe('openUp')
    expect(String(stored.strandMetadata)).toContain('mcp:oauth:test-admin@claude.ai by claude/test-thread')
    const found = await callCustomBarMcpTool('query_custom_bars', { agent: 'claude/test-thread', status: 'all' }, { via: 'council-token' })
    expect(found?.isError).toBe(false)
  })

  it('signs the lane from the connector host when no agent is given, and query finds it by that lane', async () => {
    const res = await callCustomBarMcpTool(
      'create_custom_bar',
      { id: 'lane-fallback-stamp-test', title: 'Lane fallback', description: 'No agent argument given.', provenance: { source: 'test' } },
      { via: 'oauth', playerId: 'test-admin', clientId: 'https://claude.ai/oauth/x', scope: 'council' },
    )
    expect(res?.isError).toBe(false)
    const stored = mockState.bars.find((b) => b.id === 'lane-fallback-stamp-test')!
    expect(String(stored.strandMetadata)).toContain('mcp:oauth:test-admin@claude.ai by claude')
    // No visibility given: a BAR is private. Public is a separate act (Wendell, 2026-12-22).
    expect(stored.visibility).toBe('private')
  })


  it('gives an agent-made BAR one colorless vibeulon and a hand-made BAR none (NPG-12)', async () => {
    const agentRes = await callCustomBarMcpTool(
      'create_custom_bar',
      {
        id: 'bar-agent-colorless-check',
        title: 'Agent BAR for colorless check',
        description: 'This BAR has an agent, so it is born with one colorless vibeulon.',
        agent: 'claude/test-thread',
        provenance: { source: 'test' },
      },
      { via: 'oauth', playerId: 'player-1', clientId: 'c1', scope: 'council' },
    )
    expect(agentRes?.isError).toBe(false)
    expect(mockState.vibulons).toHaveLength(1)
    expect(mockState.vibulons[0]).toMatchObject({
      ownerId: 'player-1',
      originSource: 'custom_bar',
      originId: 'bar-agent-colorless-check',
      originTitle: 'Agent BAR for colorless check',
      energy: null,
    })

    mockState.vibulons.length = 0
    const handRes = await callCustomBarMcpTool(
      'create_custom_bar',
      {
        id: 'bar-hand-colorless-check',
        title: 'Hand-made BAR for colorless check',
        description: 'A player made this by hand, so it gets no vibeulon.',
        provenance: { source: 'test' },
      },
      { via: 'oauth', playerId: 'player-1', clientId: 'c1', scope: 'council' },
    )
    expect(handRes?.isError).toBe(false)
    expect(mockState.vibulons).toHaveLength(0)
  })

  it('writes provenance.agentPlayerId for an agent and keeps creatorId as the signed-in player (NPG-2)', async () => {
    const res = await callCustomBarMcpTool(
      'create_custom_bar',
      { id: 'bar-agent-sign-test', title: 'Agent signed BAR', description: 'Signed with the agent player id.',
        agent: 'claude/sign-test', provenance: { source: 'test' } },
      { via: 'oauth', playerId: 'player-1', clientId: 'c1', scope: 'council' },
    )
    expect(res?.isError).toBe(false)
    const body = JSON.parse(res!.content[0].text)
    expect(body.bar.creatorId).toBe('player-1')
    expect(body.bar.provenance.agentPlayerId).toBe('agent-player-claude/sign-test')
    const stored = mockState.bars.find((b) => b.id === 'bar-agent-sign-test')!
    expect(stored.creatorId).toBe('player-1')
    const prov = JSON.parse(String(stored.strandMetadata)).provenance
    expect(prov.agentPlayerId).toBe('agent-player-claude/sign-test')

    const hand = await callCustomBarMcpTool(
      'create_custom_bar',
      { id: 'bar-hand-sign-test', title: 'Hand made BAR', description: 'No agent.', provenance: { source: 'test' } },
      { via: 'oauth', playerId: 'player-1', clientId: 'c1', scope: 'council' },
    )
    const handBody = JSON.parse(hand!.content[0].text)
    expect(handBody.bar.provenance.agentPlayerId).toBeUndefined()
  })

  it('writes own BARs only into caller account and stores cross-account writes as proposals', async () => {
    const ownRes = await rpc(makeOAuthToken('player-1', 'council'), 'create_custom_bar', {
      id: 'bar-p1-own',
      title: 'Player One Own Bar',
      description: 'Stays inside player-1 graph',
      visibility: 'private',
      provenance: { source: 'zo-compute', privacy_tier: 'shared_bar' },
    })
    expect(ownRes.status).toBe(200)
    const ownBody = await ownRes.json()
    expect(ownBody.result.isError).toBe(false)
    const ownPayload = JSON.parse(ownBody.result.content[0].text)
    expect(ownPayload.bar.creatorId).toBe('player-1')
    expect(mockState.bars.find((b) => b.id === 'bar-p1-own')?.creatorId).toBe('player-1')

    const res = await rpc(makeOAuthToken('player-1', 'council'), 'create_custom_bar', {
      creatorId: 'player-2',
      title: 'Cross account attempt',
      description: 'Should be stored as proposal, never written directly into player-2',
      provenance: { source: 'zo-compute', privacy_tier: 'shared_bar' },
    })
    expect(res.status).toBe(200)
    const rpcBody = await res.json()
    expect(rpcBody.result.isError).toBe(false)
    const propPayload = JSON.parse(rpcBody.result.content[0].text)
    expect(propPayload.decision).toBe('proposed_cross_graph_link')
    expect(propPayload.storedAsProposal).toBe(true)
    expect(mockState.bars.filter((b) => b.creatorId === 'player-2')).toHaveLength(2)
    expect(mockState.boardWrites).toHaveLength(1)
    const proposalBody = JSON.parse((mockState.boardWrites[0].data as Record<string, string>).body)
    expect(proposalBody.proposalKind).toBe('bar_write_proposal')
    expect(proposalBody.targetAccount).toBe('player-2')

    const qRes = await rpc(makeOAuthToken('player-1', 'council:read'), 'query_custom_bars', {})
    expect(qRes.status).toBe(200)
    const qBody = await qRes.json()
    expect(qBody.result.isError).toBe(false)
    const qData = JSON.parse(qBody.result.content[0].text)
    const ids = qData.bars.map((b: { id: string }) => b.id)
    expect(ids).toContain('bar-pub-1')
    expect(ids).toContain('bar-p1-own')
    expect(ids).not.toContain('bar-priv-2')
  })

  it('ImportBar creates a reference node with inherits edge and zero duplicated vibeulons', async () => {
    const srcRes = await rpc(makeOAuthToken('player-2', 'council'), 'create_custom_bar', {
      id: 'bar-p2-rewarded',
      title: 'Original 5-Vibeulon Insight',
      description: 'Source BAR with reward=5',
      visibility: 'public',
      reward: 5,
      provenance: { source: 'zo-compute', author: 'player-2', privacy_tier: 'shared_bar' },
    })
    expect(srcRes.status).toBe(200)

    const impRes = await rpc(makeOAuthToken('player-1', 'council'), 'import_custom_bar', {
      id: 'bar-p1-import-ref',
      sourceBarId: 'bar-p2-rewarded',
      reason: 'Bring player-2 insight into player-1 campaign without duplicating charge',
      provenance: { source: 'zo-compute', author: 'player-1', privacy_tier: 'shared_bar' },
    })
    expect(impRes.status).toBe(200)
    const impJson = await impRes.json()
    expect(impJson.result.isError).toBe(false)
    const imp = JSON.parse(impJson.result.content[0].text)
    expect(imp.ok).toBe(true)
    expect(imp.decision).toBe('imported_reference')
    expect(imp.inheritsFrom).toBe('bar-p2-rewarded')
    expect(imp.vibeulonsDuplicated).toBe(false)
    expect(imp.originalReward).toBe(5)
    expect(imp.referenceBar.creatorId).toBe('player-1')
    expect(imp.referenceBar.parentId).toBe('bar-p2-rewarded')
    expect(imp.referenceBar.reward).toBe(0)
    expect(mockState.boardWrites).toHaveLength(1)
    expect((mockState.boardWrites[0].data as Record<string, unknown>).inherits).toEqual(['bar-p2-rewarded'])
  })

  it('denies godmode reading or importing another account private BAR without explicit share or accepted import', async () => {
    const councilPrivateQuery = await callCustomBarMcpTool(
      'query_custom_bars',
      { creatorId: 'player-2', visibility: 'private', asGodmode: true },
      { via: 'council-token' },
    )
    expect(councilPrivateQuery?.isError).toBe(true)
    const deniedData = JSON.parse(councilPrivateQuery!.content[0].text)
    expect(deniedData.decision).toBe('denied')

    const godmodeOAuthQuery = await rpc(
      makeOAuthToken('godmode-admin', 'council:read'),
      'query_custom_bars',
      { creatorId: 'player-2', asGodmode: true },
    )
    const gmData = JSON.parse((await godmodeOAuthQuery.json()).result.content[0].text)
    const gmIds = gmData.bars.map((b: { id: string }) => b.id)
    expect(gmIds).toContain('bar-pub-1')
    expect(gmIds).not.toContain('bar-priv-2')

    const deniedImport = await callCustomBarMcpTool(
      'import_custom_bar',
      {
        sourceBarId: 'bar-priv-2',
        reason: 'Attempt unshared private import',
        provenance: { source: 'zo-compute', author: 'council-token', privacy_tier: 'shared_bar' },
      },
      { via: 'council-token' },
    )
    expect(deniedImport?.isError).toBe(true)

    mockState.shares.push({
      id: 'share-1',
      barId: 'bar-priv-2',
      fromUserId: 'player-2',
      toUserId: 'godmode-admin',
    })
    const sharedQuery = await rpc(
      makeOAuthToken('godmode-admin', 'council:read'),
      'query_custom_bars',
      { creatorId: 'player-2', visibility: 'private', asGodmode: true },
    )
    const sharedJson = await sharedQuery.json()
    expect(sharedJson.result.isError).toBe(false)
    const sharedData = JSON.parse(sharedJson.result.content[0].text)
    expect(sharedData.bars.map((b: { id: string }) => b.id)).toEqual(['bar-priv-2'])

    const sharedImport = await rpc(makeOAuthToken('godmode-admin', 'council'), 'import_custom_bar', {
      id: 'bar-gm-accepted-import',
      sourceBarId: 'bar-priv-2',
      reason: 'Explicit BarShare granted to godmode-admin',
      provenance: { source: 'zo-compute', author: 'godmode-admin', privacy_tier: 'shared_bar' },
    })
    const sharedImportJson = await sharedImport.json()
    expect(sharedImportJson.result.isError).toBe(false)
    const sharedImportData = JSON.parse(sharedImportJson.result.content[0].text)
    expect(sharedImportData.referenceBar.reward).toBe(0)
    expect(sharedImportData.referenceBar.visibility).toBe('private')
    expect(sharedImportData.referenceBar.parentId).toBe('bar-priv-2')
  })

  it('rejects mutations under council:read and allows propose_bar_cross_link under council scope', async () => {
    const denied = await rpc(makeOAuthToken('player-1', 'council:read'), 'create_custom_bar', {
      title: 'Read-only cannot mutate',
      description: 'Should get 403',
      provenance: { source: 'zo-compute' },
    })
    expect(denied.status).toBe(403)

    const linkRes = await rpc(makeOAuthToken('player-1', 'council'), 'propose_bar_cross_link', {
      docId: 'link-hex01-to-board',
      sourceBarId: 'bar-pub-1',
      targetScope: 'council_board',
      targetId: 'zo-private-compute-sourcecred-campaign-001',
      linkKind: 'serves',
      provenance: { source: 'zo-compute', author: 'player-1', privacy_tier: 'shared_bar' },
    })
    expect(linkRes.status).toBe(200)
    const linkJson = await linkRes.json()
    expect(linkJson.result.isError).toBe(false)
    const parsed = JSON.parse(linkJson.result.content[0].text)
    expect(parsed.ok).toBe(true)
    expect(mockState.boardWrites).toHaveLength(1)
    expect(mockState.boardWrites[0].collection).toBe('records')
    expect((mockState.boardWrites[0].data as Record<string, unknown>).kind).toBe('bar')
  })
})
