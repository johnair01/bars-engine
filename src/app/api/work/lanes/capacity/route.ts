import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { councilCaller, isLane } from '@/lib/work/lanes'
export async function POST(req: NextRequest) {
  if (!councilCaller(req)) return NextResponse.json({error:'Unauthorized'}, {status:401})
  const b = await req.json().catch(() => null)
  const now = Date.now()
  if (!b || !isLane(b.lane) || !['available','draining','exhausted','offline'].includes(b.availability)
      || typeof b.expiresAt !== 'string' || !(Date.parse(b.expiresAt)>now)
      || Date.parse(b.expiresAt)>now+24*60*60*1000)
    return NextResponse.json({error:'Invalid lane, availability or expiry (maximum 24 hours)'},{status:400})
  const lane = 'capacity:'+b.lane
  const note = JSON.stringify({availability:b.availability,source:'manual',expiresAt:b.expiresAt})
  await db.workLane.upsert({where:{lane},create:{lane,note},update:{note}})
  return NextResponse.json({lane:b.lane,availability:b.availability,source:'manual',expiresAt:b.expiresAt})
}
