import { describe, expect, it, vi } from 'vitest'

const pushTicket = vi.fn()
vi.mock('../queue', () => ({ pushTicket: (...a: unknown[]) => pushTicket(...a) }))

import { fileShowUpTicket, isShowUpBar, showUpTicketKey } from '../show-up-ticket'

describe('Show Up BAR files its build ticket', () => {
  it('recognises the -show suffix and a move field, nothing else', () => {
    expect(isShowUpBar('rain-bell-first-ripe-quest-001-show', {})).toBe(true)
    expect(isShowUpBar('x-001', { move: 'Show Up' })).toBe(true)
    expect(isShowUpBar('rain-bell-first-ripe-quest-001-grow', { title: 'Strengthen the System' })).toBe(false)
  })

  it('files once per record through a stable source key', async () => {
    pushTicket.mockResolvedValue({ created: true, ticket: { id: 't1' } })
    const id = await fileShowUpTicket({} as never, 'a-show', { title: 'Build to Last' }, 'rain-bell-foundry-001')
    expect(id).toBe('t1')
    const draft = pushTicket.mock.calls[0][1]
    expect(draft.sourceKey).toBe(showUpTicketKey('a-show'))
    expect(draft.lanes).toEqual(['claude'])
    expect(draft.brief).toContain('/live/rain-bell-foundry-001/')
  })

  it('files nothing for a repeat or a non-Show Up record', async () => {
    pushTicket.mockClear()
    pushTicket.mockResolvedValue({ created: false, ticket: { id: 't1' } })
    expect(await fileShowUpTicket({} as never, 'a-show', {}, 'g')).toBeNull()
    expect(await fileShowUpTicket({} as never, 'a-grow', {}, 'g')).toBeNull()
    expect(pushTicket).toHaveBeenCalledTimes(1)
  })
})
