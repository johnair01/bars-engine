import { describe, expect, it } from 'vitest'

import {
  CAMPAIGN_TIERS,
  EMPTY_CAMPAIGN_WALK,
  bookingHref,
  cardLines,
  cardLink,
  cardSheet,
  feltElements,
  newGuestCode,
  offeredMoves,
} from '../campaign-walk'
import type { CampaignWalk } from '../campaign-walk'
import { MOVES } from '@/lib/cultivation/contract'
import { GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { PERSONAL_CAMPAIGN_GOAL, cleanGuestBar } from '@/lib/patreon-demo/guest-bar'

const walk = (patch: Partial<CampaignWalk>): CampaignWalk => ({ ...EMPTY_CAMPAIGN_WALK, ...patch })

describe('campaign walk moves', () => {
  it('suggests a move from what is alive to what is wanted, from the move table', () => {
    // frustrated = anger = fire; want peace = neutrality = earth; fire_earth (Integrate Gains) is the generative move.
    const { suggestion, others } = offeredMoves(walk({ alive: ['frustrated'], want: 'neutrality' }))
    expect(suggestion?.id).toBe('fire_earth')
    expect(suggestion?.prompt).toBeTruthy()
    expect(others.every((m) => m.from === 'fire')).toBe(true)
    expect(others.some((m) => m.id === 'fire_earth')).toBe(false)
  })

  it('falls back to the step through on the first feeling when no single move reaches the want', () => {
    // anxious = fear = metal; want bliss = joy = wood; metal_wood exists (control), so check a channel pair with none.
    const direct = offeredMoves(walk({ alive: ['numb'], want: 'joy' }))
    const hasDirect = MOVES.some((m) => m.from === 'earth' && m.to === 'wood')
    if (!hasDirect) expect(direct.suggestion?.id).toBe('earth_transcend')
    else expect(direct.suggestion?.to).toBe('wood')
  })

  it('offers the five step-through moves with no suggestion when nothing alive was named', () => {
    const { suggestion, others } = offeredMoves(walk({ aliveNotSure: true }))
    expect(suggestion).toBeNull()
    expect(others.map((m) => m.family)).toEqual(['transcend', 'transcend', 'transcend', 'transcend', 'transcend'])
  })

  it('puts the hard feelings first when reading what is alive', () => {
    expect(feltElements(walk({ alive: ['peace', 'anxious'] }))).toEqual(['metal', 'earth'])
  })
})

describe('the card', () => {
  const full = walk({
    goal: 'build',
    alive: ['frustrated', 'anxious'],
    want: 'anger',
    about: 'The launch I keep moving',
    reservations: ['I am not ready'],
    move: 'fire_transcend',
    outcome: 'partial',
  })

  it('passes the guest BAR check, on the personal campaign, private, with nothing minted', () => {
    const sheet = cardSheet(full)
    const clean = cleanGuestBar(sheet)
    expect(clean).not.toBeNull()
    expect(clean?.goal).toBe(PERSONAL_CAMPAIGN_GOAL)
    expect(clean?.extra?.campaign).toBe('personal')
    expect(clean?.extra?.kind).toBe('bar')
    expect(clean?.extra?.private).toBe(true)
    expect(JSON.stringify(clean)).not.toMatch(/vibeulon/i)
  })

  it('saves a walk with no charge as a seed with its reason', () => {
    const clean = cleanGuestBar(cardSheet(walk({ aliveNotSure: true, move: 'not-today' })))
    expect(clean?.extra?.kind).toBe('seed')
    expect(clean?.extra?.reason).toBeTruthy()
    expect(clean?.title).toBe('A campaign I have not named yet')
  })

  it('reads back only what was answered', () => {
    const labels = cardLines(walk({ goal: 'alive' })).map((l) => l.label)
    expect(labels).toEqual(['What I am reaching for', 'What is alive in me about it'])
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
    expect(sent.searchParams.get('a1')).toBe(`My card from the forest: ${link}`)
  })
})
