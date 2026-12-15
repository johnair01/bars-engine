import { describe, expect, it } from 'vitest'

import {
  CAMPAIGN_TIERS,
  EMPTY_CAMPAIGN_WALK,
  bookingHref,
  cardLines,
  cardLink,
  cardSheet,
  CHANNELS,
  feelingJob,
  feltElements,
  newGuestCode,
  offeredMoves,
  outcomeOf,
  pickFelt,
  practiceFor,
  shiftCounts,
  stateName,
} from '../campaign-walk'
import type { CampaignWalk } from '../campaign-walk'
import { MOVES, elementDef } from '@/lib/cultivation/contract'
import { mintsVibeulon } from '@/lib/board/charge'
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { PERSONAL_CAMPAIGN_GOAL, cleanGuestBar } from '@/lib/patreon-demo/guest-bar'

const walk = (patch: Partial<CampaignWalk>): CampaignWalk => ({ ...EMPTY_CAMPAIGN_WALK, ...patch })

describe('campaign walk moves', () => {
  it('suggests a move from a feeling found to the feeling wanted, from the move table', () => {
    // anger = fire; want peace = neutrality = earth; fire_earth (Integrate Gains) is the generative move.
    const { suggestion, others } = offeredMoves(walk({ felt: [{ channel: 'anger', altitude: 'dissatisfied' }], want: 'neutrality' }))
    expect(suggestion?.id).toBe('fire_earth')
    expect(others.every((m) => m.from === 'fire')).toBe(true)
    expect(others.some((m) => m.id === 'fire_earth')).toBe(false)
  })

  it('falls back to the step through on the lowest feeling when no single move reaches the want', () => {
    const direct = offeredMoves(walk({ felt: [{ channel: 'neutrality', altitude: 'dissatisfied' }], want: 'joy' }))
    const hasDirect = MOVES.some((m) => m.from === 'earth' && m.to === 'wood')
    if (!hasDirect) expect(direct.suggestion?.id).toBe('earth_transcend')
    else expect(direct.suggestion?.to).toBe('wood')
  })

  it('offers the five step-through moves with no suggestion when no feeling was found', () => {
    const { suggestion, others } = offeredMoves(walk({ feltNotSure: true }))
    expect(suggestion).toBeNull()
    expect(others.map((m) => m.family)).toEqual(['transcend', 'transcend', 'transcend', 'transcend', 'transcend'])
  })

  it('reads the lowest altitude first, so a move starts from the hardest feeling', () => {
    const felt = [
      { channel: 'neutrality', altitude: 'satisfied' },
      { channel: 'joy', altitude: 'neutral' },
      { channel: 'fear', altitude: 'dissatisfied' },
    ] as const
    expect(feltElements(walk({ felt: [...felt] }))).toEqual(['metal', 'wood', 'earth'])
  })
})

describe('the feelings ladder', () => {
  it('names every channel at every altitude from the contract and the alchemy state widget', () => {
    expect(CHANNELS).toEqual(['joy', 'anger', 'neutrality', 'fear', 'sadness'])
    expect(stateName('anger', 'dissatisfied')).toBe('frustration')
    expect(stateName('anger', 'neutral')).toBe('clarity')
    expect(stateName('anger', 'satisfied')).toBe('triumph')
    expect(stateName('fear', 'neutral')).toBe('orientation')
    for (const c of CHANNELS) expect(feelingJob(c)).toMatch(/job/)
  })

  it('moves a feeling between altitudes, and a second tap on the same rung takes it off', () => {
    let felt = pickFelt([], 'anger', 'dissatisfied')
    felt = pickFelt(felt, 'fear', 'neutral')
    felt = pickFelt(felt, 'anger', 'neutral')
    expect(felt).toEqual([
      { channel: 'anger', altitude: 'neutral' },
      { channel: 'fear', altitude: 'neutral' },
    ])
    expect(pickFelt(felt, 'fear', 'neutral')).toEqual([{ channel: 'anger', altitude: 'neutral' }])
  })
})

describe('the move, played', () => {
  it('asks the starting feeling its hard question and the landing feeling its good question', () => {
    const p = practiceFor('wood_fire')!
    expect(p.name).toBe('Declare Intention')
    expect(p.hard).toBe('craving')
    expect(p.good).toBe('triumph')
    expect(p.nameQuestion).toBe(elementDef('wood').logic.ask_dissatisfied.text)
    expect(p.turnQuestion).toBe(elementDef('fire').logic.ask_satisfied.text)
    const t = practiceFor('water_transcend')!
    expect(t.from).toBe('sadness')
    expect(t.to).toBe('sadness')
  })

  it('counts a shift by Wendell’s rule, the same way the board does', () => {
    const at = '2026-12-15T22:30:00Z'
    for (const hb of [0, 3, 6, 10])
      for (const ha of [0, 3, 6, 10])
        for (const gb of [0, 5, 10])
          for (const ga of [0, 5, 10]) {
            const w = walk({ move: 'wood_fire', before: { hard: hb, good: gb }, after: { hard: ha, good: ga } })
            const charge = {
              vector: 'joy:dissatisfied->anger:satisfied',
              source: 'reported' as const,
              reporter: { kind: 'player' as const, id: 'guest' },
              at,
              shift: { dissatisfaction: [hb, ha] as [number, number], satisfaction: [gb, ga] as [number, number] },
            }
            expect(shiftCounts(w)).toBe(mintsVibeulon(charge))
          }
  })

  it('turns the check-in into a contract outcome', () => {
    const base = { move: 'wood_fire' }
    expect(outcomeOf(walk({ ...base, before: { hard: 8, good: 2 }, after: { hard: 4, good: 2 } }))).toBe('shift_confirmed')
    expect(outcomeOf(walk({ ...base, before: { hard: 8, good: 2 }, after: { hard: 7, good: 2 } }))).toBe('partial')
    expect(outcomeOf(walk({ ...base, before: { hard: 8, good: 2 }, after: { hard: 8, good: 2 } }))).toBe('no_shift')
    expect(outcomeOf(walk({ ...base, after: { hard: 8, good: 2 } }))).toBe('declined')
    expect(outcomeOf(walk({ move: 'not-today' }))).toBe('')
  })
})

describe('the card', () => {
  const full = walk({
    goal: 'build',
    felt: [
      { channel: 'joy', altitude: 'dissatisfied' },
      { channel: 'fear', altitude: 'dissatisfied' },
    ],
    want: 'anger',
    about: 'The launch I keep moving',
    reservations: ['I am not ready'],
    move: 'wood_fire',
    before: { hard: 8, good: 2 },
    named: 'People playing my game and loving it.',
    turned: 'I would have shown it to one person.',
    act: 'Send the build to Sam.',
    did: 'now',
    after: { hard: 4, good: 5 },
  })

  it('passes the guest BAR check, on the personal campaign, private, with the shift and nothing minted', () => {
    const clean = cleanGuestBar(cardSheet(full))
    expect(clean).not.toBeNull()
    expect(clean?.goal).toBe(PERSONAL_CAMPAIGN_GOAL)
    expect(clean?.extra?.campaign).toBe('personal')
    expect(clean?.extra?.kind).toBe('bar')
    expect(clean?.extra?.private).toBe(true)
    expect(clean?.extra?.charge).toBe('joy:dissatisfied->anger:satisfied')
    expect(clean?.extra?.shift).toBe('dissatisfaction 8 to 4; satisfaction 2 to 5')
    expect(clean?.extra?.counts).toBe(true)
    expect(clean?.extra?.outcome).toBe('shift_confirmed')
    expect(clean?.text).toContain('Craving went from 8 to 4.')
    expect(JSON.stringify(clean)).not.toMatch(/vibeulon/i)
  })

  it('reads the move back with the visitor’s own words and the numbers', () => {
    const lines = cardLines(full)
    expect(lines.find((l) => l.label === 'Feelings that come up')?.text).toBe('craving (joy), anxiety (fear)')
    expect(lines.find((l) => l.label === 'The move I did')?.text).toBe('Declare Intention, from joy to anger')
    expect(lines.find((l) => l.label === 'My small step')?.text).toBe('Send the build to Sam. (done)')
    expect(lines.find((l) => l.label === 'Before and after')?.text).toBe('Craving went from 8 to 4. Triumph went from 2 to 5.')
  })

  it('saves a walk with no charge as a seed with its reason', () => {
    const clean = cleanGuestBar(cardSheet(walk({ feltNotSure: true, move: 'not-today' })))
    expect(clean?.extra?.kind).toBe('seed')
    expect(clean?.extra?.reason).toBeTruthy()
    expect(clean?.title).toBe('A goal I will name later')
  })

  it('reads back only what was answered', () => {
    const labels = cardLines(walk({ goal: 'alive' })).map((l) => l.label)
    expect(labels).toEqual(['My goal', 'Feelings that come up'])
  })
})

describe('the return code and booking', () => {
  it('makes codes the guest save accepts', () => {
    let seed = 7
    const random = (a: Uint8Array) => a.map(() => (seed = (seed * 131 + 17) % 256))
    for (let i = 0; i < 20; i++) expect(newGuestCode(random)).toMatch(GUEST_ID_RE)
  })

  it('lists pay what feels right first', () => {
    expect(CAMPAIGN_TIERS[0].price).toBe('Pay what feels right')
  })

  it('adds the card link to the booking only when the visitor ticks the box', () => {
    const href = CAMPAIGN_TIERS[1].href
    const link = cardLink('https://example.org/coaching/campaign?utm_source=x', 'abcdefghjkmn')
    expect(link).toBe('https://example.org/coaching/campaign?card=abcdefghjkmn')
    expect(bookingHref(href, { send: false, link })).toBe(href)
    const sent = new URL(bookingHref(href, { send: true, link }))
    expect(sent.searchParams.get('a1')).toBe(`My coaching card: ${link}`)
  })
})
