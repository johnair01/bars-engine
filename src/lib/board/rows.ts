/**
 * The council's rows, posted one document per row to the `rows` collection (six-faces-council docs/worklist-api.md).
 * A row is what a rows file in council/callsheets/rows holds: `kind` names its board list (a look's own `list` is its
 * strand, as on a step), the docId is its id, and `pass`
 * names the pass that posted it. The checks are schema/board-save.schema.json's `row` rule, the same ones
 * board/post_rows.py runs before it posts and the board page runs before it draws, so a row this refuses would also
 * have stopped land_rows.py or broken the page.
 */
export const ROW_LISTS = ['positions', 'questions', 'terms', 'causes', 'battles'] as const

/**
 * Wendell, 2026-12-13: "causes to name" turned into a landfill for whatever did not fit the ontology. A new causes row
 * names the ontology kind it belongs to; a thing that fits none becomes a ticket for the Sage, not a cause. A backfill
 * of an old row may still say so with `backfill: true`.
 */
/** Grace week (the same one as the MCP board gate): until this moment a cause with no ontology kind still posts, so the
 * ChatGPT lane's Heaven evidence posts and the lane packet can move to records first. */
export const CAUSE_ONTOLOGY_FROM = Date.parse('2026-12-21T00:00:00Z')
export const CAUSE_ONTOLOGY_KINDS = ['mark', 'alarm', 'ticket', 'record', 'lesson'] as const

const text = (v: unknown) => typeof v === 'string' && /\S/.test(v)
const faces = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every(f => typeof f === 'string')

export function rowErrors(data: Record<string, unknown>): string[] {
  const errors: string[] = []
  const list = data.kind as string
  if (!ROW_LISTS.includes(list as never)) return [`a row's kind (its board list) is one of ${ROW_LISTS.join(', ')}`]
  if (data.pass !== undefined && !text(data.pass)) errors.push('a row names the pass that posted it')
  if ('id' in data) errors.push('a row\'s id is its docId, not a field')
  if (data.lane !== undefined && typeof data.lane !== 'string') errors.push('lane is a string')
  if (list === 'positions') {
    // Wendell, 2026-11-11: no more positions on the board. A position goes to the council's position log
    // (six-faces-council council/position-log.jsonl, council/tools/position_log.py), where it records what it changed and
    // how to undo it. A backfill of an old row may still say so with `backfill: true`.
    if (data.backfill !== true) errors.push('positions no longer go on the board: log them with council/tools/position_log.py in six-faces-council')
    if (!(faces(data.faces) && text(data.pos))) errors.push('a position needs faces and pos')
  }
  if (list === 'questions') {
    // A lane receipt (receipt: true) carries its still and its lane instead of faces: it reports what a branch did,
    // so asking him to judge it does not need a face named. Every other question still names its faces.
    if (data.receipt === true) {
      if (!text(data.q)) errors.push('a receipt needs q, the line he reads first')
    } else if (!(faces(data.faces) && text(data.q))) errors.push('a question needs faces and q')
    const o = data.options
    if (!(Array.isArray(o) && o.length > 0 && o.every(x => x && typeof x === 'object' && !Array.isArray(x)
        && text((x as Record<string, unknown>).v) && typeof (x as Record<string, unknown>).label === 'string')))
      errors.push('a question needs options, each with v and label')
  }
  if (list === 'terms' && !(text(data.term) && typeof data.plain === 'string')) errors.push('a term needs term and plain')
  if (list === 'causes' && !text(data.desc)) errors.push('a cause needs desc')
  if (list === 'causes' && data.backfill !== true && Date.now() >= CAUSE_ONTOLOGY_FROM && !CAUSE_ONTOLOGY_KINDS.includes(data.ontology as never))
    errors.push(`a cause names its ontology kind (ontology: ${CAUSE_ONTOLOGY_KINDS.join(', ')}); a thing that fits none becomes a ticket for the Sage`)
  if (list === 'battles' && !(text(data.name) && Array.isArray(data.rounds))) errors.push('a battle needs name and rounds')
  if (data.copy !== undefined) errors.push(...copyErrors(data.copy))
  return errors
}

/** A look row's `copy`: the lines the board draws with a pencil beside each (voice-desk FR-014, at most twelve). */
export function copyErrors(copy: unknown): string[] {
  if (!Array.isArray(copy) || copy.length === 0 || copy.length > 12) return ['copy is a list of one to twelve lines']
  return copy.every(c => c && typeof c === 'object' && !Array.isArray(c)
      && text((c as Record<string, unknown>).line) && text((c as Record<string, unknown>).screen) && text((c as Record<string, unknown>).file))
    ? [] : ['each copy line needs line, screen and file']
}
