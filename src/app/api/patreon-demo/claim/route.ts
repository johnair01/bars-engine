/**
 * @route POST /api/patreon-demo/claim
 * @entity CAMPAIGN
 * @description A signed-in player claims a guest's return code. The guest's First Hearth recipe BAR (field rbar of the demo save)
 * becomes one real CustomBar with campaignRef "patreon" and the goal the guest chose, so /api/patreon/goals counts it. Claiming twice
 * changes nothing: the BAR id comes from the code.
 * @permissions signed-in player; the 12-character code is the capability to its save.
 * @example POST /api/patreon-demo/claim { "guest": "k3m9x2p7qa4c" } -> {"claimed":true,"barId":"rbar_...","goal":"hours"}
 * Answers: 200 { claimed, barId?, goal? } | 400 bad code | 401 not signed in | 404 no save under that code | 503 table not open yet.
 */
import { NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { cleanSave, GUEST_ID_RE } from '@/lib/patreon-demo/save'
import { parseRecipeBar, recipeBarId, RECIPE_BAR_REF } from '@/lib/patreon-demo/recipe-bar'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const player = await getCurrentPlayer()
  if (!player) return NextResponse.json({ error: 'Sign in to claim your return code' }, { status: 401 })
  const body = (await request.json().catch(() => null)) as { guest?: unknown } | null
  const guest = typeof body?.guest === 'string' ? body.guest : ''
  if (!GUEST_ID_RE.test(guest)) return NextResponse.json({ error: 'bad code' }, { status: 400 })
  let row
  try { row = await db.patreonDemoSave.findUnique({ where: { guestId: guest } }) } catch { return NextResponse.json({ error: 'The demo save is not open on this deployment yet' }, { status: 503 }) }
  const save = row ? cleanSave(row.data) : null
  if (!save) return NextResponse.json({ error: 'no save under that code' }, { status: 404 })
  const bar = parseRecipeBar(save.rbar)
  if (!bar) return NextResponse.json({ claimed: false })
  const id = recipeBarId(guest)
  const existing = await db.customBar.findUnique({ where: { id }, select: { id: true, creatorId: true } })
  if (existing && existing.creatorId !== player.id) return NextResponse.json({ error: 'That return code was claimed by another player' }, { status: 409 })
  if (!existing) {
    await db.customBar.create({
      data: {
        id, creatorId: player.id, title: bar.title, description: bar.description, type: 'vibe', reward: 1, visibility: 'private',
        status: 'active', rootId: id, campaignRef: RECIPE_BAR_REF, campaignGoal: bar.goalTitle, storyPath: 'first-hearth',
      },
    })
  }
  return NextResponse.json({ claimed: true, barId: id, goal: bar.goalKey })
}
