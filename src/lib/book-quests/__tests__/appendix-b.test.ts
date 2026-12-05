import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { APPENDIX_B, bookQuest, giverFor, reachRuleBinds, type ShapedCampaign, type ShapedQuest } from '../appendix-b'

const ROOT = process.cwd()
const COURT = path.join(ROOT, 'public/wa/heaven-sect')

describe('Appendix B, parsed into shaped quests', () => {
  it('holds the eight quests and four campaigns, each in the book shape', () => {
    const quests = APPENDIX_B.quests.filter((q): q is ShapedQuest => q.kind === 'quest')
    const camps = APPENDIX_B.quests.filter((q): q is ShapedCampaign => q.kind === 'campaign')
    expect(quests.map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(camps).toHaveLength(4)
    for (const q of quests) {
      expect(q.shadowRunning.length).toBeGreaterThan(20)
      expect(q.gift.length).toBeGreaterThan(10)
      expect(q.tasks).toHaveLength(3)
    }
    for (const c of camps) expect(c.weeks.map((w) => w.week)).toEqual([1, 2, 3])
  })

  it('carries no PDF hyphenation marks or page furniture', () => {
    const text = JSON.stringify(APPENDIX_B)
    expect(text).not.toMatch(/\u0002/)
    expect(text).not.toMatch(/Mastering the Game of Allyship \d{3}|Quests & Campaigns \d{3}/)
  })

  it('marks every quadrant tag as an agent reading until ruled', () => {
    for (const q of APPENDIX_B.quests) {
      expect(q.foregroundedQuadrants.length).toBeGreaterThan(0)
      expect(q.reading).toBe('agent')
    }
  })
})

describe('the quadrant picks the giver (bqp-giver-look-3, A)', () => {
  it('gives I and It quests to a teacher, We to a spirit, Its to a place', () => {
    expect(giverFor(['I'])).toBe('teacher')
    expect(giverFor(['It', 'Its'])).toBe('teacher')
    expect(giverFor(['We'])).toBe('spirit-needer')
    expect(giverFor(['Its', 'It'])).toBe('place-needer')
  })

  it('binds the reach rule to the lower quadrants only', () => {
    expect(reachRuleBinds(['I'])).toBe(false)
    expect(reachRuleBinds(['It'])).toBe(false)
    expect(reachRuleBinds(['We'])).toBe(true)
    expect(reachRuleBinds(['Its'])).toBe(true)
  })
})

describe('the two givers on the Heaven Sect court', () => {
  const level = JSON.parse(readFileSync(path.join(COURT, 'levels/heaven-sect-court.json'), 'utf8'))
  const script = readFileSync(path.join(COURT, 'heaven-sect-court.js'), 'utf8')
  const givers = (level.givers as unknown[]).filter((g): g is Record<string, string> => typeof g === 'object')

  it('places one giver per quest, of the kind its quadrant picks', () => {
    expect(givers.map((g) => g.quest)).toEqual(['forest-walk', 'gather-resources/2'])
    for (const g of givers) {
      const q = bookQuest(g.quest.split('/')[0])
      expect(q).toBeDefined()
      expect(g.giver).toBe(giverFor(q!.foregroundedQuadrants))
    }
  })

  it('quotes the campaign task the script shows exactly as the parse holds it', () => {
    // The Forest Walk and the other quests are Calrunian cards now (giver-cards.test.ts); Move It has no card yet.
    const camp = bookQuest('gather-resources') as ShapedCampaign
    expect(script).toContain(`task: '${camp.weeks[1].task}'`)
  })

  it('names each giver area the level draws, and marks the spoken lines as placeholders', () => {
    for (const g of givers) expect(script).toContain(`'${g.label}': {`)
    expect(script).toMatch(/const PLACEHOLDER = ' \(placeholder words\)'/)
  })
})

describe('the quest mark (Wendell on bqp-givers-build-look-1: a quest-available animation)', () => {
  const tmj = JSON.parse(readFileSync(path.join(COURT, 'heaven-sect-court.tmj'), 'utf8'))
  const script = readFileSync(path.join(COURT, 'heaven-sect-court.js'), 'utf8')

  it('draws an animated mark on its own layer for each giver, which the script hides once the quest is held', () => {
    const mark = tmj.tilesets.find((t: { name: string }) => t.name === 'questmark')
    expect(mark.tiles[0].animation).toHaveLength(4)
    for (const id of ['giver-forest-walk', 'giver-move-it']) {
      const layer = tmj.layers.find((l: { name: string }) => l.name === `quest-${id}`)
      expect(layer.data.filter((g: number) => g === mark.firstgid)).toHaveLength(1)
      expect(script).toContain(`mark: 'quest-${id}'`)
    }
    expect(script).toMatch(/WA\.room\.hideLayer\(g\.mark\)/)
  })
})

describe('the return visit (Wendell, bqp-givers-build-look-2, answer A)', () => {
  const tmj = JSON.parse(readFileSync(path.join(COURT, 'heaven-sect-court.tmj'), 'utf8'))
  const script = readFileSync(path.join(COURT, 'heaven-sect-court.js'), 'utf8')

  it('offers the three named endings, each answered by both givers, none a penalty', () => {
    for (const id of ['tried', 'chose-not', 'nothing-changed']) {
      expect(script).toContain(`id: '${id}'`)
      expect(script.match(new RegExp(`'${id}':`, 'g'))).toHaveLength(2)
    }
    expect(script).toMatch(/Replies are PLACEHOLDERS/)
  })

  it('draws the spirit once per stage of its arc, gas to ally, never as a person, with only the gas visible at first', () => {
    const names = [0, 1, 2, 3, 4].map((k) => `spirit-giver-move-it-${k}`)
    names.forEach((n, k) => {
      const layer = tmj.layers.find((l: { name: string }) => l.name === n)
      expect(layer.visible).toBe(k === 0)
      expect(layer.data.filter((g: number) => g !== 0)).toHaveLength(2)
    })
    expect(script).toContain("'Forest Spirit': (k) => `spirit-giver-move-it-${k}`")
    expect(script).not.toMatch(/person-giver|daemon-giver|BECOMES_|still a person/)
  })

  it('moves the spirit on one stage per day, from core (after a report) to ally, and never past it', () => {
    expect(script).toMatch(/Math\.min\(4,/)
    expect(script).toMatch(/_sat'\] !== today\(\)/)
    for (const k of [2, 3, 4]) expect(script).toMatch(new RegExp(`\\b${k}: '`))
  })
})
