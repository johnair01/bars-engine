import { describe, expect, it, vi } from 'vitest'
import { playerForPlay, PLAY_TOOLS } from '../private-play-tools'

const yes = async () => true
const no = async () => false

describe('a play call plays for a character only through the plant path\'s own check', () => {
  it('plays the signed-in player\'s own BAR when no one else is named, and never asks the check', async () => {
    const check = vi.fn(yes)
    expect(await playerForPlay('play_say', 'owner', {}, check)).toEqual({ ok: true, playerId: 'owner' })
    expect(await playerForPlay('play_say', 'owner', { playerId: ' owner ' }, check)).toEqual({ ok: true, playerId: 'owner' })
    expect(check).not.toHaveBeenCalled()
  })
  it('plays for a character when its worker\'s claim or the owner\'s grant lets it', async () => {
    expect(await playerForPlay('play_say', 'owner', { playerId: 'tiller' }, yes)).toEqual({ ok: true, playerId: 'tiller' })
    expect(await playerForPlay('play_read', 'owner', { playerId: 'tiller' }, yes)).toEqual({ ok: true, playerId: 'tiller' })
  })
  it('refuses anyone the check refuses, such as a real person', async () => {
    const r = await playerForPlay('play_say', 'owner', { playerId: 'someone' }, no)
    expect(r.ok).toBe(false)
  })
  it('never records a reading for someone else, because a reading is a person\'s own report', async () => {
    const check = vi.fn(yes)
    expect((await playerForPlay('play_record_reading', 'owner', { playerId: 'tiller' }, check)).ok).toBe(false)
    expect(check).not.toHaveBeenCalled()
  })
  it('offers the character fields on play_read and play_say only', () => {
    const props = (n: string) => Object.keys((PLAY_TOOLS.find(t => t.name === n)!.inputSchema as { properties: object }).properties)
    expect(props('play_read')).toEqual(expect.arrayContaining(['playerId', 'ticket', 'workSession']))
    expect(props('play_say')).toEqual(expect.arrayContaining(['playerId', 'ticket', 'workSession']))
    expect(props('play_record_reading')).not.toContain('playerId')
  })
})
