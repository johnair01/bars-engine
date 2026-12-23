import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { COURT, BEGIN, END, OFFERED, buildBlock } from '../../../../scripts/book-quests/giver-cards.mjs'
import { cards, lintCard } from '../translate'
import appendixB from '../mtgoa-appendix-b.json'
import { bookQuest, giverFor } from '../appendix-b'

const source = fs.readFileSync(COURT, 'utf8')

describe('the court givers offer the Calrunian cards', () => {
  it("carries a current copy of the cards (run: node scripts/book-quests/giver-cards.mjs)", () => {
    const a = source.indexOf(BEGIN)
    const b = source.indexOf(END)
    expect(a).toBeGreaterThan(-1)
    expect(source.slice(a, b + END.length)).toBe(buildBlock({ cards }))
  })

  it('gives every Appendix B quest card to one giver, and passes the lint', () => {
    const offered = Object.values(OFFERED).flat() as string[]
    expect(new Set(offered).size).toBe(offered.length)
    for (const id of offered) expect(lintCard(id, cards[id])).toEqual([])
    // Seven quests have a card; the thirty-day Player's Full Game needs its own grammar.
    const questIds = (appendixB as { quests: { id: string; kind: string }[] }).quests
      .filter((q) => q.kind === 'quest' && q.id !== 'players-full-game')
      .map((q) => q.id)
    expect([...offered].sort()).toEqual([...questIds].sort())
  })

  it('hands each card to the giver its quadrant picks', () => {
    const kind: Record<string, string> = { 'Village Teacher': 'teacher', 'Forest Spirit': 'spirit-needer' }
    for (const [giver, ids] of Object.entries(OFFERED) as [string, string[]][])
      for (const id of ids) expect(giverFor(bookQuest(id)!.foregroundedQuadrants)).toBe(kind[giver])
  })

  it('shows no book words in the card copy the player reads', () => {
    const a = source.indexOf(BEGIN)
    const copy = source.slice(a, source.indexOf(END))
    expect(copy).not.toMatch(/Appendix|Mastering the Game/i)
  })
})
