import { describe, expect, it } from 'vitest'
import { ticketFromChat } from '../ticket'
import { validateSave } from '@/lib/board/save'

const doc = { about: 'q-1', from: 'wendell', text: 'Why is this here?', savedAt: '2026-12-13T19:40:00.000Z' }

describe('chat ticket', () => {
  it('makes a Claude-lane ticket from his message, keyed by the message id', () => {
    const t = ticketFromChat('council', 'chat', 'q-1--abc', doc)
    expect(t?.lanes).toEqual(['claude'])
    expect(t?.sourceKey).toBe('council/chat/q-1--abc')
    expect(t?.brief).toContain('Why is this here?')
  })
  it('ignores a reply from claude and other collections', () => {
    expect(ticketFromChat('council', 'chat', 'q-1--abc', { ...doc, from: 'claude' })).toBeNull()
    expect(ticketFromChat('council', 'steps', 'q-1--abc', doc)).toBeNull()
  })
  it('validates a message: lives at <about>--<time>, needs text', () => {
    const ok = validateSave({ board: 'council', collection: 'chat', docId: 'q-1--abc', data: doc })
    expect(ok.ok).toBe(true)
    expect(validateSave({ board: 'council', collection: 'chat', docId: 'other--abc', data: doc }).ok).toBe(false)
    expect(validateSave({ board: 'council', collection: 'chat', docId: 'q-1--abc', data: { ...doc, text: ' ' } }).ok).toBe(false)
    expect(validateSave({ board: 'nonprofit', collection: 'chat', docId: 'q-1--abc', data: doc }).ok).toBe(false)
  })
})

describe('postChatTicket goal rule', () => {
  it('refuses a ticket with no goal and names the active goal ids', async () => {
    const { postChatTicket } = await import('../chat-ticket')
    const db = { lensGoal: { findMany: async () => [{ stableKey: 'career-y1' }, { stableKey: 'money-y1' }] } }
    const r = await postChatTicket(db as never, { title: 't', brief: 'b', ruling: 'r', source: 's' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('career-y1, money-y1')
  })
})
