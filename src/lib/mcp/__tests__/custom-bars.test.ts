import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHmac } from 'node:crypto'

vi.mock('server-only', () => ({}))

const mockState = vi.hoisted(() => {
  const players = new Map<string, { id: string; name: string | null }>([
    ['test-admin', { id: 'test-admin', name: 'Test Admin' }],
    ['player-1', { id: 'player-1', name: 'Player One' }],
    ['player-2', { id: 'player-2', name: 'Player Two' }],
  ])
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
  return { players, bars, boardWrites }
})

vi.mock('@/lib/db', () => ({
  db: {
    player: {
      findUnique: async ({ where }: { where: { id: string } }) => mockState.players.get(where.id) ?? null,
    },
    customBar: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        mockState.bars.find((b) => b.id === where.id) ?? null,
      findMany: async ({
        where,
        take,
      }: {
        where?: Record<string, unknown>
        take?: number
      }) => {
        const evalClause = (b: Record<string, unknown>, clause: Record<string, unknown>): boolean => {
          if (Array.isArray(clause.AND)) {
            return (clause.AND as Array<Record<string, unknown>>).every((sub) => evalClause(b, sub))
          }
          if (Array.isArray(clause.OR)) {
            return (clause.OR as Array<Record<string, unknown>>).some((sub) => evalClause(b, sub))
          }
          if (typeof clause.creatorId === 'string' && b.creatorId !== clause.creatorId) return false
          if (typeof clause.status === 'string' && b.status !== clause.status) return false
          if (typeof clause.type === 'string' && b.type !== clause.type) return false
          if (typeof clause.visibility === 'string' && b.visibility !== clause.visibility) return false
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
  })

  it('blocks silent cross-account writes and preserves private bars on query_custom_bars', async () => {
    const res = await rpc(makeOAuthToken('player-1', 'council'), 'create_custom_bar', {
      creatorId: 'player-2',
      title: 'Cross account attempt',
      description: 'Should not write directly into player-2',
      provenance: { source: 'zo-compute', privacy_tier: 'shared_bar' },
    })
    expect(res.status).toBe(200)
    const rpcBody = await res.json()
    expect(rpcBody.result.isError).toBe(true)
    const errPayload = JSON.parse(rpcBody.result.content[0].text)
    expect(errPayload.decision).toBe('proposed_cross_graph_link')

    const qRes = await rpc(makeOAuthToken('player-1', 'council:read'), 'query_custom_bars', {})
    expect(qRes.status).toBe(200)
    const qBody = await qRes.json()
    expect(qBody.result.isError).toBe(false)
    const qData = JSON.parse(qBody.result.content[0].text)
    const ids = qData.bars.map((b: { id: string }) => b.id)
    expect(ids).toContain('bar-pub-1')
    expect(ids).not.toContain('bar-priv-2')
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
