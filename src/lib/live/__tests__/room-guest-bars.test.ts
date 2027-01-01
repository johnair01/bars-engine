import { describe, expect, it } from 'vitest'
import { cleanRoomBar, cleanText, docIdFor, hiddenFrom, roomBarId, roomConfigFrom, ROOM_BAR_BOARD, ROOM_MAX_CEILING, ROOM_MAX_DEFAULT, WORLD_RE } from '@/lib/live/room-guest-bars'

const W = 'pragya-seed-001'

describe('room-owned guest BARs: the shape kept', () => {
  it('keeps a note, names its maker, and gives it to the room', () => {
    const r = cleanRoomBar({ kind: 'note', from: { name: ' Mira ', role: 'the Cartographer' }, words: 'felt changed how I listen', project: 'felt', evil: 'x', owner: 'me', canon: true }, W)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.bar).toEqual({ v: 1, world: W, kind: 'note', from: { name: 'Mira', role: 'the Cartographer' }, words: 'felt changed how I listen', project: 'felt', owner: W })
  })
  it('turns markup into plain text', () => {
    const r = cleanRoomBar({ kind: 'bar', from: { name: '<b>Sam</b>' }, words: '<script>alert(1)</script>hi' }, W)
    expect(r.ok && r.bar.words).toBe('scriptalert(1)/scripthi')
    expect(r.ok && r.bar.from.name).toBe('bSam/b')
  })
  it('refuses another room, an unknown kind, a nameless or empty BAR', () => {
    expect(cleanRoomBar({ world: 'elsewhere', kind: 'note', from: { name: 'A' }, words: 'x' }, W).ok).toBe(false)
    expect(cleanRoomBar({ kind: 'spell', from: { name: 'A' }, words: 'x' }, W).ok).toBe(false)
    expect(cleanRoomBar({ kind: 'note', from: {}, words: 'x' }, W).ok).toBe(false)
    expect(cleanRoomBar({ kind: 'note', from: { name: 'A' } }, W).ok).toBe(false)
    expect(cleanRoomBar(null, W).ok).toBe(false)
    expect(cleanRoomBar([], W).ok).toBe(false)
  })
  it('caps words, routes and coordinates', () => {
    const r = cleanRoomBar({ kind: 'route', from: { name: 'A' }, route: Array.from({ length: 400 }, (_, i) => [i * 3, 9999]) }, W)
    expect(r.ok && r.bar.route!.length).toBe(200)
    expect(r.ok && r.bar.route![0]).toEqual([0, 500])
    const long = cleanRoomBar({ kind: 'note', from: { name: 'A' }, words: 'w'.repeat(5000) }, W)
    expect(long.ok && long.bar.words!.length).toBe(600)
    expect(cleanRoomBar({ kind: 'route', from: { name: 'A' }, route: [[1, 2]] }, W).ok).toBe(false)
  })
  it('keeps a gift\'s make and vibeulon provenance, and a pin\'s place', () => {
    const g = cleanRoomBar({ kind: 'gift', from: { name: 'A' }, title: 'A compass', make: { template: 'compass', colour: 'red', inscription: 'north is us', x: 1 }, vibe: { from: 'nervous', to: 'glad', bar: 'bar-a', z: 2 } }, W)
    expect(g.ok && g.bar.make).toEqual({ template: 'compass', inscription: 'north is us' })
    expect(g.ok && g.bar.vibe).toEqual({ from: 'nervous', to: 'glad', bar: 'bar-a' })
    const p = cleanRoomBar({ kind: 'pin', from: { name: 'A' }, words: 'here', at: { x: 2.44, z: '-3.1' } }, W)
    expect(p.ok && p.bar.at).toEqual({ x: 2.4, z: -3.1 })
  })
  it('checks a quest index', () => {
    expect(cleanRoomBar({ kind: 'quest', from: { name: 'A' }, quest: 3 }, W).ok).toBe(true)
    expect(cleanRoomBar({ kind: 'quest', from: { name: 'A' }, quest: 8 }, W).ok).toBe(false)
  })
})

describe('the room decides', () => {
  it('is closed with no file, a broken file, or open not true', () => {
    expect(roomConfigFrom(null).open).toBe(false)
    expect(roomConfigFrom('{nope').open).toBe(false)
    expect(roomConfigFrom('{"open":"yes"}').open).toBe(false)
  })
  it('opens with a capped size', () => {
    expect(roomConfigFrom('{"open":true}')).toEqual({ open: true, max: ROOM_MAX_DEFAULT, hold: false, reviewKeySha256: null })
    expect(roomConfigFrom('{"open":true,"max":999999}').max).toBe(ROOM_MAX_CEILING)
  })
  it('reads the steward\'s take-downs', () => {
    expect([...hiddenFrom('{"hidden":["note-mira-1a2b3c4d","../x",3]}')]).toEqual(['note-mira-1a2b3c4d'])
    expect(hiddenFrom(null).size).toBe(0)
  })
  it('makes ids that list by room, on a board that is never pulled into git', () => {
    const r = cleanRoomBar({ kind: 'pin', from: { name: 'Zoë Ann' }, words: 'x' }, W)
    const id = roomBarId(r.ok ? r.bar : (null as never), '1a2b3c4d')
    expect(id).toBe('pin-zoe-ann-1a2b3c4d')
    expect(docIdFor(W, id)).toBe(`${W}--pin-zoe-ann-1a2b3c4d`)
    expect(['council', 'nonprofit']).not.toContain(ROOM_BAR_BOARD)
  })
})

describe('room-owned guest BARs: the security review (PR 1716)', () => {
  it('keeps one room from being a prefix of another', () => {
    expect(WORLD_RE.test(W)).toBe(true)
    for (const w of ['a-', 'a--b', '-a', 'A', 'a/b', '..', 'a'.repeat(49)]) expect(WORLD_RE.test(w)).toBe(false)
  })
  it('drops direction overrides, zero-width and C1 characters', () => {
    expect(cleanText('a\u202Eb\u200Bc\u0085d\u2028e\u2066f<g>', 80)).toBe('abcdef' + 'g')
  })
  it('keeps make words plain, and no guest field is a URL or an object key', () => {
    const r = cleanRoomBar({ kind: 'gift', from: { name: 'Sam' }, title: 'x', source: 'javascript:alert(1)',
      make: { template: '__proto__', material: 'Paper', size: 'https://evil' }, vibe: { bar: 'javascript:alert(1)' } }, W)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.bar.source).toBeUndefined()
    expect(r.bar.make).toEqual({ material: 'paper' })
    expect(r.bar.vibe).toBeUndefined()
  })
  it('measures size in bytes, not characters', () => {
    const r = cleanRoomBar({ kind: 'note', from: { name: 'Sam' }, words: '😀'.repeat(600) }, W)
    expect(r.ok).toBe(true) // 600 characters cap at about 2.4 KB, under the 8 KB room
  })
})

describe('room-owned guest BARs: held for review', () => {
  it('reads hold and the review key hash, and ignores a bad hash', () => {
    const k = 'a'.repeat(64)
    expect(roomConfigFrom(`{"open":true,"hold":true,"reviewKeySha256":"${k}"}`)).toMatchObject({ hold: true, reviewKeySha256: k })
    expect(roomConfigFrom('{"open":true,"hold":true,"reviewKeySha256":"short"}').reviewKeySha256).toBeNull()
  })
})
