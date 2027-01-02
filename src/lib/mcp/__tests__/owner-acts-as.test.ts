import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => null }))
import { livesInTheGame, ownerActsAs } from '../test-player-checkout'

const character = { creatorType: 'agent', contactType: 'agent', contactValue: 'character creator' }
const tester = { creatorType: 'human', contactType: 'email', contactValue: 'wa-test-00ff11@test.invalid' }
const person = { creatorType: 'human', contactType: 'email', contactValue: 'someone@example.com' }
const owner = { via: 'oauth', playerId: 'owner', clientId: 'c', scope: 'council', access: 'admin' } as never
const asks = (p: typeof character | null) => async () => p

describe('the admin account acts as anyone who lives in the game', () => {
  beforeEach(() => { vi.stubEnv('BOARD_OWNER_PLAYER_ID', 'owner') })
  afterEach(() => { vi.unstubAllEnvs() })

  it('knows a character and a test player from a real person', () => {
    expect([character, tester, person, null].map(livesInTheGame)).toEqual([true, true, false, false])
  })
  it('does not take a person who calls themselves an agent', () => {
    expect(livesInTheGame({ creatorType: 'human', contactType: 'agent', contactValue: 'tiller' })).toBe(false)
  })
  it('lets the owner act as a character and as a test player', async () => {
    expect(await ownerActsAs(owner, 'x', asks(character))).toBe(true)
    expect(await ownerActsAs(owner, 'x', asks(tester))).toBe(true)
  })
  it('never lets the owner act as a real person', async () => {
    expect(await ownerActsAs(owner, 'x', asks(person))).toBe(false)
    expect(await ownerActsAs(owner, 'x', asks(null))).toBe(false)
  })
  it('refuses everyone but the owner, and never reads the player for them', async () => {
    const read = vi.fn(asks(character))
    expect(await ownerActsAs({ ...(owner as object), playerId: 'someone' } as never, 'x', read)).toBe(false)
    expect(await ownerActsAs({ ...(owner as object), access: 'newcomer', scope: 'newcomer' } as never, 'x', read)).toBe(false)
    expect(read).not.toHaveBeenCalled()
  })
})
