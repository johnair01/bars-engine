import { describe, expect, it } from 'vitest'
import { DOMAINS, FACES, gameMasterOffer, SIDES, type Offer } from '@/lib/guide/offer'

const offer = (args: Record<string, unknown>) => gameMasterOffer(args) as Offer

describe('game_master_offer', () => {
  it.each(FACES)('gives %s its four domains, each saying what it does with a player', (gameMaster) => {
    const { options } = offer({ gameMaster })
    expect(options.map((o) => o.pick)).toEqual([...DOMAINS])
    for (const o of options) expect(o.says).toMatch(/: (helps|dares) (you|people|a group) /)
    for (const o of options) expect(o.says).not.toMatch(/\bthe\b/i)
  })

  it('answers five questions in all 48 dominions and sides, only from its own cards', () => {
    for (const gameMaster of FACES) for (const domain of DOMAINS) for (const side of SIDES) {
      const { options } = offer({ gameMaster, domain, side })
      expect(options).toHaveLength(5)
      for (const o of options) expect(o.pick.endsWith(`-${gameMaster.toUpperCase()}`)).toBe(true)
    }
  })

  it('asks a different question inside and outside', () => {
    const at = { gameMaster: 'diplomat', domain: 'GATHERING_RESOURCES' }
    expect(offer({ ...at, side: 'inner' }).options[0].says).not.toBe(offer({ ...at, side: 'outer' }).options[0].says)
  })

  it('refuses a player\'s goal, and says why', () => {
    expect(gameMasterOffer({ gameMaster: 'sage', goal: 'finish my book' })).toEqual({ error: expect.stringContaining('goal is theirs') })
  })

  it.each([[{}, 'gameMaster'], [{ gameMaster: 'wizard' }, 'gameMaster'], [{ gameMaster: 'sage', domain: 'BELONGING' }, 'domain'],
    [{ gameMaster: 'sage', domain: 'DIRECT_ACTION', side: 'both' }, 'side']])('refuses %j', (args, why) => {
    expect(gameMasterOffer(args)).toEqual({ error: expect.stringContaining(why) })
  })
})
