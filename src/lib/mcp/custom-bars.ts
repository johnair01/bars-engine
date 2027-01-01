import 'server-only'

import { savePrivatePhoto, hash } from '@/lib/live/private-bar-photo'
import { satchelPermission } from '@/lib/live/satchel-permission'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authorStamp } from '@/lib/board/author'
import { agentOfSource } from '@/lib/board/award'
import { getOrCreateAgentPlayer } from '@/lib/mcp/agent-player'
import { signatureByName, UNSIGNED_MOVE } from '@/lib/work/worker'
import { boardOwnerId } from '@/lib/board/owner'
import { sessionWrite, type SessionDoc } from '@/lib/board/session-write'
import { mintColorlessVibulon } from '@/lib/economy/colorless'
import { actorOf, readLedger, withParentFrame, type LedgerDb } from '@/lib/board/move-log'
import { checkMove, frameOf, nextMove } from '@/lib/board/move-rules'
import { storedReceiptIds } from '@/lib/board/ea-roll'
import { writeEdges } from '@/lib/board/edges-db'

export type McpPrincipal =
  | { via: 'council-token' }
  | { via: 'oauth'; playerId: string; clientId: string; scope: string }

type ToolContent = { type: 'text'; text: string }
type ToolResult = { content: ToolContent[]; isError: boolean }

const out = (value: unknown, isError = false): ToolResult => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
  isError,
})

const SCHEMA_VERSION = 'pydantic-v2-aligned-1'
const TEST_ADMIN_ID = 'test-admin'
const VECTOR_PATTERN = /^[A-Za-z]+:\d+->[A-Za-z]+:\d+$/

export const BarTypeSchema = z.enum(['vibe', 'insight', 'story', 'quest'])
export const BarVisibilitySchema = z.enum(['public', 'private', 'campaign'])
export const BarMoveTypeSchema = z.enum(['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'])
export const AllyshipDomainSchema = z.enum([
  'GATHERING_RESOURCES',
  'DIRECT_ACTION',
  'RAISE_AWARENESS',
  'SKILLFUL_ORGANIZING',
])
export const GmFaceSchema = z.enum(['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'])
export const McpBarPrivacyTierSchema = z.enum(['shared_bar', 'structural_only'])

const NonBlank = z.string().trim().min(1)

export const StrictBarProvenanceSchema = z
  .strictObject({
    source: z.union([NonBlank, z.array(NonBlank).min(1)]).optional(),
    author: NonBlank.optional(),
    author_stamp: NonBlank.optional(),
    authorStamp: NonBlank.optional(),
    date: NonBlank.optional(),
    created_at: NonBlank.optional(),
    createdAt: NonBlank.optional(),
    campaign: NonBlank.optional(),
    vector: z.union([z.string().regex(VECTOR_PATTERN, 'vector must match Channel:N->Channel:M'), z.strictObject({
      fromChannel: NonBlank,
      fromAltitude: z.number().int().min(0).max(10),
      toChannel: NonBlank,
      toAltitude: z.number().int().min(0).max(10),
    })]).optional(),
    privacy_tier: McpBarPrivacyTierSchema.default('shared_bar'),
    somatic_reading: z.string().max(4000).optional(),
    raw_prose: z.string().max(8000).optional(),
    hex_id: z.number().int().min(1).max(64).optional(),
    tweet_id: NonBlank.optional(),
    face: GmFaceSchema.optional(),
    note: z.string().max(1000).optional(),
    agentPlayerId: NonBlank.max(120).optional(),
  })
  .superRefine((prov, ctx) => {
    const hasOrigin = Boolean(
      prov.source ||
        prov.author ||
        prov.author_stamp ||
        prov.authorStamp ||
        prov.date ||
        prov.created_at ||
        prov.createdAt ||
        prov.campaign,
    )
    if (!hasOrigin) {
      ctx.addIssue({
        code: 'custom',
        message:
          'provenance requires at least one origin field (source, author, author_stamp/authorStamp, date, created_at/createdAt, or campaign)',
      })
    }
  })

export const CreateCustomBarArgsSchema = z.strictObject({
  id: z
    .string()
    .regex(/^[A-Za-z0-9_-]{4,120}$/, 'id must be 4..120 chars of letters, digits, underscore, or hyphen')
    .optional(),
  creatorId: NonBlank.max(120).optional(),
  agent: NonBlank.max(80).optional(),
  title: NonBlank.max(160),
  description: NonBlank.max(20000),
  type: BarTypeSchema.default('insight'),
  visibility: BarVisibilitySchema.default('private'),
  reward: z.number().int().min(0).max(100).default(1),
  moveType: BarMoveTypeSchema.optional(),
  ticket: z.string().regex(/^(ticket:)?[A-Za-z0-9_-]{3,64}$/, 'ticket is a ticket id').optional(),
  frame: z.string().regex(/^(root|bar:[A-Za-z0-9_-]{3,64})$/, 'frame is root or bar:<id>').optional(),
  allyshipDomain: AllyshipDomainSchema.optional(),
  gmFace: GmFaceSchema.optional(),
  hexagramId: z.number().int().min(1).max(64).optional(),
  storyMood: NonBlank.max(80).optional(),
  campaignRef: NonBlank.max(120).optional(),
  parentId: NonBlank.max(120).optional(),
  inputs: z.string().default('[]'),
  completionEffects: z.string().optional(),
  provenance: StrictBarProvenanceSchema,
})

export const QueryCustomBarsArgsSchema = z.strictObject({
  creatorId: NonBlank.max(120).optional(),
  type: BarTypeSchema.optional(),
  visibility: BarVisibilitySchema.optional(),
  asGodmode: z.boolean().optional(),
  status: z.enum(['active', 'draft', 'archived', 'agent_proposed', 'all']).default('active'),
  moveType: BarMoveTypeSchema.optional(),
  allyshipDomain: AllyshipDomainSchema.optional(),
  gmFace: GmFaceSchema.optional(),
  hexagramId: z.number().int().min(1).max(64).optional(),
  campaignRef: NonBlank.max(120).optional(),
  agent: NonBlank.max(80).optional(),
  text: NonBlank.max(160).optional(),
  limit: z.number().int().min(1).max(100).default(25),
})

export const ImportCustomBarArgsSchema = z.strictObject({
  sourceBarId: NonBlank.max(120),
  targetAccount: NonBlank.max(120).optional(),
  visibility: BarVisibilitySchema.default('private'),
  reason: NonBlank.max(500),
  by: NonBlank.max(120).optional(),
  id: z
    .string()
    .regex(/^[A-Za-z0-9._-]{4,120}$/, 'id must be 4..120 chars of letters, digits, dot, underscore, or hyphen')
    .optional(),
  provenance: StrictBarProvenanceSchema,
})

export const ProposeBarCrossLinkArgsSchema = z.strictObject({
  docId: z
    .string()
    .regex(/^[A-Za-z0-9._-]{4,120}$/, 'docId must be 4..120 chars of letters, digits, dot, underscore, or hyphen')
    .optional(),
  sourceBarId: NonBlank.max(120),
  targetScope: z.enum(['council_board', 'account_graph']),
  targetId: NonBlank.max(120),
  linkKind: z.enum(['inherits', 'cites', 'serves', 'shown_in']),
  note: z.string().trim().max(500).optional(),
  provenance: StrictBarProvenanceSchema,
})

export type CreateCustomBarInput = z.infer<typeof CreateCustomBarArgsSchema>
export type StrictBarProvenance = z.infer<typeof StrictBarProvenanceSchema>
export type ImportCustomBarInput = z.infer<typeof ImportCustomBarArgsSchema>

export function allowedPrivateReaderIds(who: McpPrincipal): string[] {
  if (who.via === 'oauth') return [who.playerId]
  const ownerId = boardOwnerId()
  return ownerId && ownerId !== TEST_ADMIN_ID ? [TEST_ADMIN_ID, ownerId] : [TEST_ADMIN_ID]
}

export type ArbitrationResult =
  | { decision: 'direct_write'; creatorId: string; reason: string }
  | { decision: 'proposed_cross_graph_link'; creatorId: string; reason: string }

export function arbitrateCustomBarWrite(who: McpPrincipal, requestedCreatorId?: string): ArbitrationResult {
  if (who.via === 'oauth') {
    const target = requestedCreatorId ?? who.playerId
    if (target === who.playerId) {
      return {
        decision: 'direct_write',
        creatorId: who.playerId,
        reason: 'oauth caller owns target account graph',
      }
    }
    return {
      decision: 'proposed_cross_graph_link',
      creatorId: target,
      reason: `oauth caller (${who.playerId}) cannot silently mutate ${target}; use propose_bar_cross_link instead`,
    }
  }

  const ownerId = boardOwnerId()
  const target = requestedCreatorId ?? TEST_ADMIN_ID
  const allowedTargets = new Set<string>([TEST_ADMIN_ID, ...(ownerId ? [ownerId] : [])])
  if (allowedTargets.has(target)) {
    return {
      decision: 'direct_write',
      creatorId: target,
      reason: `council-token authorized to seed ${target}`,
    }
  }
  return {
    decision: 'proposed_cross_graph_link',
    creatorId: target,
    reason: `council-token never writes directly into arbitrary player graph (${target}); seed test-admin or use propose_bar_cross_link`,
  }
}

export function sanitizeProvenanceForStorage(
  prov: StrictBarProvenance,
  visibility: 'public' | 'private' | 'campaign',
  stamp: string,
): Record<string, unknown> {
  const base: Record<string, unknown> = { ...prov, authorStamp: prov.authorStamp ?? prov.author_stamp ?? stamp }
  if (prov.privacy_tier === 'structural_only' && visibility !== 'private') {
    delete base.somatic_reading
    delete base.raw_prose
    base.redacted = true
  }
  return base
}

function parseMetadataProvenance(strandMetadata: string | null): unknown {
  if (!strandMetadata) return null
  try {
    const parsed = JSON.parse(strandMetadata) as Record<string, unknown>
    return parsed?.provenance ?? parsed ?? null
  } catch {
    return null
  }
}

export const CUSTOM_BAR_MCP_TOOLS = [
  {
    name: 'attach_private_bar_photo',
    description: 'Council OAuth creator only. Attach exact JPEG bytes up to 512 KiB to your existing private native BAR. Provide raw barId, canonical base64, lowercase SHA-256, and optional side (default front). Returns private asset receipt after byte readback. Does not grant or publish.',
    inputSchema: {
      type: 'object', required: ['barId', 'jpegBase64', 'sha256'], additionalProperties: false,
      properties: {
        barId: { type: 'string', minLength: 1, maxLength: 200 },
        jpegBase64: { type: 'string', minLength: 4, maxLength: 699052 },
        sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        side: { type: 'string', enum: ['front', 'back'] },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  },
  {
    name: 'satchel_insight_grant',
    description: 'Original creator Council OAuth only. Preview an eligible private BAR of any type with barId and recipientId. Grant that exact preview revision for read-only satchel use. Pinned private photos require explicit includePrivatePhotos=true from both parties. Recipient accepts in their own account. Revoke by grant id. Never copies or plants a BAR.',
    inputSchema: {
      type: 'object', required: ['action', 'scope'],
      properties: {
        action: { type: 'string', enum: ['preview', 'grant', 'revoke'] },
        includePrivatePhotos: { type: 'boolean' },
        scope: { type: 'string', enum: ['satchel-read'] },
        barId: { type: 'string' }, recipientId: { type: 'string' }, revision: { type: 'string' }, id: { type: 'string' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'query_custom_bars',
    title: 'Query CustomBars with Pydantic-aligned provenance',
    description:
      'Read-only query of CustomBar rows filtered by creatorId, type, status, moveType, allyshipDomain, gmFace, hexagramId, campaignRef, or text. Enforces visibility privacy boundaries.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        creatorId: { type: 'string' },
        agent: { type: 'string', description: 'The agent (e.g. claude/<thread>). Create: signed into the author stamp. Query: only BARs that agent made.' },
        type: { type: 'string', enum: ['vibe', 'insight', 'story', 'quest'] },
        visibility: { type: 'string', enum: ['public', 'private', 'campaign'] },
        asGodmode: { type: 'boolean' },
        status: { type: 'string', enum: ['active', 'draft', 'archived', 'agent_proposed', 'all'] },
        moveType: { type: 'string', enum: ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] },
        allyshipDomain: {
          type: 'string',
          enum: ['GATHERING_RESOURCES', 'DIRECT_ACTION', 'RAISE_AWARENESS', 'SKILLFUL_ORGANIZING'],
        },
        gmFace: { type: 'string', enum: ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] },
        hexagramId: { type: 'integer', minimum: 1, maximum: 64 },
        campaignRef: { type: 'string' },
        text: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'create_custom_bar',
    title: 'Create a CustomBar with strict provenance',
    description:
      'Validate and insert a CustomBar into the database with strict Pydantic-aligned provenance. OAuth tokens write to their own player account; council-token seeds test-admin or board owner; cross-account writes are stored as proposals without mutating the target account.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'description', 'provenance'],
      properties: {
        id: { type: 'string' },
        creatorId: { type: 'string' },
        ticket: { type: 'string', description: 'Optional: the ticket this move serves. With moveType, a move out of order on the ticket (next_move) is refused before anything is written.' },
        frame: { type: 'string', description: 'Optional, with ticket: the frame the move works in, root (the default) or bar:<id>. A new BAR frame nests in its parent BAR\'s frame, or root.' },
        agent: { type: 'string', description: 'The agent (e.g. claude/<thread>). Create: signed into the author stamp. Query: only BARs that agent made.' },
        title: { type: 'string' },
        description: { type: 'string' },
        type: { type: 'string', enum: ['vibe', 'insight', 'story', 'quest'] },
        visibility: { type: 'string', enum: ['public', 'private', 'campaign'] },
        reward: { type: 'integer', minimum: 0, maximum: 100 },
        moveType: { type: 'string', enum: ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] },
        allyshipDomain: {
          type: 'string',
          enum: ['GATHERING_RESOURCES', 'DIRECT_ACTION', 'RAISE_AWARENESS', 'SKILLFUL_ORGANIZING'],
        },
        gmFace: { type: 'string', enum: ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] },
        hexagramId: { type: 'integer', minimum: 1, maximum: 64 },
        storyMood: { type: 'string' },
        campaignRef: { type: 'string' },
        parentId: { type: 'string' },
        inputs: { type: 'string' },
        completionEffects: { type: 'string' },
        provenance: {
          type: 'object',
          description:
            'Strict provenance object (at least one origin field: source, author, author_stamp/authorStamp, date, created_at/createdAt, or campaign). private_local is rejected at the MCP boundary.',
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'propose_bar_cross_link',
    title: 'Propose a non-mutating cross-graph BAR link',
    description:
      'Record an inherits/cites/serves/shown_in cross-graph link proposal on the Council Board store without mutating another player account CustomBar.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['sourceBarId', 'targetScope', 'targetId', 'linkKind', 'provenance'],
      properties: {
        docId: { type: 'string' },
        sourceBarId: { type: 'string' },
        targetScope: { type: 'string', enum: ['council_board', 'account_graph'] },
        targetId: { type: 'string' },
        linkKind: { type: 'string', enum: ['inherits', 'cites', 'serves', 'shown_in'] },
        note: { type: 'string' },
        provenance: { type: 'object' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'import_custom_bar',
    title: 'Import a CustomBar as a reference node (ImportBar)',
    description:
      'Create an account-scoped reference CustomBar with parentId/inherits back to the original without duplicating vibeulons (reward=0). Denies importing another account private BAR without an explicit BarShare.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['sourceBarId', 'reason', 'provenance'],
      properties: {
        sourceBarId: { type: 'string' },
        targetAccount: { type: 'string' },
        visibility: { type: 'string', enum: ['public', 'private', 'campaign'] },
        reason: { type: 'string' },
        by: { type: 'string' },
        id: { type: 'string' },
        provenance: { type: 'object' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
] as const

const TOOL_NAMES = new Set<string>(CUSTOM_BAR_MCP_TOOLS.map((t) => t.name))

export async function callCustomBarMcpTool(
  name: string,
  args: Record<string, unknown>,
  who: McpPrincipal,
): Promise<ToolResult | null> {
  if (!TOOL_NAMES.has(name)) return null

  if (name === 'attach_private_bar_photo') {
    if (who.via !== 'oauth' || who.scope !== 'council' || !who.playerId)
      return out({ ok: false, error: 'Creator Council OAuth required' }, true)
    const parsed = z.object({
      barId: z.string().min(1).max(200),
      jpegBase64: z.string().min(4).max(699052),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
      side: z.enum(['front', 'back']).default('front'),
    }).strict().safeParse(args)
    if (!parsed.success) return out({ ok: false, error: 'Expected barId, jpegBase64, sha256 and optional side' }, true)
    const { barId, jpegBase64, sha256, side } = parsed.data
    const bytes = Buffer.from(jpegBase64, 'base64')
    if (bytes.length > 512 * 1024 || bytes.toString('base64') !== jpegBase64 || hash(bytes) !== sha256)
      return out({ ok: false, error: 'Check JPEG size, base64 encoding and SHA-256' }, true)
    const result = await savePrivatePhoto(who.playerId, barId, side, bytes, undefined, true)
    return out(result, !result.ok)
  }

  if (name === 'satchel_insight_grant') {
    if (who.via !== 'oauth' || who.scope !== 'council' ||
        !['preview', 'grant', 'revoke'].includes(String(args.action))) return out({ ok: false, error: 'Owner OAuth required for this action' }, true)
    const result = await satchelPermission(who.playerId, args)
    return out(result, !result.ok)
  }

  if (name === 'query_custom_bars') {
    const parsed = QueryCustomBarsArgsSchema.safeParse(args)
    if (!parsed.success) {
      return out({ ok: false, error: 'query_custom_bars validation failed', issues: parsed.error.issues }, true)
    }
    const q = parsed.data
    const readerIds = allowedPrivateReaderIds(who)

    const accessFilter = {
      OR: [
        { visibility: { in: ['public', 'campaign'] } },
        { creatorId: { in: readerIds } },
        { shares: { some: { toUserId: { in: readerIds } } } },
        { children: { some: { creatorId: { in: readerIds } } } },
      ],
    }

    const andFilters: Record<string, unknown>[] = [accessFilter]
    if (q.creatorId) andFilters.push({ creatorId: q.creatorId })
    if (q.type) andFilters.push({ type: q.type })
    if (q.visibility) andFilters.push({ visibility: q.visibility })
    if (q.status !== 'all') andFilters.push({ status: q.status })
    if (q.moveType) andFilters.push({ moveType: q.moveType })
    if (q.allyshipDomain) andFilters.push({ allyshipDomain: q.allyshipDomain })
    if (q.gmFace) andFilters.push({ gmFace: q.gmFace })
    if (q.hexagramId !== undefined) andFilters.push({ hexagramId: q.hexagramId })
    if (q.campaignRef) andFilters.push({ campaignRef: q.campaignRef })
    if (q.agent) andFilters.push({ strandMetadata: { contains: ` by ${q.agent.replace(/\s+/g, ' ').replace(/~/g, '-').trim()}`, mode: 'insensitive' } })
    if (q.text) {
      andFilters.push({
        OR: [
          { title: { contains: q.text, mode: 'insensitive' } },
          { description: { contains: q.text, mode: 'insensitive' } },
        ],
      })
    }

    const rows = await db.customBar.findMany({
      where: { AND: andFilters },
      select: {
        id: true,
        creatorId: true,
        title: true,
        description: true,
        type: true,
        reward: true,
        visibility: true,
        status: true,
        moveType: true,
        allyshipDomain: true,
        gmFace: true,
        hexagramId: true,
        storyMood: true,
        campaignRef: true,
        parentId: true,
        rootId: true,
        strandMetadata: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
    })

    if ((q.visibility === 'private' || q.asGodmode) && q.creatorId && !readerIds.includes(q.creatorId) && rows.length === 0) {
      return out(
        {
          ok: false,
          decision: 'denied',
          creatorId: q.creatorId,
          error: "godmode is denied reading another account's private BARs without explicit share or accepted import",
        },
        true,
      )
    }

    return out({
      ok: true,
      schemaVersion: SCHEMA_VERSION,
      count: rows.length,
      bars: rows.map((r) => ({
        ...r,
        provenance: parseMetadataProvenance(r.strandMetadata),
      })),
    })
  }

  if (name === 'create_custom_bar') {
    const parsed = CreateCustomBarArgsSchema.safeParse(args)
    if (!parsed.success) {
      return out({ ok: false, error: 'create_custom_bar validation failed', issues: parsed.error.issues }, true)
    }
    const input = parsed.data
    // A newcomer connection (NPG-3) cannot sign as an agent. Colorless vibeulons are for agents, which can only simulate
    // emotional alchemy; a player earns vibeulons from their own emotional alchemy work (Wendell, 2026-12-18).
    if (who.via === 'oauth' && who.scope === 'newcomer' && input.agent)
      return out({ ok: false, error: 'create_custom_bar: a newcomer connection cannot pass agent. Colorless vibeulons are for agents; a player earns vibeulons from their own emotional alchemy work. Leave agent out.' }, true)
    let rollReceipts: string[] = []
    if (input.moveType && input.ticket) {
      const ticket = input.ticket.replace(/^ticket:/, '')
      const ledger = await readLedger(db as unknown as LedgerDb, ticket)
      const actor = await actorOf(who, input.agent, async (id) =>
        (await db.player.findUnique({ where: { id }, select: { creatorType: true } }))?.creatorType ?? null)
      const record = await withParentFrame(ledger, { move: input.moveType, ...(input.frame ? { frame: input.frame } : {}) }, async (id) =>
        (await db.customBar.findUnique({ where: { id }, select: { parentId: true } }))?.parentId ?? null)
      const verdict = checkMove(ledger, record, { actor }, { orderOnly: true })
      if (!verdict.ok)
        return out({ ok: false, error: `create_custom_bar refused, nothing written: ${verdict.reasons.join('; ')}`, nextMove: nextMove(ledger, frameOf(record)) }, true)
      // The named-worker gate: an agent's move BAR is made by the named worker holding a live claim on its ticket.
      if (actor === 'agent' && !(await signatureByName(db as never, ticket, input.agent, undefined, new Date())))
        return out({ ok: false, error: `create_custom_bar refused, nothing written: ${UNSIGNED_MOVE}` }, true)
      if (input.moveType === 'openUp') rollReceipts = await storedReceiptIds(db, ticket, frameOf(record))
    }
    let agentPlayerId: string | null = null
    if (input.agent) {
      try { agentPlayerId = (await getOrCreateAgentPlayer(input.agent, db as never)).id } catch { agentPlayerId = null }
    }
    const arbitration = arbitrateCustomBarWrite(who, input.creatorId)
    // A newcomer connection (NPG-3) writes to its own account only: no proposal into another account's graph either.
    if (arbitration.decision !== 'direct_write' && who.via === 'oauth' && who.scope === 'newcomer')
      return out({ ok: false, error: `create_custom_bar: a newcomer connection writes to its own account only (${who.playerId}); leave creatorId out or set it to your own id` }, true)
    if (arbitration.decision !== 'direct_write') {
      const stamp = authorStamp(who, input.provenance.authorStamp ?? input.provenance.author_stamp)
      const cleanProv = sanitizeProvenanceForStorage(input.provenance, input.visibility, stamp)
      if (agentPlayerId) (cleanProv as Record<string, unknown>).agentPlayerId = agentPlayerId
      const slug = (input.id ?? input.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)).replace(
        /^-+|-+$/g,
        '',
      )
      const docId = `bar-proposal-${arbitration.creatorId}-${slug || 'draft'}`
        .slice(0, 120)
        .replace(/[^A-Za-z0-9._-]/g, '-')
      const proposalBody = JSON.stringify(
        {
          schemaVersion: SCHEMA_VERSION,
          proposalKind: 'bar_write_proposal',
          proposalStatus: 'pending',
          targetAccount: arbitration.creatorId,
          proposedBy: stamp,
          reason: arbitration.reason,
          barPayload: {
            id: input.id ?? null,
            creatorId: arbitration.creatorId,
            title: input.title,
            description: input.description,
            type: input.type,
            visibility: input.visibility,
            reward: input.reward,
            moveType: input.moveType ?? null,
            allyshipDomain: input.allyshipDomain ?? null,
            gmFace: input.gmFace ?? null,
            hexagramId: input.hexagramId ?? null,
            storyMood: input.storyMood ?? null,
            campaignRef: input.campaignRef ?? null,
            parentId: input.parentId ?? null,
          },
        },
        null,
        2,
      )
      const doc: SessionDoc = {
        collection: 'records',
        docId,
        mode: 'set',
        data: {
          kind: 'bar',
          path: `council/bar-proposals/${docId}.json`,
          body: proposalBody,
          provenance: cleanProv,
          cites: input.parentId ? [input.parentId] : undefined,
        },
      }
      const writeRes = await sessionWrite(db, [doc])
      if (writeRes.refused.length > 0) {
        return out({ ok: false, error: writeRes.refused.join('; '), docId }, true)
      }
      return out({
        ok: true,
        schemaVersion: SCHEMA_VERSION,
        decision: arbitration.decision,
        storedAsProposal: true,
        targetAccount: arbitration.creatorId,
        docId,
        written: writeRes.written,
        reason: arbitration.reason,
      })
    }

    const player = await db.player.findUnique({
      where: { id: arbitration.creatorId },
      select: { id: true },
    })
    if (!player) {
      return out(
        {
          ok: false,
          error: `target creatorId "${arbitration.creatorId}" does not exist in players table; seed or specify an existing account`,
        },
        true,
      )
    }

    if (input.id) {
      const existing = await db.customBar.findUnique({
        where: { id: input.id },
        select: { id: true, creatorId: true },
      })
      if (existing) {
        return out(
          {
            ok: false,
            error: `CustomBar "${input.id}" already exists (creatorId=${existing.creatorId}); use a new id or propose_bar_cross_link`,
          },
          true,
        )
      }
    }

    const laneFallback = who.via === 'oauth' ? agentOfSource(authorStamp(who)) : null
    const stamp = authorStamp(who, input.agent ?? input.provenance.authorStamp ?? input.provenance.author_stamp ?? laneFallback ?? undefined)
    const cleanProv = sanitizeProvenanceForStorage(input.provenance, input.visibility, stamp)
    if (agentPlayerId) (cleanProv as Record<string, unknown>).agentPlayerId = agentPlayerId
    const strandMetadata = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      authorStamp: stamp,
      provenance: cleanProv,
      ...(rollReceipts.length ? { rollReceipts } : {}),
    })

    const bar = await db.customBar.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        creatorId: arbitration.creatorId,
        title: input.title,
        description: input.description,
        type: input.type,
        reward: input.reward,
        visibility: input.visibility,
        status: 'active',
        moveType: input.moveType ?? null,
        allyshipDomain: input.allyshipDomain ?? null,
        gmFace: input.gmFace ?? null,
        hexagramId: input.hexagramId ?? null,
        storyMood: input.storyMood ?? null,
        campaignRef: input.campaignRef ?? null,
        parentId: input.parentId ?? null,
        inputs: input.inputs,
        completionEffects: input.completionEffects ?? null,
        strandMetadata,
        rootId: input.id ?? 'temp',
      },
      select: {
        id: true,
        creatorId: true,
        title: true,
        type: true,
        visibility: true,
        status: true,
        moveType: true,
        allyshipDomain: true,
        gmFace: true,
        hexagramId: true,
        campaignRef: true,
        rootId: true,
        createdAt: true,
      },
    })

    const finalRootId = bar.rootId === 'temp' ? bar.id : bar.rootId
    if (bar.rootId === 'temp') {
      await db.customBar.update({ where: { id: bar.id }, data: { rootId: bar.id } })
    }

    const edgeErrors: string[] = []
    if (rollReceipts.length) {
      try { await writeEdges(db, rollReceipts.map(id => ({ from: `bar:${bar.id}`, to: `record:${id}`, kind: 'cites' as const })), stamp) }
      catch (e) { edgeErrors.push(`roll receipts not linked in the graph: ${e instanceof Error ? e.message : String(e)}`) }
    }

    const colorlessVibulonId = await mintColorlessVibulon(db, {
      barId: bar.id,
      title: bar.title,
      ownerId: bar.creatorId,
      agent: input.agent,
      system: who.via === 'council-token',
    })

    return out({
      ok: true,
      schemaVersion: SCHEMA_VERSION,
      decision: arbitration.decision,
      bar: { ...bar, rootId: finalRootId, provenance: cleanProv },
      ...(rollReceipts.length ? { rollReceipts } : {}),
      ...(edgeErrors.length ? { edgeErrors } : {}),
      ...(colorlessVibulonId ? { colorlessVibulonId } : {}),
    })
  }

  if (name === 'propose_bar_cross_link') {
    const parsed = ProposeBarCrossLinkArgsSchema.safeParse(args)
    if (!parsed.success) {
      return out({ ok: false, error: 'propose_bar_cross_link validation failed', issues: parsed.error.issues }, true)
    }
    const input = parsed.data
    const stamp = authorStamp(who, input.provenance.authorStamp ?? input.provenance.author_stamp)
    const cleanProv = sanitizeProvenanceForStorage(input.provenance, 'campaign', stamp)
    const docId =
      input.docId ??
      `cross-link-${input.sourceBarId.slice(0, 32)}-${input.targetId.slice(0, 32)}`.replace(/[^A-Za-z0-9._-]/g, '-')
    const linkBody = JSON.stringify(
      {
        schemaVersion: SCHEMA_VERSION,
        sourceBarId: input.sourceBarId,
        targetScope: input.targetScope,
        targetId: input.targetId,
        linkKind: input.linkKind,
        note: input.note ?? null,
        proposedBy: stamp,
      },
      null,
      2,
    )

    const doc: SessionDoc = {
      collection: 'records',
      docId,
      mode: 'set',
      data: {
        kind: 'bar',
        path: `council/cross-links/${docId}.json`,
        body: linkBody,
        provenance: cleanProv,
        ...(input.linkKind === 'inherits' ? { inherits: [input.targetId] } : {}),
        ...(input.linkKind === 'cites' ? { cites: [input.targetId] } : {}),
        ...(input.linkKind === 'serves' ? { serves: [input.targetId] } : {}),
        ...(input.linkKind === 'shown_in' ? { shown_in: [input.targetId] } : {}),
      },
    }

    const writeRes = await sessionWrite(db, [doc])
    if (writeRes.refused.length > 0) {
      return out({ ok: false, error: writeRes.refused.join('; '), docId }, true)
    }

    return out({
      ok: true,
      schemaVersion: SCHEMA_VERSION,
      decision: 'proposed_cross_graph_link',
      docId,
      written: writeRes.written,
      same: writeRes.same,
      link: {
        sourceBarId: input.sourceBarId,
        targetScope: input.targetScope,
        targetId: input.targetId,
        linkKind: input.linkKind,
      },
    })
  }

  if (name === 'import_custom_bar') {
    const parsed = ImportCustomBarArgsSchema.safeParse(args)
    if (!parsed.success) {
      return out({ ok: false, error: 'import_custom_bar validation failed', issues: parsed.error.issues }, true)
    }
    const input = parsed.data
    const arbitration = arbitrateCustomBarWrite(who, input.targetAccount)
    const stamp = authorStamp(who, input.provenance.authorStamp ?? input.provenance.author_stamp)

    if (arbitration.decision !== 'direct_write') {
      const cleanProv = sanitizeProvenanceForStorage(input.provenance, input.visibility, stamp)
      const docId = `import-proposal-${input.sourceBarId.slice(0, 32)}-to-${arbitration.creatorId.slice(0, 32)}`
        .replace(/[^A-Za-z0-9._-]/g, '-')
      const proposalBody = JSON.stringify(
        {
          schemaVersion: SCHEMA_VERSION,
          proposalKind: 'bar_import_proposal',
          proposalStatus: 'pending',
          sourceBarId: input.sourceBarId,
          targetAccount: arbitration.creatorId,
          by: input.by ?? stamp,
          reason: input.reason,
        },
        null,
        2,
      )
      const writeRes = await sessionWrite(db, [
        {
          collection: 'records',
          docId,
          mode: 'set',
          data: {
            kind: 'bar',
            path: `council/bar-proposals/${docId}.json`,
            body: proposalBody,
            provenance: cleanProv,
            inherits: [input.sourceBarId],
          },
        },
      ])
      if (writeRes.refused.length > 0) {
        return out({ ok: false, error: writeRes.refused.join('; '), docId }, true)
      }
      return out({
        ok: true,
        schemaVersion: SCHEMA_VERSION,
        decision: arbitration.decision,
        storedAsProposal: true,
        targetAccount: arbitration.creatorId,
        docId,
        written: writeRes.written,
        reason: arbitration.reason,
      })
    }

    const targetAccount = arbitration.creatorId
    const sourceBar = await db.customBar.findUnique({
      where: { id: input.sourceBarId },
      select: {
        id: true,
        creatorId: true,
        title: true,
        description: true,
        type: true,
        reward: true,
        visibility: true,
        moveType: true,
        allyshipDomain: true,
        gmFace: true,
        hexagramId: true,
        campaignRef: true,
        rootId: true,
        shares: {
          where: { toUserId: targetAccount },
          select: { id: true },
        },
      },
    })
    if (!sourceBar) {
      return out({ ok: false, error: `sourceBar not found: ${input.sourceBarId}` }, true)
    }

    const hasExplicitShare = Array.isArray(sourceBar.shares) && sourceBar.shares.length > 0
    if (sourceBar.visibility === 'private' && sourceBar.creatorId !== targetAccount && !hasExplicitShare) {
      return out(
        {
          ok: false,
          decision: 'denied',
          sourceBarId: sourceBar.id,
          targetAccount,
          error: "godmode is denied importing or reading another account's private BAR without explicit share",
        },
        true,
      )
    }

    const targetPlayer = await db.player.findUnique({
      where: { id: targetAccount },
      select: { id: true },
    })
    if (!targetPlayer) {
      return out({ ok: false, error: `targetAccount player not found: ${targetAccount}` }, true)
    }

    if (input.id) {
      const existing = await db.customBar.findUnique({
        where: { id: input.id },
        select: { id: true },
      })
      if (existing) {
        return out({ ok: false, error: `CustomBar id already exists: ${input.id}` }, true)
      }
    }

    const effectiveVisibility = sourceBar.visibility === 'private' ? 'private' : input.visibility
    const cleanProv = sanitizeProvenanceForStorage(input.provenance, effectiveVisibility, stamp)
    const rootId = sourceBar.rootId ?? sourceBar.id
    const importRecord = {
      kind: 'ImportBar',
      sourceBarId: sourceBar.id,
      sourceAccount: sourceBar.creatorId,
      targetAccount,
      inheritsFrom: sourceBar.id,
      vibeulonsDuplicated: false,
      originalReward: sourceBar.reward,
      referenceReward: 0,
      reason: input.reason,
      by: input.by ?? stamp,
    }
    const strandMetadata = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      authorStamp: stamp,
      provenance: cleanProv,
      importMove: importRecord,
    })

    const refBar = await db.customBar.create({
      data: {
        ...(input.id ? { id: input.id } : {}),
        creatorId: targetAccount,
        title: sourceBar.title,
        description: sourceBar.description,
        type: sourceBar.type,
        reward: 0,
        visibility: effectiveVisibility,
        status: 'active',
        moveType: sourceBar.moveType,
        allyshipDomain: sourceBar.allyshipDomain,
        gmFace: sourceBar.gmFace,
        hexagramId: sourceBar.hexagramId,
        campaignRef: sourceBar.campaignRef,
        parentId: sourceBar.id,
        rootId,
        inputs: '[]',
        strandMetadata,
      },
      select: {
        id: true,
        creatorId: true,
        title: true,
        type: true,
        reward: true,
        visibility: true,
        parentId: true,
        rootId: true,
        createdAt: true,
      },
    })

    const edgeDocId = `import-${sourceBar.id.slice(0, 28)}-to-${refBar.id.slice(0, 28)}`
      .replace(/[^A-Za-z0-9._-]/g, '-')
    const writeRes = await sessionWrite(db, [
      {
        collection: 'records',
        docId: edgeDocId,
        mode: 'set',
        data: {
          kind: 'bar',
          path: `council/bar-imports/${edgeDocId}.json`,
          body: JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...importRecord, referenceBarId: refBar.id }, null, 2),
          provenance: cleanProv,
          inherits: [sourceBar.id],
        },
      },
    ])
    if (writeRes.refused.length > 0) {
      return out({ ok: false, error: writeRes.refused.join('; '), edgeDocId }, true)
    }

    return out({
      ok: true,
      schemaVersion: SCHEMA_VERSION,
      decision: 'imported_reference',
      inheritsFrom: sourceBar.id,
      vibeulonsDuplicated: false,
      originalReward: sourceBar.reward,
      edgeDocId,
      written: writeRes.written,
      referenceBar: { ...refBar, provenance: cleanProv },
    })
  }

  return null
}
