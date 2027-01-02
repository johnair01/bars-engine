/**
 * @page /board/workers
 * @entity PLAYER
 * @description Every named worker who has taken a ticket, the last called first
 * @permissions owner
 * @relationships reads work claims by the worker's player id
 * @ui-bible ui-aesthetic-sheet003-form-b  @ui-bible global-user-ui-bible-v0-1
 */
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { isBoardOwner } from '@/lib/board/owner'
import { db } from '@/lib/db'
import { listWorkers, workerHref } from '@/lib/work/worker'
import { onDay, times, WorkersFrame } from './frame'

export const dynamic = 'force-dynamic'

export default async function WorkersPage() {
  if (!(await isBoardOwner())) notFound()
  const workers = await listWorkers(db)
  return (
    <WorkersFrame>
      <h1 className="ub-title" style={{ fontSize: 26 }}>Workers</h1>
      <Link href="/board/surveyor" className="ub-panel block no-underline">The Living Surveyor Map · shared farm</Link>
      {workers.length === 0 && <div className="ub-panel"><p>No one has been called by name yet.</p></div>}
      {workers.map(w => (
        <Link key={w.name} href={workerHref(w.name)} className="ub-panel block no-underline">
          <h2 className="ub-title">{w.name}</h2>
          <p className="ub-quiet">Called {times(w.visits)}. Last here {onDay(w.last)}.</p>
        </Link>
      ))}
    </WorkersFrame>
  )
}
