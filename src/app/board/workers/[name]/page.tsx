/**
 * @page /board/workers/:name
 * @entity PLAYER
 * @description One named worker: who named him, and his earlier work with what he made
 * @permissions owner
 * @params name:string (path, required) - The worker's name
 * @relationships reads the worker's claims, their moves and the move records signed by him
 * @ui-bible ui-aesthetic-sheet003-form-b  @ui-bible ui-aesthetic-sheet003-ornament-b
 * @ui-bible ui-aesthetic-sheet003-controls-b  @ui-bible global-user-ui-bible-v0-1
 */
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { isBoardOwner } from '@/lib/board/owner'
import { MOVE_LABEL, type Move } from '@/lib/board/move-rules'
import { db } from '@/lib/db'
import { readWorkerCard } from '@/lib/work/worker'
import { onDay, times, WorkersFrame } from '../frame'

export const dynamic = 'force-dynamic'

const named = (raw: string) => { try { return decodeURIComponent(raw) } catch { return raw } }

export default async function WorkerPage({ params }: { params: Promise<{ name: string }> }) {
  if (!(await isBoardOwner())) notFound()
  const card = await readWorkerCard(db, named((await params).name))
  if (!card) notFound()
  const { worker, namedBy, lines, visits } = card
  return (
    <WorkersFrame>
      <header className="ub-panel">
        <h1 className="ub-title" style={{ fontSize: 28 }}>{worker.name}</h1>
        {namedBy && <p>Named by {namedBy}.</p>}
        <p className="ub-quiet">Called {times(visits.length)}. To call {worker.name} back, say the name in a chat.</p>
        {lines.length > 0 && <p>Has grown in: {lines.map(l => l.line.replaceAll('_', ' ')).join(', ')}.</p>}
      </header>
      {visits.map(v => (
        <section key={v.claimId} className="ub-panel" aria-label={`${onDay(v.at)}, ${v.title}`}>
          <p className="ub-quiet" style={{ fontSize: 14 }}>{onDay(v.at)}{v.summoner && `, called by ${v.summoner}`}, in the {v.lane} lane</p>
          <h2 className="ub-title" style={{ marginTop: 4 }}>{v.title}</h2>
          <hr className="ub-rule" />
          {v.moves.length === 0 && <p>No move finished on this visit.</p>}
          {v.moves.map(m => (
            <div key={m.move} style={{ marginTop: 'var(--ui-s3)' }}>
              <h3 style={{ margin: 0, color: 'var(--ui-brass-hi)', fontSize: 16 }}>{MOVE_LABEL[m.move as Move] ?? m.move}</h3>
              <p style={{ overflowWrap: 'anywhere' }}>{m.summary}</p>
              {m.made.map(x => (
                <Link key={x.href} href={x.href} className="ub-button mt-2 inline-flex items-center no-underline">{x.title}</Link>
              ))}
            </div>
          ))}
        </section>
      ))}
    </WorkersFrame>
  )
}
