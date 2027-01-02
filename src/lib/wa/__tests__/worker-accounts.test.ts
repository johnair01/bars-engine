/**
 * Named workers each hold one persistent character under test-admin, checked out by name (Wendell, 2027-01-02: "All
 * named workers need agent accounts underneath test admin that can get checked out and played").
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))

import { checkoutWorker, GENERIC_WORKER_START, WORKER_PARENT, workerEmail, workerKey, type WorkerAccount, type WorkerDeps } from '../worker-accounts'
import { isTestAccountEmail, namedTestAccount } from '../test-accounts'

function world() {
  const docs = new Map<string, WorkerAccount>()
  const players = new Map<string, string>() // email -> playerId
  let made = 0
  let reissued = 0
  const deps: WorkerDeps = {
    store: {
      read: async (k) => docs.get(k) ?? null,
      list: async () => [...docs.values()],
      save: async (d) => { docs.set(workerKey(d.worker), d) },
    },
    create: async ({ email }) => { made++; const id = `p${made}`; players.set(email, id); return { email, playerId: id, signInUrl: `link-${id}-new` } },
    reissue: async (email, playerId) => { reissued++; return players.get(email) === playerId ? { email, playerId, signInUrl: `link-${playerId}-${reissued}` } : null },
    playerIdOf: async (email) => players.get(email) ?? null,
    now: () => new Date('2027-01-02T18:00:00Z'),
  }
  return { deps, docs, players, count: () => ({ made, reissued }) }
}

describe('worker email', () => {
  it('is one wa-test address per name, whatever the case or spacing', () => {
    const e = workerEmail('Surveyor')
    expect(isTestAccountEmail(e)).toBe(true)
    expect(workerEmail('  surveyor ')).toBe(e)
    expect(workerEmail('Character  Creator')).toBe(workerEmail('character creator'))
    expect(workerEmail('Gardener')).not.toBe(e)
  })
  it('makes a named account whose invite token matches its email', () => {
    const a = namedTestAccount(workerEmail('Surveyor'), 'Surveyor')
    expect(a.name).toBe('Surveyor')
    expect(`${a.inviteToken}@test.invalid`).toBe(a.email)
    expect(() => namedTestAccount('someone@example.com', 'x')).toThrow()
  })
})

describe('checkout_worker', () => {
  it('makes the character once, from the generic worker start, under test-admin', async () => {
    const w = world()
    const first = await checkoutWorker('Surveyor', 'owner:o', w.deps)
    expect(first).toMatchObject({ ok: true, worker: 'Surveyor', created: true, parent: WORKER_PARENT, character: { start: GENERIC_WORKER_START, capacities: [] } })
    expect(w.count().made).toBe(1)
  })

  it('checks the same character out again instead of making a second one', async () => {
    const w = world()
    const first = await checkoutWorker('Surveyor', 'owner:o', w.deps)
    const again = await checkoutWorker('surveyor', 'owner:o', w.deps)
    if (!first.ok || !again.ok) throw new Error('checkout failed')
    expect(again.created).toBe(false)
    expect(again.playerId).toBe(first.playerId)
    expect(again.signInUrl).not.toBe(first.signInUrl)
    expect(w.count()).toEqual({ made: 1, reissued: 1 })
  })

  it('adopts an account whose record was lost, never duplicating it', async () => {
    const w = world()
    w.players.set(workerEmail('Gardener'), 'p-old')
    const r = await checkoutWorker('Gardener', 'owner:o', w.deps)
    expect(r).toMatchObject({ ok: true, created: false, playerId: 'p-old' })
    expect(w.count().made).toBe(0)
    expect(w.docs.get('gardener')?.playerId).toBe('p-old')
  })

  it('refuses, and makes nothing, when a recorded account no longer matches', async () => {
    const w = world()
    await checkoutWorker('Surveyor', 'owner:o', w.deps)
    w.players.set(workerEmail('Surveyor'), 'someone-else')
    const r = await checkoutWorker('Surveyor', 'owner:o', w.deps)
    expect(r.ok).toBe(false)
    expect(w.count().made).toBe(1)
  })

  it('refuses a name that is not a worker name', async () => {
    const w = world()
    for (const bad of ['', '  ', '1abc', 'a'.repeat(41), 'x@y']) expect((await checkoutWorker(bad, 'o', w.deps)).ok).toBe(false)
    expect(w.count().made).toBe(0)
  })
})
