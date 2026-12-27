/** @page /board/surveyor @permissions owner
 * @ui-bible global-user-ui-bible-v0-1
 * @ui-bible global-user-ui-bible-living-grammar-010-mobile-author-refine-001
 * Visual source selection: record:surveyor-visual-source-selection-growup-001.
 * The shared frame and tokens are the implementation source. Sheet 003 is a
 * scoped candidate for author comparison, not an approved asset binding.
 * Oddboro's shared farm, projected from the same live headless ticket and BAR records.
 */
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { isBoardOwner } from '@/lib/board/owner'
import { MOVE_LABEL, type Move } from '@/lib/board/move-rules'
import { readSurveyor, PAGE_SIZE, STATES, type SurveyState } from '@/lib/keepers/surveyor-read'
import { LANES } from '@/lib/work/lanes'
import { workerHref } from '@/lib/work/worker'
import { WorkersFrame } from '../workers/frame'

export const dynamic = 'force-dynamic'
type Query = { lane?: string; state?: string; page?: string }
const moveName = (m: string) => MOVE_LABEL[m as Move] ?? m
const marks = { picked: '◉', ripe: '✿', growing: '♧', weeded: '≋', 'never planted': '□' } as const
const soilLabel = (crop: string, gaps: number) => crop === 'never planted' ? (gaps ? 'untilled' : 'tilling unverified') : crop
const href = (lane: string | undefined, state: SurveyState, page = 1) =>
  '/board/surveyor?' + new URLSearchParams({ ...(lane ? { lane } : {}), state, page: String(page) })

export default async function SurveyorPage({ searchParams }: { searchParams: Promise<Query> }) {
  if (!(await isBoardOwner())) notFound()
  const q = await searchParams
  const lane = LANES.find(l => l === q.lane)
  const state = STATES.find(s => s === q.state) ?? 'active'
  const raw = Number(q.page)
  const page = Number.isSafeInteger(raw) && raw > 0 ? Math.min(raw, 10000) : 1
  const map = await readSurveyor(lane, state, page)
  const pages = Math.max(1, Math.ceil(map.total / PAGE_SIZE))
  const groups = [...new Set(map.plots.map(p => p.lane))]
  const count = (name: string) => map.counts
    .filter(c => (!lane || c.lane === lane) && c.state === name)
    .reduce((n, c) => n + c._count._all, 0)
  return <WorkersFrame>
    <nav className="flex flex-wrap gap-3"><Link href="/board/workers">Workers</Link><Link href="/board/surveyor">Surveyor</Link></nav>
    <header className="surveyor-header"><h1 className="ub-title" style={{ fontSize: 26 }}>The Living Surveyor Map</h1>
      <p className="ub-quiet">Oddboro · shared headless farm · read only</p>
      <p className="ub-quiet">Read at {map.asOf.slice(0, 16).replace('T', ' ')} UTC. <Link href={href(lane, state, page)}>Refresh</Link></p></header>
    <section className="surveyor-overlook ub-panel" aria-label="Farm overlook">
      <div className="surveyor-overlook__heading">
        <div><p className="surveyor-kicker">The farm at a glance</p><h2 className="ub-title">Where work is alive</h2></div>
        <p className="ub-quiet">Tickets, move receipts, live</p>
      </div>
      <div className="surveyor-overlook__counts" aria-label="Ticket counts">
        <span><strong>{count('claimed')}</strong> tended</span>
        <span><strong>{count('held')}</strong> held</span>
        <span><strong>{count('ready')}</strong> ready</span>
      </div>
      <details className="surveyor-lanes"><summary>Choose a lane · {lane ?? 'All lanes'}</summary>
      <div className="grid grid-cols-2 gap-2">
        <Link href={href(undefined, state)} aria-current={!lane ? 'page' : undefined} className="surveyor-lane">All lanes</Link>
        {LANES.map(l => {
          const n = (s: string) => map.counts.find(c => c.lane === l && c.state === s)?._count._all ?? 0
          return <Link key={l} href={href(l, state)} aria-current={lane === l ? 'page' : undefined} className="surveyor-lane">
            <strong>{l}</strong><p className="ub-quiet">{n('claimed')} claimed · {n('ready')} ready · {n('held')} held</p>
          </Link>
        })}
      </div></details>
    </section>
    <nav aria-label="Ticket state" className="flex flex-wrap gap-3">{STATES.map(s =>
      <Link key={s} href={href(lane, s)} aria-current={s === state ? 'page' : undefined}
        className={s === state ? 'font-bold underline' : 'underline'}>{s}</Link>)}</nav>
    <p className="ub-quiet surveyor-note">{map.total} tickets in this view · Page {page} of {pages}. Crop state and work state are separate.</p>
    {map.plots.length === 0 && <p className="ub-panel">No plots on this page.</p>}
    {groups.map(l => <section key={l} className="surveyor-bed flex flex-col gap-3" aria-label={`${l} plots`}>
      <h2 className="ub-title surveyor-bed__title">{l} · {map.plots.filter(p => p.lane === l).length} plots on this page</h2>
      {map.plots.filter(p => p.lane === l).map(p => {
        const crop = p.replay?.ending ?? 'unknown'
        const hot = p.state === 'held' || p.blockers.some(b => b.open === true)
        const soil = soilLabel(crop, p.gaps.length)
        return <details key={p.id}
          className={`surveyor-plot surveyor-plot--${hot ? 'blocked' : crop.replace(/\s+/g, '-')}`}
          data-crop={crop} data-work={p.state}>
          <summary className="surveyor-plot__front">
            <span className="surveyor-plot__sigil" aria-hidden="true">{hot ? '◆' : p.replay ? marks[p.replay.ending] : '?'}</span>
            <span className="surveyor-plot__story">
              <strong>{p.title}</strong>
              <span className="surveyor-plot__status">{soil} · {p.state}{hot ? ' · attention needed' : ''}
                {p.claim ? ` · ${p.claim.worker?.name ?? 'unnamed worker'}${p.claim.live ? '' : ' (lease expired)'}` : ''}</span>
              <span className="surveyor-plot__next">{p.frames.find(f => f.frame === 'root') ? `Next: ${moveName(p.frames.find(f => f.frame === 'root')!.next)}` : 'Next move unknown'}</span>
            </span>
          </summary>
          <div className="surveyor-plot__inside flex flex-col gap-3">
            <p className="ub-quiet">{p.id}</p>
            <p>Last move: {p.lastMove ? moveName(p.lastMove) : p.replay ? 'none' : 'unknown'} · Holder: {p.claim?.holder ?? p.claimedBy ?? 'none recorded'}</p>
            {p.incomplete.map(s => <p key={s}>{s}</p>)}
            {p.replay?.broke.map(s => <p key={s}>{s}</p>)}
            {p.replay && <p>{p.replay.moves} current moves · {p.replay.oldMoves} composted · {p.replay.refused.length} refused farm acts</p>}
            <p>{p.laneEligible ? 'Lane contract permits entry' : 'Lane contract blocks entry'}{p.gaps.length ? ` · missing: ${p.gaps.join(', ')}` : ''}. Not a till receipt; the canonical till rule is still unshipped.</p>
            {p.claim && <p>Work loop: {p.claim.stage ? moveName(p.claim.stage) : 'no open stage'} · {p.claim.lane}
              {p.claim.worker && <> · <Link href={workerHref(p.claim.worker.name)}>{p.claim.worker.name}</Link></>}</p>}
            <div><h3 className="ub-title">Strategy · canonical next moves</h3>
              {p.frames.map(f => <div key={f.frame}><strong>{f.frame}: {moveName(f.next)}</strong>
                <ul className="list-disc pl-5">{f.needs.map(n => <li key={n}>{n}</li>)}</ul></div>)}
            </div>
            <div><h3 className="ub-title">Blockers & opportunities</h3>
              {p.holdReason && <p>Hold: {p.holdReason}{p.holdReason === 'owner-choice' ? ' · Council owner decision' : ''}</p>}
              {p.state === 'held' && !p.holdReason && <p>Held; reason not established by this read.</p>}
              {p.graphIncomplete.map(s => <p key={s}>Incomplete: {s}</p>)}
              {p.blockers.length === 0 && <p>No incoming dependency in this read.</p>}
              {p.blockers.map(b => <p key={b.node}>Waits on {b.title} · {b.open === true ? 'open' : b.open === false ? 'resolved' : 'unknown'} · {b.lane ? `ticket lane: ${b.lane}` : 'authority unestablished'}</p>)}
              {p.unblocks.map(b => <p key={b.node}>Unblocks {b.title} · {b.open === true ? 'open' : b.open === false ? 'resolved' : 'unknown'}</p>)}
              {p.serves === null || p.serves.length >= 100 ? <p>Campaign links incomplete.</p> : null}
              {p.serves?.map(s => <p key={s.node}>Serves {s.node}</p>)}
            </div>
            {p.replay && <details><summary>Farm replay evidence</summary><ul className="list-disc pl-5">
              {p.replay.log.map((s, i) => <li key={i}>{s}</li>)}
              {p.replay.refused.map((r, i) => <li key={`refused-${i}`}>{r.day} {r.what}: {r.why}</li>)}
            </ul></details>}
          </div>
        </details>
      })}
    </section>)}
    <aside className="surveyor-legend" aria-label="Map key"><strong>Reading the ground</strong>
      <span>◆ needs attention</span><span>✿ ripe</span><span>♧ growing</span><span>□ unplanted</span>
      <small>These signs summarize existing receipts. Open a plot to inspect its evidence.</small>
    </aside>
    <nav aria-label="Pages" className="flex justify-between gap-4">
      {page > 1 && <Link href={href(lane, state, page - 1)}>Previous</Link>}
      {page < pages && <Link href={href(lane, state, page + 1)}>Next</Link>}
    </nav>
  </WorkersFrame>
}
