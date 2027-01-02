/**
 * Sign-in for the Council Board's MCP server (/api/mcp), so claude.ai can add it as a custom connector.
 *
 * claude.ai connectors sign in with OAuth 2.1: the client finds the server's metadata from the 401 (RFC 9728), registers
 * itself (a client-ID metadata document, or dynamic registration, RFC 7591), sends the person to an authorize page, and
 * trades a code plus a PKCE verifier (S256) for a token. This module holds the parts that need no database:
 *
 * - a client_id from dynamic registration is a signed token carrying the client's redirect URIs, so nothing is stored;
 * - an authorization code is a signed token that carries the PKCE challenge, the redirect URI and the person, and
 *   lives 60 seconds;
 * - an access token is a signed token that names its audience (the MCP endpoint) and lives one hour; a refresh token
 *   lives 30 days.
 *
 * Commons first. Libraries considered and not added: `jose` and `oauth4webapi` (sound, but a new dependency for one
 * HS256 signature, which `src/lib/wa/jwt.ts` already does and tests), `@modelcontextprotocol/sdk` auth handlers (an
 * Express-shaped server with a stateful provider interface, wrong for serverless), `oidc-provider` and `node-oidc-provider`
 * (a whole provider with its own adapter store), and Auth.js (the app signs in with its own cookie). The signing helper
 * and the PKCE check come from `src/lib/wa/jwt.ts`.
 *
 * The council bearer token still works for agents; see `src/app/api/mcp/route.ts`.
 */
import { createHmac } from 'node:crypto'
import { signJwt, verifyJwt, verifyPkce, type JwtPayload } from '@/lib/wa/jwt'
import { roleSendsFeedback } from '@/lib/council/roles'

export const ACCESS_TTL_SECONDS = 60 * 60
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60
export const CODE_TTL_SECONDS = 60
export const REQUEST_TTL_SECONDS = 10 * 60
export const SCOPE = 'council'
/** Read-only grant: the board's read tools, skills and resources, and nothing that writes. */
export const SCOPE_READ = 'council:read'
/**
 * A newcomer's grant (NPG-3, Wendell 2026-12-18): someone with no Council invite who is not an admin connects with this and
 * reaches only NEWCOMER_TOOLS. After orientation they become a player and read the tickets scoped to their own
 * campaigns (NPG-5, Wendell 2026-12-18); the scope name `player` is kept for that. Writing to the board stays
 * admin-granted until he rules how play earns it.
 */
export const SCOPE_NEWCOMER = 'newcomer'
export const SCOPES_SUPPORTED = [SCOPE, SCOPE_READ, SCOPE_NEWCOMER]
export type Grant = typeof SCOPE | typeof SCOPE_READ | typeof SCOPE_NEWCOMER

const askedScopes = (scope: string | undefined | null) => (scope ?? '').split(/\s+/).filter(Boolean)

/** What an admin's request may be granted: `read` only when it asks for council:read alone; otherwise the admin may choose either. */
export function grantsOffered(scope: string | undefined | null): 'read' | 'both' {
  const asked = askedScopes(scope)
  if (asked.length > 0 && asked.every((x) => x === SCOPE_READ)) return 'read'
  return 'both'
}

/**
 * What a newcomer who is not an admin may be granted: `newcomer`, when the request asks for no scope or names `newcomer`
 * among its scopes (a client that asks for every scope the metadata lists is given the narrower grant, and the token
 * answer says so, RFC 6749 section 3.3). A request that asks only for council or council:read is refused: null.
 */
export function newcomerGrantFor(scope: string | undefined | null): typeof SCOPE_NEWCOMER | null {
  const asked = askedScopes(scope)
  return asked.length === 0 || asked.includes(SCOPE_NEWCOMER) ? SCOPE_NEWCOMER : null
}

/**
 * Tools a council:read token may call. A deny-by-default list kept here, not read from each tool's readOnlyHint, so a
 * hint added to a writing tool cannot open it. A test keeps this list and the tools' hints in step.
 */
export const READ_ONLY_TOOLS: readonly string[] = [
  'search_research', 'list_research_references', 'read_research_model', 'read_rows', 'find_records', 'read_picture', 'list_pictures', 'list_tickets', 'worker_health', 'capability_view', 'pipeline_status', 'read_answers', 'pipeline_next',
  'loop_checks', 'asset_brief', 'check_visible', 'asset_verify', 'list_open', 'canon_lookup', 'ontology_profile',
  'mechanic_eval', 'faces_lens', 'shaman_intake', 'read_live_file', 'list_live_files', 'read_kit_file', 'list_kit_files', 'list_books', 'book_quests', 'book_manifest', 'book_read',
  'whoami', 'resolve_reference', 'show_look', 'deal_deck', 'decision_queue', 'get_bar_cultivation_contract', 'list_applicable_bar_moves', 'get_cultivation_fixture', 'list_sprite_parts',
  'read_sprite_part', 'compose_sprite', 'ticket_check', 'inheritance_check', 'read_ticket', 'graph_neighbors', 'graph_subgraph', 'bar_alignment', 'frontier', 'whats_next', 'bar_charge_dry_run',
  'look_record_dry_run', 'extract_aesthetic_bar',
  'greybox_audit', 'greybox_insert', 'greybox_recognize', 'greybox_transform', 'foundry_file_read', 'list_assets', 'resolve_asset', 'blockbench_check', 'ledger_visitor_view',
  'lane_availability', 'chatgpt_context', 'claude_team_context', 'gemini_context', 'practice_check',
  'ledger_catalog', 'ledger_state',
  'query_custom_bars',
  'play_read',
  'list_bars', 'search_bars', 'get_bar',
  'next_move', 'loop_status', 'loop_velocity', 'oracle_route',
  'orientation_status', 'computer_status',
]
/**
 * Tools a `newcomer` token may call: deny by default, and none of the board's read tools until orientation unlocks them.
 * create_custom_bar writes to the caller's own account only and takes no `agent` (src/lib/mcp/custom-bars.ts).
 * log_move is not here: it writes to any ticket named by id, posts the owner a card and answers the ticket's title, and
 * a newcomer has no ticket of their own yet. log_move can come back with NPG-6, held to the newcomer's own orientation ticket.
 * orientation_status reads the newcomer's own steps and orientation_walk records their own walk (src/lib/orientation/checks.ts).
 */
export const NEWCOMER_TOOLS: readonly string[] = ['whoami', 'create_custom_bar', 'orientation_status', 'orientation_walk', 'computer_status']
/**
 * Tools the Commons computer opens to a newcomer whose orientation is finished (src/lib/computer/commons-computer.ts).
 * Wendell, 2027-01-02: "Open the computer to all qualified characters and have a quest/campaign that qualifies
 * characters to use it." The orientation is that quest; computer_status, open to every newcomer, says what is left.
 */
export const COMPUTER_TOOLS: readonly string[] = ['computer_status', 'mark_weed']
/**
 * Tools a world steward may call besides their grant's own (Wendell, 2026-12-29: "she's the steward of this world and so
 * she should be able to plant and tend", by "adding to the live store"). They open only for a person named in a
 * world-stewards grant (src/lib/live/world-stewards.ts), and stewardRefusal holds every call to paths under that world.
 * No board read, no other world, no kit, no ticket, no global admin tool. steward_world is local to the granted world.
 */
export const STEWARD_TOOLS: readonly string[] = ['list_live_files', 'read_live_file', 'put_live_files', 'revert_live_file', 'remove_live_file', 'steward_world']

export const toolAllowedFor = (scope: string, tool: string): boolean => {
  if (scope === SCOPE) return true
  if (scope === SCOPE_NEWCOMER) return NEWCOMER_TOOLS.includes(tool)
  return READ_ONLY_TOOLS.includes(tool)
}

/**
 * The safe read list for invited members. It is a deny-by-default list of its own, smaller than READ_ONLY_TOOLS:
 * private references, owner downloads, live files, kits and local research files are not on it, nor are the pipeline and
 * round tools, which read the owner's strands of work and name no campaign. A tool added here that answers board rows must
 * hold them to the member's campaigns (src/lib/board/member-scope.ts).
 */
export const MEMBER_READ_TOOLS: readonly string[] = [
  'whoami', 'read_rows', 'read_picture', 'list_pictures', 'resolve_reference', 'show_look',
  'list_tickets', 'read_ticket', 'ticket_check', 'list_open', 'worker_health', 'lane_availability',
  'check_visible',
  'canon_lookup', 'ontology_profile', 'mechanic_eval', 'faces_lens', 'shaman_intake',
  'list_books', 'book_quests', 'book_manifest', 'book_read',
]
/** The one tool that writes for an invited member, for the roles that may send feedback. Its note arrives held. */
export const MEMBER_FEEDBACK_TOOL = 'post_feedback'
export const memberToolAllowed = (tool: string, role?: string): boolean =>
  MEMBER_READ_TOOLS.includes(tool) || (tool === MEMBER_FEEDBACK_TOOL && roleSendsFeedback(role))

/** The public origin. Fixed by environment so the token's audience does not move with the request's Host header. */
export function publicOrigin(): string {
  const raw = process.env.BARS_PUBLIC_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://bars-engine.vercel.app'
  return raw.replace(/\/+$/, '')
}

/** The MCP endpoint's URL: the audience every access token must name. */
export const resourceUrl = () => `${publicOrigin()}/api/mcp`
export const resourceMetadataUrl = () => `${publicOrigin()}/.well-known/oauth-protected-resource/api/mcp`

/**
 * One signing key for this sign-in, derived from a secret the deployment already holds so no new setting is needed;
 * MCP_OAUTH_SECRET overrides it. The derivation keeps a token from this module from verifying anywhere else.
 */
function signingKey(): string {
  const base = process.env.MCP_OAUTH_SECRET || process.env.COUNCIL_MENU_TOKEN || ''
  if (!base) return ''
  return createHmac('sha256', base).update('bars-engine mcp-oauth v1').digest('base64url')
}

export const oauthConfigured = () => signingKey() !== ''

const now = () => Math.floor(Date.now() / 1000)

function issue(typ: string, claims: JwtPayload, ttl: number, audience: string): string {
  const iat = now()
  return signJwt({ ...claims, typ, iss: publicOrigin(), aud: audience, iat, exp: iat + ttl }, signingKey())
}

function read(token: string, typ: string, audience: string): JwtPayload | null {
  if (!signingKey()) return null
  const result = verifyJwt(token, signingKey(), { issuer: publicOrigin(), audience, clockToleranceSeconds: 0 })
  if (!result.ok || result.payload.typ !== typ) return null
  return result.payload
}

// ---- redirect URIs and clients -------------------------------------------------------------------------------------

/** https, or http to the loopback for a local client such as Claude Code. No fragments. */
export function redirectUriAllowed(uri: string): boolean {
  try {
    const u = new URL(uri)
    if (u.hash) return false
    if (u.protocol === 'https:') return true
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')
  } catch {
    return false
  }
}

export type Client = { clientId: string; name: string; redirectUris: string[] }

/** Dynamic registration (RFC 7591): the answer's client_id is a signed token that holds what was registered. */
export function registerClient(meta: unknown): { ok: true; body: Record<string, unknown> } | { ok: false; error: string } {
  const m = meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : {}
  const uris = Array.isArray(m.redirect_uris) ? m.redirect_uris.filter((u): u is string => typeof u === 'string') : []
  if (uris.length === 0 || uris.length > 10) return { ok: false, error: 'redirect_uris: one to ten URIs' }
  if (!uris.every(redirectUriAllowed)) return { ok: false, error: 'redirect_uris: https, or http to localhost' }
  const name = typeof m.client_name === 'string' && m.client_name.trim() ? m.client_name.trim().slice(0, 80) : 'An MCP client'
  const issuedAt = now()
  const clientId = signJwt(
    { typ: 'client', iss: publicOrigin(), aud: publicOrigin(), name, redirect_uris: uris, iat: issuedAt },
    signingKey(),
  )
  return {
    ok: true,
    body: {
      client_id: clientId,
      client_id_issued_at: issuedAt,
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPES_SUPPORTED.join(' '),
    },
  }
}

/** A hostname that is not a public name: loopback, a private range, or a bare label. */
function privateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '')
  if (!h.includes('.') && !h.includes(':')) return true
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true
  if (h.includes(':')) return true
  const p = h.split('.').map(Number)
  if (p.length === 4 && p.every((n) => Number.isInteger(n) && n >= 0 && n < 256)) {
    return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168)
  }
  return false
}

/**
 * This server's token endpoint takes public clients only (`none`, PKCE S256). A metadata document may still name other
 * methods: ChatGPT's lists `none` and `private_key_jwt` and keeps `private_key_jwt` as the legacy singular preference.
 * The client picks from the intersection of its own list and ours, so a document is acceptable when it can use `none`.
 * The plural list governs when present; the singular field is read only when there is no plural list.
 */
function publicClientAllowed(doc: Record<string, unknown>): boolean {
  const plural = doc.token_endpoint_auth_methods_supported
  if (plural !== undefined) return Array.isArray(plural) && plural.includes('none')
  const single = doc.token_endpoint_auth_method
  return single === undefined || single === null || single === '' || single === 'none'
}

/**
 * Find a client from its client_id: either a client-ID metadata document (the id is an https URL whose JSON names that
 * same URL and its redirect URIs) or an id this server issued by registration.
 */
export async function resolveClient(clientId: string, fetcher: typeof fetch = fetch): Promise<Client | null> {
  if (!clientId) return null
  if (clientId.startsWith('https://')) {
    let url: URL
    try { url = new URL(clientId) } catch { return null }
    if (url.hash || url.username || url.password || url.port || url.pathname === '/' || privateHost(url.hostname)) return null
    try {
      const res = await fetcher(clientId, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      })
      if (!res.ok) return null
      const text = await res.text()
      if (text.length > 20_000) return null
      const doc = JSON.parse(text) as Record<string, unknown>
      const uris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.filter((u): u is string => typeof u === 'string') : []
      if (doc.client_id !== clientId || uris.length === 0 || !uris.every(redirectUriAllowed)) return null
      if (!publicClientAllowed(doc)) return null
      const name = typeof doc.client_name === 'string' && doc.client_name.trim() ? doc.client_name.trim().slice(0, 80) : url.hostname
      return { clientId, name, redirectUris: uris }
    } catch {
      return null
    }
  }
  const p = read(clientId, 'client', publicOrigin())
  if (!p || !Array.isArray(p.redirect_uris)) return null
  return { clientId, name: String(p.name ?? 'An MCP client'), redirectUris: p.redirect_uris as string[] }
}

// ---- the authorize request, the code, the tokens -------------------------------------------------------------------

export type AuthRequest = {
  clientId: string
  redirectUri: string
  codeChallenge: string
  state?: string
  resource?: string
  /** The grants the consent page may offer, fixed when the page is drawn and signed into the form. */
  offered?: 'read' | 'both' | 'newcomer'
}

/** A request the consent form carries from page to POST. Bound to the person looking at it, so a stolen form is useless. */
export function signRequest(req: AuthRequest, playerId: string): string {
  return issue('req', { ...req, sub: playerId }, REQUEST_TTL_SECONDS, publicOrigin())
}

export function readRequest(token: string, playerId: string): AuthRequest | null {
  const p = read(token, 'req', publicOrigin())
  if (!p || p.sub !== playerId) return null
  return {
    clientId: String(p.clientId), redirectUri: String(p.redirectUri), codeChallenge: String(p.codeChallenge),
    state: typeof p.state === 'string' ? p.state : undefined,
    resource: typeof p.resource === 'string' ? p.resource : undefined,
    offered: p.offered === 'read' || p.offered === 'newcomer' ? p.offered : 'both',
  }
}

export function createCode(req: AuthRequest, playerId: string, grant: Grant = SCOPE): string {
  return issue('code', { sub: playerId, cid: req.clientId, ru: req.redirectUri, cc: req.codeChallenge, scope: grant }, CODE_TTL_SECONDS, publicOrigin())
}

export type TokenSet = { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }

function tokens(playerId: string, clientId: string, grant: Grant): TokenSet {
  return {
    access_token: issue('at', { sub: playerId, cid: clientId, scope: grant }, ACCESS_TTL_SECONDS, resourceUrl()),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_SECONDS,
    refresh_token: issue('rt', { sub: playerId, cid: clientId, scope: grant }, REFRESH_TTL_SECONDS, publicOrigin()),
    scope: grant,
  }
}

/** A token's grant. A token with no scope claim, or one this module does not know, is read-only. */
const grantOf = (p: JwtPayload): Grant => (p.scope === SCOPE || p.scope === SCOPE_NEWCOMER ? p.scope : SCOPE_READ)

export type Exchange = { ok: true; tokens: TokenSet; playerId: string } | { ok: false; error: string; description: string }

export function exchangeCode(code: string, verifier: string, clientId: string, redirectUri: string): Exchange {
  const p = read(code, 'code', publicOrigin())
  if (!p) return { ok: false, error: 'invalid_grant', description: 'the code is wrong or has expired' }
  if (p.cid !== clientId || p.ru !== redirectUri) return { ok: false, error: 'invalid_grant', description: 'client_id or redirect_uri differs from the request' }
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier) || !verifyPkce(verifier, String(p.cc)))
    return { ok: false, error: 'invalid_grant', description: 'code_verifier does not match the code_challenge' }
  const playerId = String(p.sub)
  return { ok: true, tokens: tokens(playerId, clientId, grantOf(p)), playerId }
}

export function exchangeRefresh(refresh: string, clientId: string): Exchange {
  const p = read(refresh, 'rt', publicOrigin())
  if (!p || p.cid !== clientId) return { ok: false, error: 'invalid_grant', description: 'the refresh token is wrong or has expired' }
  const playerId = String(p.sub)
  return { ok: true, tokens: tokens(playerId, clientId, grantOf(p)), playerId }
}

/** The person an access token names, or null. The audience must be this MCP endpoint (RFC 8707). */
export function verifyAccessToken(token: string): { playerId: string; clientId: string; scope: Grant } | null {
  const p = read(token, 'at', resourceUrl())
  return p && typeof p.sub === 'string' ? { playerId: p.sub, clientId: String(p.cid ?? ''), scope: grantOf(p) } : null
}

export function pkceChallengeValid(challenge: string): boolean {
  return /^[A-Za-z0-9\-_]{43}$/.test(challenge)
}
