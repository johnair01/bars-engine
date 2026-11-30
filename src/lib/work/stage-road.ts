/**
 * The restock road (Wendell, 2026-11-26, board row rr-road-look-2, answer B: "File now, under caps"). When the Claude
 * lane is empty, the tick walks one strand one stage along the edges in six-faces-council `council/pipeline.yaml`
 * (`next`, `on_fail`, council #1600) and files that stage as a ready ticket with sourceKey `stage:<strand>:<stage>:<round>`.
 * A strand's state is its newest done stage ticket, so no table and no record kind is added (pass
 * restock-road-ouroboros-2026-11-26, Architect). Pure functions only; tick.ts reads the tickets and files the result.
 */
export const STAGES = ['intake', 'spec', 'clarify', 'falsify', 'assets', 'plan', 'analyze', 'build', 'verify', 'ship', 'close'] as const
export type Stage = (typeof STAGES)[number]

/** A copy of the edges in council/pipeline.yaml. `next: none` is null. */
export const EDGES: Record<Stage, { next: Stage | null; onFail: Stage }> = {
  intake: { next: 'spec', onFail: 'intake' },
  spec: { next: 'clarify', onFail: 'intake' },
  clarify: { next: 'falsify', onFail: 'spec' },
  falsify: { next: 'assets', onFail: 'spec' },
  assets: { next: 'plan', onFail: 'spec' },
  plan: { next: 'analyze', onFail: 'spec' },
  analyze: { next: 'build', onFail: 'plan' },
  build: { next: 'verify', onFail: 'plan' },
  verify: { next: 'ship', onFail: 'build' },
  ship: { next: 'close', onFail: 'verify' },
  close: { next: null, onFail: 'close' },
}

/** The strands he has said yes to, and the stage a strand with no stage ticket starts at. */
export const ROAD_STRANDS: { strand: string; start: Stage }[] = [
  { strand: 'chapter1-demo', start: 'assets' },
]
export const STAGE_COST_USD = 1.25
/** A stage redirected this many times in a row posts a stop card instead of looping (pass, Turn 5). */
export const STAGE_STOP_AFTER = 3

export const stageKey = (strand: string, stage: Stage, round: number) => `stage:${strand}:${stage}:${round}`
export function parseStageKey(k: string): { strand: string; stage: Stage; round: number } | null {
  const m = /^stage:([^:]+):([a-z]+):(\d+)$/.exec(k)
  return m && (STAGES as readonly string[]).includes(m[2]) ? { strand: m[1], stage: m[2] as Stage, round: Number(m[3]) } : null
}

type StageTicket = { sourceKey: string; state: string; result?: string | null; createdAt: Date }

/** A done ticket whose result starts "redirect" or "fail" sends the strand back along on_fail. */
export const turnedBack = (result?: string | null) => /^\s*(redirect|fail)/i.test(result ?? '')

/** Pure: the stage to file for one strand, or null (open work, finished, or three redirects in a row). */
export function nextStage(strand: string, start: Stage, tickets: StageTicket[]): { stage: Stage; round: number } | { stop: true } | null {
  const mine = tickets.map(t => ({ t, k: parseStageKey(t.sourceKey) })).filter(x => x.k && x.k.strand === strand) as { t: StageTicket; k: NonNullable<ReturnType<typeof parseStageKey>> }[]
  if (mine.some(x => ['ready', 'claimed', 'held'].includes(x.t.state))) return null // one open per strand
  const done = mine.filter(x => x.t.state === 'done').sort((a, b) => b.t.createdAt.getTime() - a.t.createdAt.getTime())
  const last = done[0]
  if (!last) return { stage: start, round: 1 }
  const back = turnedBack(last.t.result)
  if (back) {
    const run = done.findIndex(x => !turnedBack(x.t.result))
    if ((run < 0 ? done.length : run) >= STAGE_STOP_AFTER) return { stop: true }
  }
  const stage = back ? EDGES[last.k.stage].onFail : EDGES[last.k.stage].next
  return stage ? { stage, round: Math.max(...mine.filter(x => x.k.stage === stage).map(x => x.k.round), 0) + 1 } : null
}

/** Pure: the ticket draft for a stage. Its brief tells the worker to recheck state when it claims (the guard against a second consumer). */
export function stageDraft(strand: string, stage: Stage, round: number, now: Date) {
  return {
    sourceKey: stageKey(strand, stage, round),
    title: `Walk the ${strand} road: ${stage} (round ${round})`,
    brief: [
      `The tick found the Claude lane empty and walked strand ${strand} to its "${stage}" stage (pipeline edges, council/pipeline.yaml).`,
      'Before building, recheck: run python3 council/tools/preflight.py ' + strand + ', read its open tickets, draft pull requests and open looks, and close this ticket "stale: <why>" if the stage is already done or a thread owns it.',
      `Otherwise do the "${stage}" stage as preflight names it, and end in a look row with a picture for him. Close with a result starting "redirect" if his look turns the stage back, so the road follows on_fail.`,
      'Silence files crew work toward a live goal, never a question for him. Stay under the $5 a day cap (position self-start-daily-cap-5usd).',
    ].join('\n'),
    basis: { rows: [], answer: 'tick', label: 'Restock road', steer: '', savedAt: now.toISOString(), costUsd: STAGE_COST_USD },
    lanes: ['claude' as const],
  }
}
