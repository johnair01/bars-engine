/**
 * The work loop gate at the MCP boundary (POST /api/mcp tools/call).
 *
 * One table classifies every registered tool: read tools, loop control tools and board management tools are open;
 * work tools go through the gate, and an unknown tool counts as work. The first gated set is the six work tools in
 * TOOL_TABLE below: put_live_files, put_kit_files, put_content, post_rows, post_board_docs and close_ticket.
 *
 * The mode is the server setting WORK_LOOP_GATE (set it in the deployment environment; no code change is needed):
 * - off (default): no validation, no record. An unset or unknown value counts as off.
 * - log-only: validate the loop and record a structured warning, but never block the call.
 * - refuse: refuse a missing or invalid loop before the tool runs, naming the next tool call to make.
 *
 * A loop is `{ticketId, claimId, fencingToken, moveId, move}`. It is valid when the claim is live, belongs to the
 * ticket, carries the same fencing token, and its move is the open move named by the loop.
 *
 * Reading log-only records: the gate writes one console.warn line per failed call, prefixed `[work-loop-gate] `;
 * everything after the prefix is one JSON object. On Vercel, open the deployment's Logs tab or run
 * `vercel logs <deployment-url>` and filter with `grep '\[work-loop-gate\]'`; locally, read the server terminal.
 * The record names the tool, category, unknownTool flag, ticketId, sessionId when the claim was found, claimId,
 * moveId, move, stage, missing fields, invalid fields, problem, and the next tool call to make (work_begin,
 * work_advance or work_finish). The stage stops at loop_missing, loop_invalid, claim_missing, claim_closed,
 * claim_ticket_mismatch, stale_fence, claim_expired, move_missing, move_mismatch, move_closed or loop_unverified.
 * An unknown or malformed loop value never blocks a call in log-only mode.
 */
import { LOOP_MOVES, loopMove, type LoopMove } from '@/lib/work/loop-rules'

export const WORK_LOOP_GATE_ENV = 'WORK_LOOP_GATE'
export type WorkGateMode = 'off' | 'log-only' | 'refuse'
export type ToolCategory = 'read' | 'loop-control' | 'board-management' | 'work'

/** The first set the gate checks. Unknown tools also count as work and go through the gate. */
export const GATED_TOOLS = [
  'put_live_files', 'put_kit_files', 'put_content', 'post_rows', 'post_board_docs', 'close_ticket',
] as const

/** One table for every tool the MCP server can publish. Unknown names fall back to work. */
export const TOOL_TABLE: Readonly<Record<string, ToolCategory>> = {
  // Read tools: open.
  asset_brief: 'read', asset_verify: 'read', bar_alignment: 'read', bar_charge_dry_run: 'read',
  book_manifest: 'read', book_quests: 'read', book_read: 'read', canon_lookup: 'read', capability_view: 'read',
  chatgpt_context: 'read', check_visible: 'read', claude_team_context: 'read', compose_sprite: 'read', gemini_context: 'read',
  extract_aesthetic_bar: 'read', faces_lens: 'read', find_records: 'read', foundry_file_read: 'read',
  frontier: 'read', whats_next: 'read', get_bar: 'read', get_bar_cultivation_contract: 'read', get_cultivation_fixture: 'read',
  graph_neighbors: 'read', graph_subgraph: 'read', greybox_audit: 'read', greybox_insert: 'read',
  greybox_recognize: 'read', greybox_transform: 'read', inheritance_check: 'read', lane_availability: 'read',
  practice_check: 'read',
  ledger_catalog: 'read', ledger_state: 'read', ledger_visitor_view: 'read', list_applicable_bar_moves: 'read',
  blockbench_check: 'read', list_assets: 'read', list_bars: 'read', list_books: 'read', list_kit_files: 'read', list_live_files: 'read',
  list_open: 'read', list_pictures: 'read', list_research_references: 'read', list_sprite_parts: 'read',
  list_tickets: 'read', look_record_dry_run: 'read', loop_checks: 'read', mechanic_eval: 'read',
  ontology_profile: 'read', pipeline_next: 'read', pipeline_status: 'read', play_read: 'read',
  query_custom_bars: 'read', read_answers: 'read', read_kit_file: 'read', read_live_file: 'read',
  read_picture: 'read', read_research_model: 'read', read_rows: 'read', read_sprite_part: 'read',
  read_ticket: 'read', resolve_asset: 'read', resolve_reference: 'read', search_bars: 'read',
  search_research: 'read', shaman_intake: 'read', show_look: 'read', deal_deck: 'read', ticket_check: 'read', whoami: 'read',
  worker_health: 'read', decision_queue: 'read',

  // Loop control tools: open.
  work_advance: 'loop-control', work_begin: 'loop-control', work_finish: 'loop-control', work_release: 'loop-control',

  // NPG-15: reads the ticket's move ledger; writes nothing.
  next_move: 'read', loop_status: 'read', loop_velocity: 'read',

  // Steven MVP: a signed-in player's own orientation. status reads their BARs; walk writes one BAR in their own account.
  orientation_status: 'read', orientation_walk: 'board-management',
  // The Commons computer: status reads the caller's own BARs; mark_weed writes one weed record as that player.
  computer_status: 'read', mark_weed: 'board-management',

  // oracle-route-01: reads the hexagram BAR pool; writes nothing.
  oracle_route: 'read',

  // Board management tools: open.
  amend_ticket: 'board-management', answer_look: 'board-management', answer_row: 'board-management',
  ask_look: 'board-management', fold_look: 'board-management', award_vibeulon: 'board-management', chatgpt_checkpoint: 'board-management',
  chatgpt_claim: 'board-management', chatgpt_complete: 'board-management', chatgpt_release: 'board-management',
  chatgpt_renew: 'board-management', claude_context: 'board-management', claude_team_checkpoint: 'board-management',
  claude_team_claim: 'board-management', claude_team_complete: 'board-management', claude_team_release: 'board-management',
  claude_team_renew: 'board-management', close_read: 'board-management', close_say: 'board-management',
  gemini_checkpoint: 'board-management', gemini_claim: 'board-management', gemini_complete: 'board-management',
  gemini_release: 'board-management', gemini_renew: 'board-management',
  satchel_insight_grant: 'board-management', attach_private_bar_photo: 'board-management',
  create_custom_bar: 'board-management', farm_world_change: 'board-management', farm_world_read: 'board-management',
  foundry_file_export_drive: 'board-management', foundry_file_finalize: 'board-management',
  foundry_file_put_chunk: 'board-management', foundry_file_verify: 'board-management', graph_backfill: 'board-management', graph_doctor: 'board-management',
  import_custom_bar: 'board-management', instantiate_environment: 'board-management', ledger_edit: 'board-management',
  invest_charge: 'board-management', open_campaign: 'board-management', checkout_test_player: 'board-management', recheckout_test_player: 'board-management', release_test_player: 'board-management', play_as_test_player: 'board-management', ledger_publish: 'board-management', log_move: 'board-management', play_say: 'board-management', play_record_reading: 'board-management',
  post_feedback: 'board-management', post_ticket: 'board-management', propose_bar_cross_link: 'board-management', publish_research_image: 'board-management',
  put_picture: 'board-management', open_upload: 'board-management', register_asset: 'board-management', blockbench_register: 'board-management', register_existing_bible_reference: 'board-management',
  remove_kit_file: 'board-management', remove_live_file: 'board-management', revert_kit_file: 'board-management',
  revert_live_file: 'board-management', steward_world: 'board-management', steer_ticket: 'board-management', reconcile_terminal_attribution: 'board-management',

  // First gated set: work tools.
  put_live_files: 'work', put_kit_files: 'work', put_content: 'work', post_rows: 'work', post_board_docs: 'work',
  close_ticket: 'work',

  // Granted extensions stay open until a later set names them.
  box_capabilities: 'read', box_status: 'read', box_logs: 'read',
  box_exec: 'board-management', box_gpu_capabilities: 'read', box_gpu_put_input: 'board-management',
  box_gpu_quote: 'board-management', box_gpu_submit: 'board-management', box_gpu_status: 'board-management',
  box_gpu_cancel: 'board-management', kaggle_list_tools: 'read', kaggle_call_tool: 'board-management',
  kaggle_profile: 'board-management', kaggle_receive: 'board-management',
}

export function gateMode(env: Record<string, string | undefined> = process.env): WorkGateMode {
  const raw = typeof env[WORK_LOOP_GATE_ENV] === 'string' ? env[WORK_LOOP_GATE_ENV].trim().toLowerCase() : ''
  if (raw === 'log-only' || raw === 'log_only' || raw === 'logonly') return 'log-only'
  if (raw === 'refuse' || raw === 'enforce') return 'refuse'
  return 'off'
}

export function toolCategory(name: string): { category: ToolCategory; known: boolean } {
  const known = Object.prototype.hasOwnProperty.call(TOOL_TABLE, name)
  return known ? { category: TOOL_TABLE[name], known: true } : { category: 'work', known: false }
}

export interface WorkLoopClaimRow {
  id: string
  ticketId: string
  sessionId: string
  fencingToken: number
  status: string
  leaseUntil?: Date | null
}
export interface WorkLoopMoveRow {
  id: string
  claimId: string
  ticketId: string
  move: string
  status: string
}
export interface WorkGateDb {
  workLoopClaim?: { findUnique: (args: { where: { id: string } }) => Promise<WorkLoopClaimRow | null> }
  workLoopMove?: { findUnique: (args: { where: { id: string } }) => Promise<WorkLoopMoveRow | null> }
}

export interface WorkGateRecord {
  event: 'work_loop_gate'
  at: string
  mode: WorkGateMode
  actor: string | null
  tool: string
  category: ToolCategory
  unknownTool: boolean
  ticketId: string | null
  sessionId: string | null
  claimId: string | null
  moveId: string | null
  move: string | null
  stage: string
  missing: string[]
  invalid: string[]
  problem: string
  next: 'work_begin' | 'work_advance' | 'work_finish'
}

export interface WorkGateInput {
  name: string
  args: Record<string, unknown>
  db: WorkGateDb
  env?: Record<string, string | undefined>
  now?: Date
  log?: (line: string) => void
  actor?: string | null
}

export interface GateToolResult {
  content: { type: 'text'; text: string }[]
  isError: boolean
}

const clip = (v: unknown, max: number): string => typeof v === 'string' ? v.trim().slice(0, max) : ''
const recordLine = (record: WorkGateRecord): string => `[work-loop-gate] ${JSON.stringify(record)}`

/**
 * Check one tools/call against the work loop gate. Returns null when the call passes or when the gate is off.
 * In log-only mode a failed check records one structured warning line and returns null, so the tool still runs.
 * In refuse mode a failed check returns an MCP tool error before lookTool and callTool run.
 */
export async function workLoopGate(input: WorkGateInput): Promise<GateToolResult | null> {
  const env = input.env ?? process.env
  const mode = gateMode(env)
  if (mode === 'off') return null
  const { category, known } = toolCategory(input.name)
  if (category !== 'work') return null

  const args = input.args && typeof input.args === 'object' && !Array.isArray(input.args) ? input.args : {}
  const argTicket = clip(args.id, 120) || clip(args.ticketId, 120) || null
  const raw = args.loop
  const missing: string[] = []
  const invalid: string[] = []
  let stage = 'loop_missing'
  let problem = ''
  let next: WorkGateRecord['next'] = 'work_begin'
  let ticketId: string | null = argTicket
  let sessionId: string | null = null
  let claimId: string | null = null
  let moveId: string | null = null
  let move: string | null = null

  const finish = (): GateToolResult | null => {
    const record: WorkGateRecord = {
      event: 'work_loop_gate', at: (input.now ?? new Date()).toISOString(), mode,
      actor: input.actor ?? null, tool: input.name, category, unknownTool: !known,
      ticketId, sessionId, claimId, moveId, move, stage, missing, invalid, problem, next,
    }
    try { (input.log ?? ((line: string) => console.warn(line)))(recordLine(record)) } catch { /* logging never blocks */ }
    if (mode === 'log-only') return null
    return {
      content: [{ type: 'text', text: `work loop gate refused ${input.name}: ${problem}. Call ${next} next.\n${JSON.stringify(record, null, 2)}` }],
      isError: true,
    }
  }

  if (raw === undefined || raw === null) {
    missing.push('loop')
    problem = `loop is missing; pass loop={ticketId, claimId, fencingToken, moveId, move} from work_begin`
    return finish()
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    missing.push('loop')
    invalid.push('loop')
    stage = 'loop_invalid'
    problem = 'loop must be an object with ticketId, claimId, fencingToken, moveId and move'
    return finish()
  }

  const loop = raw as Record<string, unknown>
  const rawTicket = clip(loop.ticketId, 120)
  const rawClaim = clip(loop.claimId, 120)
  const rawMoveId = clip(loop.moveId, 120)
  const rawMove = loop.move
  const rawFence = loop.fencingToken
  ticketId = rawTicket || argTicket
  claimId = rawClaim || null
  moveId = rawMoveId || null

  if (!rawTicket) missing.push('loop.ticketId')
  if (!rawClaim) missing.push('loop.claimId')
  if (!rawMoveId) missing.push('loop.moveId')
  if (rawMove === undefined || rawMove === null || clip(rawMove, 40) === '') missing.push('loop.move')
  if (rawFence === undefined || rawFence === null) missing.push('loop.fencingToken')

  if (rawFence !== undefined && rawFence !== null && !(typeof rawFence === 'number' && Number.isInteger(rawFence) && rawFence >= 0))
    invalid.push('loop.fencingToken')
  const canonicalMove: LoopMove | null = rawMove === undefined || rawMove === null ? null : loopMove(rawMove)
  if (rawMove !== undefined && rawMove !== null && clip(rawMove, 40) !== '' && !canonicalMove) invalid.push('loop.move')
  move = canonicalMove ?? (clip(rawMove, 40) || null)

  if (missing.length || invalid.length) {
    stage = missing.length && !invalid.length ? 'loop_missing' : 'loop_invalid'
    const parts = [
      missing.length ? `missing ${missing.join(', ')}` : '',
      invalid.length ? `invalid ${invalid.join(', ')}` : '',
    ].filter(Boolean)
    problem = `${parts.join('; ')}; pass loop={ticketId, claimId, fencingToken, moveId, move} from work_begin`
    return finish()
  }

  const claimIdValue = rawClaim
  const moveIdValue = rawMoveId
  const fenceValue = rawFence as number
  try {
    const claim = input.db.workLoopClaim?.findUnique ? await input.db.workLoopClaim.findUnique({ where: { id: claimIdValue } }) : null
    if (!claim) {
      stage = 'claim_missing'; problem = `claim ${claimIdValue} was not found`; return finish()
    }
    sessionId = typeof claim.sessionId === 'string' ? claim.sessionId : null
    ticketId = rawTicket
    if (claim.status !== 'active') {
      stage = 'claim_closed'; problem = `claim ${claimIdValue} is ${claim.status || 'not active'}`; return finish()
    }
    if (claim.ticketId !== rawTicket) {
      stage = 'claim_ticket_mismatch'; problem = `claim ${claimIdValue} belongs to ticket ${claim.ticketId}, not ${rawTicket}`; return finish()
    }
    if (claim.fencingToken !== fenceValue) {
      stage = 'stale_fence'; problem = `fencingToken ${fenceValue} does not match claim ${claimIdValue} (${claim.fencingToken})`; return finish()
    }
    if (claim.leaseUntil instanceof Date && claim.leaseUntil.getTime() <= (input.now ?? new Date()).getTime()) {
      stage = 'claim_expired'; problem = `claim ${claimIdValue} lease expired`; return finish()
    }

    const moveRow = input.db.workLoopMove?.findUnique ? await input.db.workLoopMove.findUnique({ where: { id: moveIdValue } }) : null
    if (!moveRow) {
      stage = 'move_missing'; problem = `move ${moveIdValue} was not found`; return finish()
    }
    move = moveRow.move
    next = moveRow.move === 'showUp' ? 'work_finish' : 'work_advance'
    if (moveRow.claimId !== claimIdValue || moveRow.ticketId !== rawTicket) {
      stage = 'move_mismatch'; problem = `move ${moveIdValue} does not belong to claim ${claimIdValue} on ticket ${rawTicket}`; return finish()
    }
    if (moveRow.status !== 'open') {
      stage = 'move_closed'; problem = `move ${moveIdValue} is ${moveRow.status || 'not open'}`; return finish()
    }
    if (moveRow.move !== canonicalMove) {
      stage = 'move_mismatch'; problem = `move ${moveIdValue} is ${moveRow.move}, not ${canonicalMove}`; return finish()
    }
    return null
  } catch {
    stage = 'loop_unverified'
    problem = `could not verify loop ${claimIdValue} against the work loop store`
    return finish()
  }
}

export const LOOP_MOVE_NAMES: readonly string[] = LOOP_MOVES
