import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const findUnique = vi.fn()
const potRows = vi.fn()
vi.mock('@/lib/db', () => ({ db: { appConfig: { findUnique: (...a: unknown[]) => findUnique(...a) }, betweenPrivate: { findMany: (...a: unknown[]) => potRows(...a) } } }))

import { GET } from '../route'

describe('GET /api/founder/shared', () => {
  beforeEach(() => { findUnique.mockReset(); potRows.mockReset(); potRows.mockResolvedValue([]) })

  it('reads the count the game master set, with no sign-in', async () => {
    findUnique.mockResolvedValue({ theme: JSON.stringify({ founderGate: { shipped: 62 } }) })
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.shipped).toBe(62)
    expect(body.line).toBe('62 of about 300 shipped')
    expect(body.jars.full).toBe(2)
    expect(body.jars.total).toBe(12)
    expect(body.pot).toBe(0)
  })

  it('serves the pot total beside the jars, a count only', async () => {
    findUnique.mockResolvedValue({ theme: JSON.stringify({ founderGate: { shipped: 25 } }) })
    potRows.mockResolvedValue([{ data: { crop: { family: 'fear', form: 'x' }, on: '2026-12-07' }, playerId: 'secret' }, { data: { crop: null, on: '2026-12-06' } }, { data: 'junk' }])
    const body = await (await GET()).json()
    expect(body.pot).toBe(2)
    expect(JSON.stringify(body)).not.toContain('secret')
  })

  it('counts the pot as zero when the pot read fails', async () => {
    findUnique.mockResolvedValue({ theme: JSON.stringify({ founderGate: { shipped: 25 } }) })
    potRows.mockRejectedValue(new Error('db down'))
    expect((await (await GET()).json()).pot).toBe(0)
  })

  it('reads null and no line when the count is unset or malformed', async () => {
    findUnique.mockResolvedValue({ theme: null })
    expect(await (await GET()).json()).toMatchObject({ shipped: null, line: null })
    findUnique.mockResolvedValue({ theme: '{not json' })
    expect(await (await GET()).json()).toMatchObject({ shipped: null, line: null })
  })
})
