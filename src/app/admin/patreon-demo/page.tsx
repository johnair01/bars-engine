import { db } from '@/lib/db'
import { buildFunnel, startOfPacificDay } from '@/lib/patreon-demo/funnel'

/**
 * @page /admin/patreon-demo
 * @entity SYSTEM
 * @description Launch-day readout for the Patreon demo: how many guests reached each step, today and in total, and where they stopped.
 * @permissions admin (the admin layout checks the role)
 * @relationships reads PatreonDemoEvent, written by POST /api/patreon-demo/event
 * @dimensions WHO:admin, WHAT:SYSTEM
 * @example /admin/patreon-demo
 * @agentDiscoverable false
 */
export const dynamic = 'force-dynamic'

async function counts(since?: Date): Promise<Record<string, number>> {
  const rows = await db.patreonDemoEvent.groupBy({
    by: ['step'],
    where: since ? { createdAt: { gte: since } } : undefined,
    _count: { _all: true },
  })
  return Object.fromEntries(rows.map((r) => [r.step, r._count._all]))
}

export default async function PatreonDemoFunnelPage() {
  let funnel
  let failed = false
  try {
    const [today, total] = await Promise.all([counts(startOfPacificDay(new Date())), counts()])
    funnel = buildFunnel(today, total)
  } catch {
    failed = true
  }
  if (failed || !funnel) {
    return (
      <div className="max-w-xl">
        <h1 className="text-2xl font-bold text-white mb-2">Patreon demo funnel</h1>
        <p className="text-zinc-400">The counts table is not open on this deployment yet. It opens after the next migration runs.</p>
      </div>
    )
  }
  const opened = funnel[0].total
  const furthest = [...funnel].reverse().find((r) => r.total > 0)
  return (
    <div className="max-w-xl" data-testid="patreon-funnel">
      <h1 className="text-2xl font-bold text-white">Patreon demo funnel</h1>
      <p className="text-zinc-400 text-sm mt-1 mb-4">
        Each guest counts once per step. Today is your Pacific day. Nothing personal is kept.
      </p>
      {opened === 0 ? (
        <p className="text-zinc-300">Nobody has opened the demo yet.</p>
      ) : (
        <p className="text-zinc-300 mb-4" data-testid="patreon-funnel-summary">
          {opened} opened the demo. The furthest step anyone reached is “{furthest?.label}”.
        </p>
      )}
      <ol className="space-y-3">
        {funnel.map((r, i) => (
          <li key={r.key} data-step={r.key} className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-zinc-100 font-medium">{i + 1}. {r.label}</span>
              <span className="text-white text-xl font-bold tabular-nums" data-total>{r.total}</span>
            </div>
            <div className="mt-2 h-2 rounded bg-zinc-800 overflow-hidden" aria-hidden>
              <div className="h-full bg-amber-500" style={{ width: `${r.pctOfOpened}%` }} />
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-xs text-zinc-400">
              <span>Today <b className="text-zinc-200 tabular-nums" data-today>{r.today}</b></span>
              <span>{r.pctOfOpened}% of those who opened</span>
              {r.pctOfPrev !== null && <span>{r.pctOfPrev}% of the step before</span>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
