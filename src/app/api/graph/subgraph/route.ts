/**
 * @route GET /api/graph/subgraph
 * @entity SYSTEM
 * @description Every node and edge within N hops of a root, or the whole live graph, as the typed graph models' Graph JSON (src/lib/graph/subgraph.ts)
 * @permissions council token (Authorization: Bearer)
 * @example GET /api/graph/subgraph?root=record:art-of-abundant-living-raise-awareness-campaign-003&depth=2
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { councilCaller } from '@/lib/work/lanes'
import { exportGraph, subgraph } from '@/lib/graph/subgraph'
import { serverSubgraphReader } from '@/lib/graph/subgraph-db'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'no-store' }

export async function GET(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE })
  const q = req.nextUrl.searchParams
  const reader = serverSubgraphReader()
  if (q.get('export') === '1' || q.get('export') === 'true') {
    const limit = Number(q.get('limit') ?? 5000)
    return NextResponse.json(await exportGraph(reader, Number.isFinite(limit) ? limit : 5000), { headers: NO_STORE })
  }
  const root = q.get('root')?.trim()
  if (!root) return NextResponse.json({ error: 'root is required, or export=1' }, { status: 400, headers: NO_STORE })
  const depth = Number(q.get('depth') ?? 2)
  const kinds = q.get('kinds')?.split(',').map((k) => k.trim()).filter(Boolean)
  return NextResponse.json(await subgraph(root, Number.isFinite(depth) ? depth : 2, reader, kinds?.length ? kinds : undefined), { headers: NO_STORE })
}
