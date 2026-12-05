import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const findUnique = vi.fn()
vi.mock('@/lib/db', () => ({ db: { appConfig: { findUnique: (...a: unknown[]) => findUnique(...a) } } }))

import { GET } from '../route'

describe('GET /api/founder/shared', () => {
  beforeEach(() => findUnique.mockReset())

  it('reads the count the game master set, with no sign-in', async () => {
    findUnique.mockResolvedValue({ theme: JSON.stringify({ founderGate: { shipped: 62 } }) })
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.shipped).toBe(62)
    expect(body.line).toBe('62 of about 300 shipped')
    expect(body.jars.full).toBe(2)
    expect(body.jars.total).toBe(12)
  })

  it('reads null and no line when the count is unset or malformed', async () => {
    findUnique.mockResolvedValue({ theme: null })
    expect(await (await GET()).json()).toMatchObject({ shipped: null, line: null })
    findUnique.mockResolvedValue({ theme: '{not json' })
    expect(await (await GET()).json()).toMatchObject({ shipped: null, line: null })
  })
})
