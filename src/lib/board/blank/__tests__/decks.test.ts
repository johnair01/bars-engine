import { describe, expect, it } from 'vitest'
import { decksOf } from '../decks'
import { LIVE_LISTS, listDoc, listsForPage } from '../lists'

const sheets = { money: ['mb-two', 'mb-one', 'not-a-card'], studio: ['st-look-3', 'mb-one'] }
const q = (id: string, list?: string) => ({ id, ...(list ? { list } : {}) })

describe('decksOf: the decks worked out on each read', () => {
  it('a card goes to its own list, then the sheet that names it, then its sibling\'s sheet, then the loose deck', () => {
    expect(decksOf([q('mb-one', 'podcast_guests'), q('mb-two'), q('st-look-4'), q('zz-1'), q('st')], sheets).deck_of)
      .toEqual({ 'mb-one': 'podcast_guests', 'mb-two': 'money', 'st-look-4': 'studio', 'zz-1': 'loose', st: 'loose' })
  })
  it('draws the cards the sheet names first, the rest in board order, and names each deck', () => {
    expect(decksOf([q('mb-new', 'money'), q('mb-one'), q('mb-two'), q('zz-1')], sheets)).toMatchObject({ floor: 3, decks: [
      { id: 'money', name: 'Money', order: ['mb-two', 'mb-one', 'mb-new'] }, { id: 'loose', name: 'Loose cards', order: ['zz-1'] }] })
  })
  it('a damaged sheet entry or an odd list name never takes the board down', () => {
    expect(decksOf([q('a-1', 'constructor')], { x: 7 } as never).decks).toEqual([{ id: 'constructor', name: 'Constructor', order: ['a-1'] }])
  })
})

describe('listsForPage: decks', () => {
  const doc = listDoc('sheet_order', sheets)
  it('serves decks from the map and the open questions, and keeps the map on the server', () => {
    const got = listsForPage({ [doc.docId]: doc.data }, [q('mb-one')])
    expect(got.decks).toMatchObject({ deck_of: { 'mb-one': 'money' } })
    expect(got).not.toHaveProperty('sheet_order')
    expect(got.lists_missing).not.toContain('decks')
  })
  it('without the map the page is told the decks are missing', () => {
    expect(listsForPage({}, [q('mb-one')])).toMatchObject({ lists_missing: expect.arrayContaining(['decks']) })
    expect(listsForPage({}, [q('mb-one')])).not.toHaveProperty('decks')
  })
  it('a saved deck list is refused by name: decks are never stored', () => {
    expect(LIVE_LISTS).not.toContain('decks')
    expect(listsForPage({ 'board-list-decks': { kind: 'board-list', name: 'board-list/decks', body: '{}' } }).list_faults).toHaveLength(1)
  })
})
