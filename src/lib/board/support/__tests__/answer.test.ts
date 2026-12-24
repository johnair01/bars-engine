import { describe, expect, it } from 'vitest'
import { answerFor, type CardCtx } from '../answer'
import { askModel } from '../fallback'

const card: CardCtx = { id: 'q-1', q: 'Which tools?', next: 'Pick which tools carry a reward', why_you: 'Only you know what a patron gets.',
  missing: 'Your list of paid tools', recommended: 'A', options: [{ v: 'A', label: 'Only the hoe is paid', c: 'Claude signs the hoe.' }, { v: 'B', label: 'None', c: 'Nothing signed.' }],
  tickets: [{ id: 'cmx1', title: 'Sign the hoe', state: 'held', lane: 'claude', result: null }] }

describe('board customer service', () => {
  it('answers by fixed rules, the same every time', () => {
    for (const [q, intent] of [['Why is this on my board?', 'why'], ['what is the ticket status', 'status'], ['which do you recommend', 'recommend'],
      ['what are the options', 'options'], ['what is next', 'next'], ['how do I hold this', 'moves']] as const) {
      const a = answerFor(q, card), b = answerFor(q, card)
      expect(a?.intent).toBe(intent)
      expect(a).toEqual(b)
    }
  })
  it('reports a ticket from the store, and says so when there is none', () => {
    expect(answerFor('where is it', card)?.text).toContain('held, resting')
    expect(answerFor('status?', { ...card, tickets: [] })?.text).toContain('No ticket exists')
  })
  it('passes on what no rule matches and on an ask for Claude', () => {
    expect(answerFor('can the hoe glow green at night', card)).toBeNull()
    expect(answerFor('ask Claude why this is held', card)).toBeNull()
  })
  it('calls the low-cost model only with a key, and only with the card', async () => {
    expect(await askModel('hi', card, {} as NodeJS.ProcessEnv)).toBeNull()
    let body = ''
    const f = (async (_u: string, init: RequestInit) => { body = String(init.body); return { ok: true, json: async () => ({ choices: [{ message: { content: ' Short. ' } }] }) } }) as unknown as typeof fetch
    expect(await askModel('can the hoe glow', card, { DEEPSEEK_API_KEY: 'k' } as unknown as NodeJS.ProcessEnv, f)).toBe('Short.')
    expect(body).toContain('Only you know')
  })
})
