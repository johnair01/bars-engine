import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { fakeReader } from '@/lib/graph/__tests__/board-campaign-003'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/graph/subgraph-db', () => ({ serverSubgraphReader: () => fakeReader() }))
vi.mock('@/lib/work/lanes', () => ({ councilCaller: (req: NextRequest) => req.headers.get('authorization') === 'Bearer council' }))

import { GET } from '../route'

const ROOT = 'record:art-of-abundant-living-raise-awareness-campaign-003'
const get = (q: string, auth = 'Bearer council') => GET(new NextRequest(`http://localhost/api/graph/subgraph?${q}`, { headers: { authorization: auth } }))

describe('GET /api/graph/subgraph', () => {
  it('answers the typed graph for the council token only', async () => {
    const r = await get(`root=${ROOT}&depth=2`)
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(body.graph.id).toBe('council')
    expect(body.graph.nodes.length).toBe(8)
    expect((await get(`root=${ROOT}`, 'Bearer nope')).status).toBe(401)
    expect((await get('')).status).toBe(400)
    expect((await (await get('export=1')).json()).root).toBeNull()
  })
})
