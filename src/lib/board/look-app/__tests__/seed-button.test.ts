import { describe, expect, it } from 'vitest'
import { CARD_STACK_JS } from '../card-stack'
import { lookView } from '../view'

/** The card script run against a bare element: enough DOM to draw it and press its buttons. */
function deal(row: Record<string, unknown>) {
  const node = (): Record<string, unknown> => ({ style: {}, setAttribute() {}, appendChild() {}, remove() {}, focus() {}, querySelector: () => node(), querySelectorAll: () => [], children: [], offsetHeight: 0, scrollHeight: 0, clientHeight: 0, innerHTML: '' })
  const el = { ...node(), innerHTML: '', isConnected: false, contains: () => false, onclick: null as null | ((e: unknown) => Promise<void>) }
  const win: { cardMoves?: { mount: (...a: unknown[]) => unknown } } = {}
  new Function('window', 'document', 'addEventListener', 'innerWidth', 'matchMedia', CARD_STACK_JS)(win, { createElement: node }, () => {}, 390, () => ({ matches: false }))
  win.cardMoves!.mount(el, lookView('q', { kind: 'questions', q: 'Ship it?', options: [{ v: 'A', label: 'Yes' }], ...row } as never, null), { send: async () => ({ ok: true, line: '' }) })
  const press = (dataset: Record<string, string>) => el.onclick!({ target: { closest: () => ({ dataset }) } })
  return { el, press }
}

describe('the seed button on a card with no campaign', () => {
  it('opens the seed question', async () => {
    const { el, press } = deal({})
    await press({ mv: 'done' })
    if (!el.innerHTML.includes('data-seed')) for (let i = 0; i < 4 && el.innerHTML.includes('data-pick'); i++) await press({ pick: /data-pick="([^"]+)"/.exec(el.innerHTML)![1] })
    await press({ seed: '' })
    expect(el.innerHTML).toContain('Does it finish?')
  })
  it('is not offered where pressing it would drop the answer he picked', async () => {
    const { el, press } = deal({ cardKind: 'decide' })
    await press({ accept: '' })
    expect(el.innerHTML).toContain('No campaign found')
    expect(el.innerHTML).not.toContain('data-seed')
  })
})
