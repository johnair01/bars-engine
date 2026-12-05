/**
 * @route GET /api/founder/shared
 * @entity SYSTEM
 * @description The shared count of shipped books, for the jar shelf beside the common pot: {shipped, goal, line, jars}. A missing or malformed count reads shipped null with no line. Read only; the game master's mark is the one writer (H-shared-store).
 * @permissions public
 * @agentDiscoverable false
 */
import { NextResponse } from 'next/server'
import { getShippedCount } from '@/lib/founder-gate/courier-server'
import { readSharedCount } from '@/lib/founder-gate/shared-count'

export const dynamic = 'force-dynamic'

export async function GET() {
  const view = await readSharedCount(getShippedCount)
  return NextResponse.json(view, { headers: { 'Cache-Control': 'no-store' } })
}
