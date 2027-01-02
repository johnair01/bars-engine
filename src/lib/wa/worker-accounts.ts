/**
 * Worker accounts: one persistent player for each named worker, held under test-admin, that an agent checks out and
 * plays instead of making a fresh character every time.
 *
 * Wendell, 2027-01-02: "If they are an agent their character creation is different than external players but should
 * happen there; there should be an option to check out an existing player so we aren't just making infinite
 * characters. A generic worker character start that grows into the capacity we need. All named workers need agent
 * accounts underneath test admin that can get checked out and played."
 *
 * A worker's account is a disposable-kind wa-test account (so the sign-in link, recheckout and play_as_test_player all
 * work on it) whose email is derived from the worker's name, so one name always means one account. Its player is named
 * for the worker. The board store keeps one document per worker in collection `worker-accounts`: the email, the
 * player id, the parent account (test-admin) and the character start, which is the generic worker start with no
 * capacities yet. Checking out an existing worker reissues its link; it never makes a second player.
 */
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { TEST_EMAIL_DOMAIN, TEST_EMAIL_PREFIX } from '@/lib/wa/test-accounts'

export const WORKER_COLLECTION = 'worker-accounts'
export const WORKER_PARENT = 'test-admin'
export const GENERIC_WORKER_START = 'generic-worker'
const BOARD = 'council'

/** A worker's name as work_begin takes it: a word or a few, e.g. "Surveyor", "Character Creator". */
export const WORKER_NAME = /^[A-Za-z][A-Za-z0-9 '-]{0,39}$/

export const normalWorker = (name: string) => name.trim().replace(/\s+/g, ' ')
export const workerKey = (name: string) => normalWorker(name).toLowerCase()

/** One name, one email: the first twelve hex digits of the name's SHA-256. It still reads as a wa-test account. */
export function workerEmail(name: string): string {
  const hex = createHash('sha256').update(`worker:${workerKey(name)}`).digest('hex').slice(0, 12)
  return `${TEST_EMAIL_PREFIX}${hex}${TEST_EMAIL_DOMAIN}`
}

export type WorkerCharacter = { start: typeof GENERIC_WORKER_START; capacities: string[] }
export type WorkerAccount = {
  worker: string
  email: string
  playerId: string
  parent: typeof WORKER_PARENT
  character: WorkerCharacter
  createdAt: string
  createdBy: string
}

export type WorkerStore = {
  read: (key: string) => Promise<WorkerAccount | null>
  list: () => Promise<WorkerAccount[]>
  save: (doc: WorkerAccount, source: string) => Promise<void>
}

export const boardWorkerStore: WorkerStore = {
  async read(key) {
    const row = await db.boardSave.findFirst({
      where: { board: BOARD, collection: WORKER_COLLECTION, docId: key },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      select: { data: true },
    })
    return (row?.data as WorkerAccount | undefined) ?? null
  },
  async list() {
    // read-shape: bounded by one document per named worker; the council has far fewer than 100 workers.
    const rows = await db.boardSave.findMany({
      where: { board: BOARD, collection: WORKER_COLLECTION },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      distinct: ['docId'],
      take: 100,
      select: { data: true },
    })
    return rows.map((r) => r.data as WorkerAccount).sort((a, b) => a.worker.localeCompare(b.worker))
  },
  async save(doc, source) {
    await db.boardSave.create({ data: {
      board: BOARD, collection: WORKER_COLLECTION, docId: workerKey(doc.worker), data: doc as object, source,
      recordedAt: new Date(), record: 'worker account; not an answer',
    } })
  },
}

/** What checkout_worker borrows: making a new disposable player, reissuing an existing one's link, and finding one. */
export type WorkerDeps = {
  store: WorkerStore
  create: (account: { email: string; name: string }) => Promise<{ email: string; playerId: string; signInUrl: string }>
  reissue: (email: string, playerId: string) => Promise<{ email: string; playerId: string; signInUrl: string } | null>
  playerIdOf: (email: string) => Promise<string | null>
  now?: () => Date
}

export type WorkerCheckout =
  | { ok: true; worker: string; email: string; playerId: string; signInUrl: string; created: boolean; parent: string; character: WorkerCharacter; expiresInSeconds: 300 }
  | { ok: false; error: string }

/**
 * Check out a named worker's character. An existing worker's link is reissued; a worker with no account gets one,
 * from the generic worker start. An account found by the worker's email with no document (a lost write) is adopted,
 * never duplicated.
 */
export async function checkoutWorker(name: string, by: string, deps: WorkerDeps): Promise<WorkerCheckout> {
  const worker = normalWorker(name)
  if (!WORKER_NAME.test(worker)) return { ok: false, error: 'A worker is named with letters, digits, spaces, hyphens or apostrophes, up to 40 characters, e.g. "Surveyor".' }
  const email = workerEmail(worker)
  const held = await deps.store.read(workerKey(worker))
  const doneWith = (link: { email: string; playerId: string; signInUrl: string }, doc: WorkerAccount, created: boolean): WorkerCheckout =>
    ({ ok: true, worker: doc.worker, email: link.email, playerId: link.playerId, signInUrl: link.signInUrl, created, parent: doc.parent, character: doc.character, expiresInSeconds: 300 })

  if (held) {
    const link = await deps.reissue(held.email, held.playerId)
    if (!link) return { ok: false, error: `${held.worker}'s account no longer matches its record (player ${held.playerId}); no link was issued and no new player was made.` }
    return doneWith(link, held, false)
  }
  const doc = (playerId: string): WorkerAccount => ({
    worker, email, playerId, parent: WORKER_PARENT, character: { start: GENERIC_WORKER_START, capacities: [] },
    createdAt: (deps.now ?? (() => new Date()))().toISOString(), createdBy: by,
  })
  const found = await deps.playerIdOf(email)
  if (found) {
    const link = await deps.reissue(email, found)
    if (!link) return { ok: false, error: `An account for ${worker} exists (player ${found}) but could not be reissued; no new player was made.` }
    const d = doc(found)
    await deps.store.save(d, by)
    return doneWith(link, d, false)
  }
  const made = await deps.create({ email, name: worker })
  const d = doc(made.playerId)
  await deps.store.save(d, by)
  return doneWith(made, d, true)
}

/** The email of a worker's account, or null when the worker has none. play_as_test_player takes a worker by name. */
export async function workerAccountEmail(name: string, store: WorkerStore = boardWorkerStore): Promise<string | null> {
  const held = await store.read(workerKey(name))
  return held?.email ?? null
}
