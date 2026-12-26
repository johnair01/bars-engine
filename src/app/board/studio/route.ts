/**
 * @route GET /board/studio
 * @entity SYSTEM
 * @description The studio game's boat: the Clockwork Orrery's run, dock, intake and launch loop, and behind ?fleet=1 the six face ships in convoy with each ship's own loop; learning seeds read from the board store (read-only). Behind ?shaman=1 the Shaman's loop: the Gourd Star's eight rooms, whose cards save through POST /api/board/saves. Behind ?stores=1 the Stores' move: the keeper closes a past run by placing its things, each placement a stores save
 * @permissions owner (BOARD_OWNER_PLAYER_ID); others are sent to /login. Vercel preview deployments, already behind Vercel's own login, open without it
 * @agentDiscoverable false
 */
import { NextRequest, NextResponse } from 'next/server'
import { isBoardOwner } from '@/lib/board/owner'
import { loadFleet } from '@/lib/studio/fleet'
import { studioPage } from '@/lib/studio/page'
import { coldShaman, loadShaman, type StoreCold } from '@/lib/studio/shaman'
import { shamanPage } from '@/lib/studio/shaman-page'
import { demoStores, loadStores } from '@/lib/studio/stores'
import { storesPage } from '@/lib/studio/stores-page'
import { demoWings, loadWings } from '@/lib/studio/wings'
import type { Placement } from '@/lib/studio/stores'
import { wingsPage } from '@/lib/studio/wings-page'
import { withChalk } from '@/lib/marks/chalk'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const preview = process.env.VERCEL_ENV === 'preview'
  if (!preview && !(await isBoardOwner()))
    return NextResponse.redirect(new URL('/login?returnTo=' + encodeURIComponent('/board/studio' + req.nextUrl.search), req.url))
  if (req.nextUrl.searchParams.get('shaman') === '1') return shaman()
  if (req.nextUrl.searchParams.get('stores') === '1') return stores(req.nextUrl.searchParams.get('demo') === '1')
  if (req.nextUrl.searchParams.get('wings') === '1') return wings(req.nextUrl.searchParams.get('demo') === '1')
  const world = await loadFleet().catch(failed)
  if (!world) return cold()
  return new NextResponse(withChalk(studioPage(world)), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY',
               'Referrer-Policy': 'same-origin' },
  })
}

const HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' }

/** A store failure is named in the log; the page says it is cold. */
const failed = (e: unknown) => { console.error('[studio] board store read failed', e); return null }
const cold = () => new NextResponse('The board store could not be read. Try again in a minute.', { status: 503 })

/** The Shaman's loop. A store failure never breaks the page: where a store is configured it goes cold and holds the
 * Hearth, so he sees what failed and when. */
async function shaman() {
  let storeCold: StoreCold | null = null
  const world = await loadShaman().catch((e: unknown) => {
    failed(e)
    if (process.env.DATABASE_URL) storeCold = { at: new Date().toISOString(), why: e instanceof Error ? e.message.split('\n')[0].slice(0, 240) : String(e).slice(0, 240) }
    return null
  })
  return new NextResponse(withChalk(shamanPage(world ?? coldShaman(storeCold))), { headers: HEADERS })
}

/** The Stores' move. &demo=1 plays the round's mock run, which saves nothing. */
async function stores(demo: boolean) {
  if (demo) return new NextResponse(withChalk(storesPage(demoStores())), { headers: HEADERS })
  const world = await loadStores().catch(failed)
  if (!world) return cold()
  return new NextResponse(withChalk(storesPage(world)), { headers: HEADERS })
}

/** The Wings: the Stores' finished crates, a room per strand. Placements are the Stores' own saves, so a crate placed
 * on the floor or here has left both. &demo=1 plays three sample rooms and saves nothing. */
async function wings(demo: boolean) {
  if (demo) return new NextResponse(withChalk(wingsPage(demoWings())), { headers: HEADERS })
  let placed: Record<string, Placement> = {}
  try {
    const { latestDocs } = await import('@/lib/board/store')
    placed = ((await latestDocs('council')).stores ?? {}) as Record<string, Placement>
  } catch { placed = {} }
  const world = await loadWings(placed)
  if (!world) return new NextResponse('The crates could not be loaded. Try again in a minute.', { status: 503 })
  return new NextResponse(withChalk(wingsPage(world)), { headers: HEADERS })
}
