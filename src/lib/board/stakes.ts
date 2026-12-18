/**
 * Stakes for open rows (ticket cmxt97kiw08j1kv9noy28jfwj; source records/looks-as-play-wake-001 section 4).
 * Pure: from each open row's text and the `blocks` edges it makes, a stakes count and a timeout default.
 * Rule (board-eye-retune): silence never approves money, public posts, invites or permissions.
 */
export interface Stakes { tickets: number; looks: number; rows: number; other: number; total: number }
export type TimeoutDefault = 'hold' | 'keep-current' | 'take-recommended'
export interface StakesRead { stakes: Stakes; defaultOnTimeout: TimeoutDefault; defaultWhy: string }

/** Words that mean silence must never approve: spending, publishing, inviting, granting access. */
const NEVER_BY_SILENCE = /\b(pay|paid|spend|spent|budget|credits?|\$\d|refund|subscri\w*|price|purchase|buy|publish\w*|public|post (it|this|to)|announce\w*|launch|invit\w*|permission\w*|access|grant\w*|token|secret|delete|merge)\b/i

export function stakesOf(blockedNodes: string[]): Stakes {
  const s: Stakes = { tickets: 0, looks: 0, rows: 0, other: 0, total: 0 }
  for (const n of blockedNodes) {
    if (n.startsWith('ticket:')) s.tickets++
    else if (n.startsWith('row:') && /look/i.test(n)) s.looks++
    else if (n.startsWith('row:')) s.rows++
    else s.other++
    s.total++
  }
  return s
}

export function defaultFor(q: string, stakes: Stakes): { defaultOnTimeout: TimeoutDefault; defaultWhy: string } {
  if (NEVER_BY_SILENCE.test(q)) return { defaultOnTimeout: 'hold', defaultWhy: 'Money, public posts, invites and permissions are never approved by silence.' }
  if (stakes.tickets > 0) return { defaultOnTimeout: 'keep-current', defaultWhy: `It holds ${stakes.tickets} ticket(s); keep what is live and leave them held until he answers.` }
  return { defaultOnTimeout: 'take-recommended', defaultWhy: 'Nothing waits on it and no money, post, invite or permission is involved; the recommended option stands unless he flips it.' }
}

/** Fold the blocks edges (`row:<id>` -> blocked node) into per-question reads, ranked by total stakes then age. */
export function rankByStakes<Q extends { id: string; q: string; postedAt: string }>(
  questions: Q[], blocksOut: { fromNode: string; toNode: string }[],
): (Q & StakesRead)[] {
  const by = new Map<string, string[]>()
  for (const e of blocksOut ?? []) (by.get(e.fromNode) ?? by.set(e.fromNode, []).get(e.fromNode)!).push(e.toNode)
  return questions
    .map((q) => { const stakes = stakesOf(by.get(`row:${q.id}`) ?? []); return { ...q, stakes, ...defaultFor(q.q, stakes) } })
    .sort((a, b) => b.stakes.total - a.stakes.total || a.postedAt.localeCompare(b.postedAt))
}
