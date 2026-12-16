/** The work tickets, /board/work: the queue the lanes hold, owner only — each open ticket with its lane and state, and a
 *  steer or hold from the page. The steer door takes his sign-in (POST /api/work/:id/steer allows the board owner), so the
 *  page moves work without a token; claim, done and close do not, and stay with a session or the MCP (`close_ticket`).
 *  The tickets live in the work store, not in board_data.json, so this page reads them from the store itself. No @page
 *  annotation on purpose, so the route registry stays as it was. */
import Link from 'next/link'
import { getCurrentPlayer } from '@/lib/auth'
import { isBoardOwner } from '@/lib/board/owner'
import { db } from '@/lib/db'
import { WorkTickets, type Ticket } from './work'

export const dynamic = 'force-dynamic'

/** The states still in flight: a ready ticket waits for a lane to claim it, held rests with its reason, claimed has a
 *  crew, and failed waits on a review. Done tickets leave the page. */
const OPEN = ['ready', 'held', 'claimed', 'failed'] as const

export default async function WorkPage() {
  const owner = await isBoardOwner()
  if (!owner) return locked(!(await getCurrentPlayer()))
  const rows = await db.workTicket.findMany({
    where: { state: { in: [...OPEN] } },
    orderBy: [{ createdAt: 'asc' }],
    take: 200,
    select: { id: true, title: true, lane: true, lanes: true, state: true, claimedBy: true, attempts: true,
      result: true, createdAt: true, basis: true },
  })
  const tickets: Ticket[] = rows.map((r) => {
    const basis = (r.basis ?? null) as unknown as { brief?: unknown; hold?: unknown } | null
    return {
      id: r.id,
      title: r.title,
      lane: r.lane,
      lanes: r.lanes,
      state: r.state,
      claimedBy: r.claimedBy,
      attempts: r.attempts,
      result: r.result,
      createdAt: r.createdAt.toISOString(),
      brief: typeof basis?.brief === 'string' ? basis.brief : '',
      hold: typeof basis?.hold === 'string' ? basis.hold : '',
    }
  })
  const ready = tickets.filter((t) => t.state === 'ready').length
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <header className="mb-6 space-y-2">
        <Link className="text-sm text-zinc-500 hover:text-white" href="/board/handover">
          ← The handover notes
        </Link>
        <h1 className="text-3xl font-semibold">The work tickets</h1>
        <p className="text-sm text-zinc-400">
          {tickets.length} open, {ready} ready. A ready ticket waits for a lane; steer it to say where it goes, or hold it
          while it should not run. Claiming, finishing and closing stay with a session, which signs them with the council
          token.
        </p>
      </header>
      <WorkTickets tickets={tickets} />
    </main>
  )
}

/** Not the owner: the same words as the Foundry door, with the sign-in link only when he is not signed in at all. */
function locked(showSignIn: boolean) {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="mb-4 text-3xl font-semibold">The work tickets</h1>
      <p className="text-sm">
        The queue is reserved for the Council Board owner.{' '}
        {showSignIn && (
          <Link className="underline" href="/login?returnTo=%2Fboard%2Fwork">
            Sign in
          </Link>
        )}
      </p>
    </main>
  )
}
