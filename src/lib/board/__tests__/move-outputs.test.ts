import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getGlossaryTerm } from '@/lib/allyship-deck/glossary'
import { MOVES as DECK_MOVES } from '@/lib/allyship-deck/move-library'
import { MOVE_OUTPUTS } from '@/lib/allyship-deck/move-outputs'
import { CARD_MOVES } from '../look-app/card-moves'
import { MOVE_RECORD_FIELDS } from '../move-log'
import { MOVE_LABEL, MOVES } from '../move-rules'

const read = (f: string) => readFileSync(path.join(process.cwd(), f), 'utf8')

/** One list of what each move makes (src/lib/allyship-deck/move-outputs.ts), and every place that says so agrees with it. */
describe('what each basic move makes', () => {
  it('names the five moves, in order, as the board and the deck spell them', () => {
    expect(MOVE_OUTPUTS.map(o => o.move)).toEqual([...MOVES])
    expect(MOVE_OUTPUTS.map(o => o.label)).toEqual(MOVES.map(m => MOVE_LABEL[m]))
    expect(MOVE_OUTPUTS.map(o => o.deck)).toEqual(DECK_MOVES.map(m => m.key))
  })
  it('keeps the stored output words, and the glossary reads the list', () => {
    expect(DECK_MOVES.map(m => m.outputBar)).toEqual(['awareness', 'experience', 'insight', 'wisdom', 'artifact'])
    for (const o of MOVE_OUTPUTS) expect(getGlossaryTerm(`${o.bar}-bar`)?.definition).toBe(`The BAR made by ${o.label}. ${o.definition}`)
  })
  it('puts builds on Show Up alone, in fields log_move takes', () => {
    expect(MOVE_OUTPUTS.filter(o => o.fields.includes('builds')).map(o => o.move)).toEqual(['showUp'])
    for (const f of MOVE_OUTPUTS.flatMap(o => o.fields)) expect(MOVE_RECORD_FIELDS as readonly string[]).toContain(f)
  })
  it('has every card button fill a field its own move carries', () => {
    for (const c of CARD_MOVES) expect(MOVE_OUTPUTS.find(o => o.move === c.move)!.fields, c.id).toContain(c.field)
  })
  it('is the table in docs/move-protocol.md', () => {
    const rows = MOVE_OUTPUTS.map(o => `| ${o.label} | ${o.does} | ${o.makes} | ${o.farm} | ${o.fields.map(f => `\`${f}\``).join(', ')} |`)
    expect(read('docs/move-protocol.md')).toContain(rows.join('\n'))
  })
  it('is what the recipes say: a skill builds at Show Up and grows a capacity at Grow Up', () => {
    for (const s of ['accelerate', 'integrate', 'hero-block', 'upstream-adjustment', 'unblock']) {
      const text = read(`.claude/skills/${s}/SKILL.md`)
      const grow = text.slice(text.indexOf('**Grow Up.**'), text.indexOf('**Show Up.**'))
      expect(grow, s).toMatch(/capacity/)
      expect(grow, s).not.toMatch(/\*\*Grow Up\.\*\* (Build|Compose|Execute|Fix|Do)\b/)
    }
  })
})
