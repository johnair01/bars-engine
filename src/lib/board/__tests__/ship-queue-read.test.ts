import { describe, expect, it } from 'vitest'
import { countQueue, readEntries } from '../ship-queue-read'

const answer = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body }) as Response
const ID = 'cmy4ssjgq0uze9o99u24b3qh0'

describe('ship queue read', () => {
  it('reads unsigned when the token is refused', async () => {
    const fetcher = (async (url: string, init: { headers: Record<string, string> }) => init.headers.Authorization ? answer(401, {})
      : answer(200, String(url).includes('/issues?') ? [{ number: 1, pull_request: {} }, { number: 2 }] : { mergeable_state: 'clean', body: `Ticket: ${ID}` })) as unknown as typeof fetch
    expect(await readEntries('bad', fetcher)).toEqual([{ draft: false, mergeable: 'clean', tickets: [ID] }])
  })

  it('throws when GitHub cannot be read, so an unread queue is never empty', async () => {
    await expect(readEntries(undefined, (async () => answer(403, {})) as unknown as typeof fetch)).rejects.toThrow('GitHub answered 403')
  })

  it('counts only a clean, non-draft change whose ticket serves a goal', async () => {
    const e = { draft: false, mergeable: 'clean', tickets: [ID] }
    const got = await countQueue([e, { ...e, draft: true }, { ...e, mergeable: 'dirty' }, { ...e, mergeable: 'unknown' }, { ...e, tickets: [] }], async () => new Set([ID]))
    expect(got).toEqual({ counted: 1, unsure: 1, waiting: 3 })
  })
})
