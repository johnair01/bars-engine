/**
 * The restock road (Wendell, 2026-11-26, board row rr-road-look-2, answer B: "File now, under caps"). Every tick reads
 * each yes-strand's callsheet from the content store, finds the first design stage it lacks, and files that stage as a
 * ready ticket with sourceKey `stage:<strand>:<stage>:<round>`. The stage list is the router's, the one
 * `council/tools/next_stage.py` (and so preflight.py) names: intake, game frame, spec, roles, falsify, assets, art
 * (2026-12-01: the old copy of council/pipeline.yaml's eleven stages had no game frame and started chapter1-demo at
 * assets). The callsheet is the state, so no table is added. Pure functions only; tick.ts reads and files the result.
 */
export const STAGES = ['intake', 'game frame', 'spec', 'roles', 'falsify', 'assets', 'art'] as const
export type Stage = (typeof STAGES)[number]

/** The strands he has said yes to. A strand whose callsheet has every stage is ready to build and gets no ticket. */
export const ROAD_STRANDS: string[] = ['chapter1-demo']

/** Standing guidance a stage ticket carries for one strand, keyed `<strand>:<stage>` (his rulings the stage must honour). */
export const STAGE_NOTES: Record<string, string> = {
  'chapter1-demo:spec': 'Add the Heaven sect to calrunia/world.yaml and carry the chapter1 route past the ship, per his cd-end-look-1 C: "inside the sect after a trainee walk".',
}
export const STAGE_COST_USD = 1.25
/** A stage ticketed this many times with its line still missing stops instead of looping. */
export const STAGE_STOP_AFTER = 3

export const slug = (stage: Stage) => stage.replace(' ', '-')
export const stageKey = (strand: string, stage: Stage, round: number) => `stage:${strand}:${slug(stage)}:${round}`
export function parseStageKey(k: string): { strand: string; stage: Stage; round: number } | null {
  const m = /^stage:([^:]+):([a-z-]+):(\d+)$/.exec(k)
  const stage = m ? STAGES.find(x => slug(x) === m[2]) : undefined
  return m && stage ? { strand: m[1], stage, round: Number(m[3]) } : null
}

/**
 * Pure: the first design stage a callsheet lacks, or null when every stage has its line. Presence only: the intake needs
 * a `## Intake` section, the others a `## Pipeline` line (`- spec: <path>`), and assets is met by an art line as in
 * next_stage.py. The worker's recheck (preflight.py) runs the real checks and closes "stale" or redirects.
 */
export function missingStage(sheet: string): Stage | null {
  const pipe = /^## Pipeline\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(sheet)?.[1] ?? ''
  const has = (k: string) => new RegExp(`^\\s*[-*]?\\s*\\**${k}\\**:?\\**:?\\s*\\S`, 'm').test(pipe)
  for (const st of STAGES) {
    if (st === 'intake' ? !/^## Intake\b[^\n]*\n\s*\S/m.test(sheet) : st === 'assets' ? !has('assets') && !has('art') : !has(st)) return st
  }
  return null
}

type StageTicket = { sourceKey: string; state: string; result?: string | null; createdAt: Date }

/** Pure: the stage to file for one strand, or null (open work, ready to build) or a stop (three tickets, stage still missing). */
export function nextStage(strand: string, sheet: string, tickets: StageTicket[]): { stage: Stage; round: number } | { stop: true } | null {
  const mine = tickets.map(t => ({ t, k: parseStageKey(t.sourceKey) })).filter(x => x.k && x.k.strand === strand) as { t: StageTicket; k: NonNullable<ReturnType<typeof parseStageKey>> }[]
  if (mine.some(x => ['ready', 'claimed', 'held'].includes(x.t.state))) return null // one open per strand
  const stage = missingStage(sheet)
  if (!stage) return null
  const tried = mine.filter(x => x.k.stage === stage).length
  return tried >= STAGE_STOP_AFTER ? { stop: true } : { stage, round: tried + 1 }
}
/** Pure: the ticket draft for a stage. Its brief tells the worker to recheck state when it claims (the guard against a second consumer). */
export function stageDraft(strand: string, stage: Stage, round: number, now: Date) {
  return {
    sourceKey: stageKey(strand, stage, round),
    title: `Walk the ${strand} road: ${stage} (round ${round})`,
    brief: [
      `The tick found the Claude lane empty and walked strand ${strand} to its "${stage}" stage (next_stage.py's order).`,
      'Before building, recheck: run python3 council/tools/preflight.py ' + strand + ', read its open tickets, draft pull requests and open looks, and close this ticket "stale: <why>" if the stage is already done or a thread owns it.',
      `Otherwise do the "${stage}" stage as preflight names it, and end in a look row with a picture for him. Write the stage's line into the strand's callsheet's Pipeline section (or its Intake section), so the next tick moves on.`,
      ...(STAGE_NOTES[`${strand}:${stage}`] ? [`Standing note: ${STAGE_NOTES[`${strand}:${stage}`]}`] : []),
      'Silence files crew work toward a live goal, never a question for him. Stay under the $5 a day cap (position self-start-daily-cap-5usd).',
    ].join('\n'),
    basis: { rows: [], answer: 'tick', label: 'Restock road', steer: '', savedAt: now.toISOString(), costUsd: STAGE_COST_USD },
    lanes: ['claude' as const],
  }
}
