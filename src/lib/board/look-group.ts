/**
 * Look groups (Wendell, 2026-11-29: "a way to merge them so I don't accidentally create contradictions, or by
 * composting them blocking work"). Several open looks that refine one idea carry the same `group` on their rows, the
 * id of the look that heads the group (the head has no `group` of its own). Pure rules; the store half is look-group-db.ts.
 *
 *  - An answer to one look carries to every open look in its group, and the group makes one ticket that names them all.
 *  - Composting one look of a group never kills the idea: its tickets move to the group's open survivor.
 *  - A look that supersedes older looks takes over their open tickets when it is answered.
 */
export interface LookRow { id: string; group?: unknown; supersedes?: unknown; look?: unknown }
export interface SaveDoc { choice?: unknown; choices?: unknown; steer?: unknown }

const isCompost = (d: SaveDoc) => /^Compost\./.test(typeof d.steer === 'string' ? d.steer.trim() : '')
const trailing = (id: string) => Number(/(\d+)$/.exec(id)?.[1] ?? 0)

/** The group an answered look belongs to: its own `group`, else its own id when others name it as head. */
export const groupKey = (row: { id: string; group?: unknown } | null, id: string): string =>
  typeof row?.group === 'string' && row.group.trim() ? row.group.trim() : id

export interface LookPlan {
  /** Open looks in the group that his answer covers (none for a compost). */
  carryTo: string[]
  /** Ticket owners to move: open tickets that name any of `from` move to `to`. */
  rehome: { from: string[]; to: string } | null
  /** True when a compost has a survivor, so the compost makes no ticket of its own. */
  skipTicket: boolean
}

/**
 * What an answer to `id` does to the rest of its group. `members` are the group's rows (head included, `id` too) and
 * `open` the ids among them with no answer yet. Superseded looks (the row's `supersedes`) hand their tickets over on
 * any answer that is not a compost.
 */
export function planLookSave(id: string, row: LookRow | null, doc: SaveDoc, members: LookRow[], open: Set<string>): LookPlan {
  const others = members.filter(m => m.id !== id)
  const openOthers = others.filter(m => open.has(m.id))
  const supersedes = Array.isArray(row?.supersedes) ? (row!.supersedes as unknown[]).filter((s): s is string => typeof s === 'string') : []
  if (isCompost(doc)) {
    if (!openOthers.length) return { carryTo: [], rehome: null, skipTicket: false }
    const head = groupKey(row, id)
    const survivor = openOthers.find(m => m.id === head) ?? openOthers.sort((a, b) => trailing(a.id) - trailing(b.id)).at(-1)!
    return { carryTo: [], rehome: { from: [id], to: survivor.id }, skipTicket: true }
  }
  return {
    carryTo: openOthers.map(m => m.id),
    rehome: supersedes.length ? { from: supersedes, to: id } : null,
    skipTicket: false,
  }
}

/** A ticket's basis after a move: the new owner joins `rows`, and `moved` keeps the paper trail. */
export function rehomedBasis(basis: unknown, from: string[], to: string, at: string): Record<string, unknown> {
  const b = { ...((basis ?? {}) as Record<string, unknown>) }
  const rows = Array.isArray(b.rows) ? (b.rows as string[]) : []
  const moved = Array.isArray(b.moved) ? (b.moved as unknown[]) : []
  return { ...b, rows: rows.includes(to) ? rows : [...rows, to], moved: [...moved, { from, to, at }] }
}

/** The line a ticket's brief gains when its look is composted or superseded, so a worker reads who carries the work now. */
export const rehomeLine = (from: string[], to: string) =>
  `\n\nUpdate: ${from.join(', ')} ${from.length > 1 ? 'were' : 'was'} composted or superseded. This work now rests on ${to}, which carries his answer; read ${to} for the latest look.`

/** A ticket's basis and brief after its group answers together: the covered looks join `rows`. */
export function groupedBasis(basis: unknown, covered: string[]): Record<string, unknown> {
  const b = { ...((basis ?? {}) as Record<string, unknown>) }
  const rows = Array.isArray(b.rows) ? (b.rows as string[]) : []
  return { ...b, rows: [...rows, ...covered.filter(c => !rows.includes(c))], group: covered }
}
export const groupedLine = (covered: string[]) =>
  `\n\nThis answer covers ${covered.length} related looks, answered together so they cannot contradict: ${covered.join(', ')}. Build them as one piece of work.`
