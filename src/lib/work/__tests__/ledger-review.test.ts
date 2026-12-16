import { describe, expect, it, vi } from 'vitest'
import { postChatTicket } from '../chat-ticket'
import { steerTicket, unholdTicket } from '../queue'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('../queue', async importOriginal => ({
  ...await importOriginal<typeof import('../queue')>(), pushTicket: push,
}))

describe('ledger review', () => {
  const input = { title: 'Example', ruling: 'Review this', brief: 'Inspect evidence', source: 'test', lanes: ['claude'] }
  it('holds at insert, keys on the immutable record and ignores requested lanes', async () => {
    push.mockResolvedValue({ created: true, ticket: { id: 't', lane: 'chatgpt', state: 'held' } })
    await postChatTicket({} as never, { ...input, ledgerRecord: 'sample-001' })
    expect(push).toHaveBeenLastCalledWith({}, expect.objectContaining({
      state: 'held', sourceKey: 'ledger-review/sample-001', lanes: ['chatgpt'],
      basis: expect.objectContaining({ ledgerRecord: 'sample-001' }),
    }))
    await postChatTicket({} as never, { ...input, title: '[Ledger review] Example', brief: 'record:sample-001' })
    expect(push).toHaveBeenLastCalledWith({}, expect.objectContaining({ state: 'held', sourceKey: 'ledger-review/sample-001' }))
  })
  it('rejects malformed references', async () => {
    expect((await postChatTicket({} as never, { ...input, ledgerRecord: '../x' })).ok).toBe(false)
  })
  it('requires deliberate owner assignment even for older tagged holds', async () => {
    const row = { state: 'held', title: '[Ledger review] Example', sourceKey: 'chat/test' }
    const db = { workTicket: { findUnique: async () => row } } as never
    expect(await unholdTicket(db, 't')).toMatchObject({ status: 403 })
    for (const by of ['mcp', 'council'])
      expect(await steerTicket(db, 't', 'claude', by)).toMatchObject({ status: 403 })
  })
})
