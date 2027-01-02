/** Narrow owner-only bridge from Council OAuth to an ordinary disposable browser player. */
import type { Principal } from '@/lib/mcp/council-route-core-a'
import { boardOwnerId } from '@/lib/board/owner'
import { WA_ADMIN_API_TOKEN, WA_ADMIN_API_URL } from '@/lib/wa/config'
import { isTestAccountEmail } from '@/lib/wa/test-accounts'
import { createDisposableTestPlayer, deleteDisposableTestPlayer, disposablePlayerId, reissueDisposableTestPlayer } from '@/lib/wa/test-account-checkout'
import { namedTestAccount } from '@/lib/wa/test-accounts'
import { boardWorkerStore, checkoutWorker, workerAccountEmail, type WorkerStore } from '@/lib/wa/worker-accounts'
import type { ToolResult } from '@/lib/mcp/council-route-core-a'

export const TEST_PLAYER_CHECKOUT_TOOL = {
  name: 'checkout_test_player',
  title: 'Check out a disposable test player',
  description: 'Create one fresh wa-test account for actual browser play. Only the full-scope Board owner OAuth grant may call this. Open the returned one-use sign-in link in a fresh browser, then prove the player identity in that session before claiming play. The link expires in five minutes; do not post it to a Board record.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
}

export const TEST_PLAYER_RECHECKOUT_TOOL = {
  name: 'recheckout_test_player',
  title: 'Recheck out a retained disposable test player',
  description: 'Issue a new five-minute one-use browser sign-in link for the exact existing disposable actor. Board owner full-scope OAuth only. Requires the retained checkout email and playerId, refuses mismatches and non-disposable accounts, and rotates the previous link. Does not create a new actor or modify play state. Open in a fresh browser and confirm the same playerId via the checkout endpoint; do not store the link in records.',
  inputSchema: { type: 'object', properties: { email: { type: 'string' }, playerId: { type: 'string' } }, required: ['email', 'playerId'], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
}

export const TEST_PLAYER_RELEASE_TOOL = {
  name: 'release_test_player',
  title: 'Release a disposable test player',
  description: 'Delete only the specified wa-test account after play evidence is saved. Owner OAuth only. If game rows still reference it, refuse and retain the actor for deliberate cleanup.',
  inputSchema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
}

export const TEST_PLAYER_PLAY_TOOL = {
  name: 'play_as_test_player',
  title: 'Call a board tool as a test player',
  description: 'Owner OAuth only: call one board tool as a checked-out wa-test player, under the newcomer grant, with no browser. Name the player by email, or a named worker by worker.',
  inputSchema: { type: 'object', properties: { email: { type: 'string' }, worker: { type: 'string', description: 'A named worker whose account checkout_worker made, in place of email.' }, tool: { type: 'string' }, args: { type: 'object' } }, required: ['tool'], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
}

export const WORKER_CHECKOUT_TOOL = {
  name: 'checkout_worker',
  title: "Check out a named worker's character",
  description: "Owner OAuth only. Check out the persistent character of one named worker (e.g. Surveyor), held under test-admin. An existing worker's account is reissued a five-minute one-use sign-in link; a worker with no account gets one, from the generic worker start. One name is always one account, so this never makes a second character for a worker. Leave worker out to list the worker accounts. Do not post the link to a Board record.",
  inputSchema: { type: 'object', properties: { worker: { type: 'string', description: 'The worker\'s name, as work_begin takes it.' } }, additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
}

const OWNER_TEST_TOOLS = new Set([WORKER_CHECKOUT_TOOL.name, TEST_PLAYER_CHECKOUT_TOOL.name, TEST_PLAYER_RECHECKOUT_TOOL.name, TEST_PLAYER_RELEASE_TOOL.name, TEST_PLAYER_PLAY_TOOL.name])

/** What the route lends play_as_test_player: the newcomer principal of a player, the grant check, and the call itself. */
export interface PlayDeps {
  newcomerOf: (playerId: string) => Promise<Principal>
  allowed: (who: Principal, tool: string) => boolean
  run: (tool: string, args: Record<string, unknown>, who: Principal) => Promise<ToolResult>
  /** A named worker's account email; the board store's unless a test lends one. */
  workerEmail?: (worker: string) => Promise<string | null>
}

const answerOf = (r: ToolResult): unknown => {
  const first = r.content[0]
  const raw = first && first.type === 'text' ? first.text : ''
  try { return JSON.parse(raw) } catch { return raw }
}

/**
 * The owner's agent calls one tool as a disposable player. The call meets the grant a newcomer's own connection
 * would, so what it answers is what a newcomer sees: a tool the newcomer grant does not reach is refused and not run.
 */
export async function playAsTestPlayer(who: Principal, args: Record<string, unknown>, deps: PlayDeps) {
  if (!mayCheckoutTestPlayer(who)) return { ok: false as const, error: 'Only the Board owner OAuth grant may play as a test player.' }
  const byWorker = typeof args.worker === 'string' && args.worker.trim() ? args.worker.trim() : ''
  if (byWorker && typeof args.email === 'string') return { ok: false as const, error: 'Name the player by email or by worker, not both.' }
  const email = byWorker ? ((await (deps.workerEmail ?? workerAccountEmail)(byWorker)) ?? '') : typeof args.email === 'string' ? args.email.trim().toLowerCase() : ''
  if (byWorker && !email) return { ok: false as const, error: `${byWorker} has no worker account yet; check it out with checkout_worker first.` }
  const tool = typeof args.tool === 'string' ? args.tool.trim() : ''
  if (!isTestAccountEmail(email)) return { ok: false as const, error: 'Only a wa-test account can be played as.' }
  if (!tool) return { ok: false as const, error: 'play_as_test_player needs tool, e.g. orientation_status.' }
  if (OWNER_TEST_TOOLS.has(tool)) return { ok: false as const, error: `A test player cannot call ${tool}.` }
  const toolArgs = args.args && typeof args.args === 'object' && !Array.isArray(args.args) ? args.args as Record<string, unknown> : {}
  const playerId = await disposablePlayerId(email)
  if (!playerId) return { ok: false as const, error: 'Test player not found; check one out first.' }
  const as = await deps.newcomerOf(playerId)
  if (!deps.allowed(as, tool)) {
    return { ok: true as const, as: playerId, tool, refused: true, answer: `${tool} is not open to a newcomer connection.` }
  }
  const r = await deps.run(tool, toolArgs, as)
  return { ok: true as const, as: playerId, tool, refused: false, isError: !!r.isError, answer: answerOf(r) }
}

export function mayCheckoutTestPlayer(who: Principal): boolean {
  const owner = boardOwnerId()
  return !!owner && who.via === 'oauth' && who.scope === 'council' && who.access === 'admin' && who.playerId === owner
}

/**
 * Someone who lives in the game: a character (an agent player) or a checked-out test player. They are always signed in,
 * because they have no outside of the game to sign in from (Wendell, 2027-01-02: "Our characters are always signed in
 * (conceptuslly) because they live in the game"). A real person's player is never one.
 */
export function livesInTheGame(p: { creatorType: string | null; contactType: string | null; contactValue: string | null } | null): boolean {
  if (!p) return false
  if (p.contactType === 'agent') return p.creatorType === 'agent'
  return p.contactType === 'email' && isTestAccountEmail(p.contactValue ?? '')
}

/** The Board owner's admin grant acts as a character or a test player; for a real person, only their own sign-in does. */
export async function ownerActsAs(
  who: Principal, playerId: string,
  read: (id: string) => Promise<Parameters<typeof livesInTheGame>[0]>,
): Promise<boolean> {
  return mayCheckoutTestPlayer(who) && livesInTheGame(await read(playerId))
}

export async function checkoutTestPlayer(who: Principal) {
  if (!mayCheckoutTestPlayer(who)) return { ok: false as const, error: 'Only the Board owner OAuth grant may check out a test player.' }
  if (!WA_ADMIN_API_TOKEN) return { ok: false as const, error: 'WA test account sign-in is not configured.' }
  const { email, playerId, signInUrl } = await createDisposableTestPlayer(WA_ADMIN_API_URL)
  return { ok: true as const, email, playerId, signInUrl, expiresInSeconds: 300 }
}

export async function recheckoutTestPlayer(who: Principal, email: string, playerId: string) {
  if (!mayCheckoutTestPlayer(who) || who.via !== 'oauth') return { ok: false as const, error: 'Only the Board owner OAuth grant may recheck out a test player.' }
  if (!WA_ADMIN_API_TOKEN) return { ok: false as const, error: 'WA test account sign-in is not configured.' }
  const target = email.trim().toLowerCase()
  if (!isTestAccountEmail(target) || !playerId || playerId === who.playerId) return { ok: false as const, error: 'A retained disposable email and its exact player ID are required.' }
  const result = await reissueDisposableTestPlayer(WA_ADMIN_API_URL, target, playerId, who.playerId)
  if (!result) return { ok: false as const, error: 'Retained disposable identity not found or changed; no link was issued.' }
  return { ok: true as const, email: result.email, playerId: result.playerId, signInUrl: result.signInUrl, expiresInSeconds: 300 }
}

export async function releaseTestPlayer(who: Principal, email: string) {
  if (!mayCheckoutTestPlayer(who)) return { ok: false as const, error: 'Only the Board owner OAuth grant may release a test player.' }
  if (!isTestAccountEmail(email)) return { ok: false as const, error: 'Only a wa-test account can be released.' }
  try {
    const result = await deleteDisposableTestPlayer(email)
    return { ok: result === 'deleted', email, result }
  } catch {
    return { ok: false as const, email, error: 'Test player owns rows the release route cannot remove; retain the actor for deliberate cleanup.' }
  }
}

/** The Board owner checks out a named worker's one persistent character, or lists the worker accounts. */
export async function checkoutWorkerTool(who: Principal, args: Record<string, unknown>, store: WorkerStore = boardWorkerStore) {
  if (!mayCheckoutTestPlayer(who) || who.via !== 'oauth') return { ok: false as const, error: "Only the Board owner OAuth grant may check out a worker's character." }
  const worker = typeof args.worker === 'string' ? args.worker : ''
  if (!worker.trim()) {
    const accounts = await store.list()
    return { ok: true as const, workers: accounts.map((a) => ({ worker: a.worker, email: a.email, playerId: a.playerId, parent: a.parent, character: a.character })) }
  }
  if (!WA_ADMIN_API_TOKEN) return { ok: false as const, error: 'WA test account sign-in is not configured.' }
  const owner = who.playerId
  return checkoutWorker(worker, `owner:${owner}`, {
    store,
    create: async ({ email, name }) => createDisposableTestPlayer(WA_ADMIN_API_URL, namedTestAccount(email, name)),
    reissue: (email, playerId) => reissueDisposableTestPlayer(WA_ADMIN_API_URL, email, playerId, owner),
    playerIdOf: disposablePlayerId,
  })
}
