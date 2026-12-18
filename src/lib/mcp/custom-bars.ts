import 'server-only'

import { z } from 'zod'
import { db } from '@/lib/db'
import { authorStamp } from '@/lib/board/author'
import { agentOfSource } from '@/lib/board/award'
import { boardOwnerId } from '@/lib/board/owner'
import { sessionWrite, type SessionDoc } from '@/lib/board/session-write'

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
  /** The agent making this BAR (e.g. `claude/thread-name`). The server signs it into the author stamp, so a BAR made through the shared sign-in still says which agent made it. */
  agent: NonBlank.max(80).optional(),
  title: NonBlank.max(160),
  description: NonBlank.max(20000),
  type: BarTypeSchema.default('insight'),
  visibility: BarVisibilitySchema.default('public'),
  reward: z.number().int().min(0).max(100).default(1),
  moveType: BarMoveTypeSchema.optional(),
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
  status: z.enum(['active', 'draft', 'archived', 'agent_proposed', 'all']).default('active'),
  moveType: BarMoveTypeSchema.optional(),
  allyshipDomain: AllyshipDomainSchema.optional(),
  gmFace: GmFaceSchema.optional(),
  hexagramId: z.number().int().min(1).max(64).optional(),
  campaignRef: NonBlank.max(120).optional(),
  /** Only BARs whose server-signed author stamp names this agent. */
  agent: NonBlank.max(80).optional(),
  text: NonBlank.max(160).optional(),
  limit: z.number().int().min(1).max(100).default(25),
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

export type ArbitrationResult =
  | { decision: 'direct_write'; creatorId: string; reason: string }
  | { decision: 'proposed_cross_graph_link'; creatorId: string; reason: string }

/**
 * Enforce account-scoped BAR write arbitration (aligned with Skills/council-board-pydantic arbitrate_bar_write):
 * - OAuth callers write directly only into their own playerId; cross-account requests must propose a link.
 * - Council-token callers may seed into `test-admin` or `BOARD_OWNER_PLAYER_ID`, never silently into arbitrary player graphs.
 */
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

/**
 * Redact personal prose/somatic readings when `privacy_tier === 'structural_only'` on shared/public BARs.
 */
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
      'Validate and insert a CustomBar into the database with strict Pydantic-aligned provenance. OAuth tokens write to their own player account; council-token seeds test-admin or board owner; cross-account writes are refused in favor of propose_bar_cross_link.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'description', 'provenance'],
      properties: {
        id: { type: 'string' },
        creatorId: { type: 'string' },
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
] as const

const TOOL_NAMES = new Set<string>(CUSTOM_BAR_MCP_TOOLS.map((t) => t.name))

export async function callCustomBarMcpTool(
  name: string,
  args: Record<string, unknown>,
  who: McpPrincipal,
): Promise<ToolResult | null> {
  if (!TOOL_NAMES.has(name)) return null

  if (name === 'query_custom_bars') {
    const parsed = QueryCustomBarsArgsSchema.safeParse(args)
    if (!parsed.success) {
      return out({ ok: false, error: 'query_custom_bars validation failed', issues: parsed.error.issues }, true)
    }
    const q = parsed.data

    const accessFilter =
      who.via === 'oauth'
        ? { OR: [{ visibility: 'public' }, { creatorId: who.playerId }] }
        : q.creatorId
          ? { OR: [{ visibility: 'public' }, { creatorId: q.creatorId }] }
          : { visibility: { in: ['public', 'campaign'] } }

    const andFilters: Record<string, unknown>[] = [accessFilter]
    if (q.creatorId) andFilters.push({ creatorId: q.creatorId })
    if (q.type) andFilters.push({ type: q.type })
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
    const arbitration = arbitrateCustomBarWrite(who, input.creatorId)
    if (arbitration.decision !== 'direct_write') {
      return out(
        {
          ok: false,
          decision: arbitration.decision,
          creatorId: arbitration.creatorId,
          error: arbitration.reason,
        },
        true,
      )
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

    // No agent given: sign the lane the connector's host names (claude.ai -> claude, chatgpt.com -> chatgpt), so a BAR
    // made through the shared test-admin sign-in still names its lane and query_custom_bars { agent } finds it.
    const laneFallback = who.via === 'oauth' ? agentOfSource(authorStamp(who)) : null
    const stamp = authorStamp(who, input.agent ?? input.provenance.authorStamp ?? input.provenance.author_stamp ?? laneFallback ?? undefined)
    const cleanProv = sanitizeProvenanceForStorage(input.provenance, input.visibility, stamp)
    const strandMetadata = JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      authorStamp: stamp,
      provenance: cleanProv,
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

    return out({
      ok: true,
      schemaVersion: SCHEMA_VERSION,
      decision: arbitration.decision,
      bar: { ...bar, rootId: finalRootId, provenance: cleanProv },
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

  return null
}
