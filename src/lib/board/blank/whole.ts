/**
 * Carry someone's words across whole, and prove it (Quest 1, Grow Up, the Shaman's capacity).
 *
 * Notes a person gave the council sat in a built file and not in the store. Before the file goes, each note becomes a
 * record with every field it had, and `lost` names every note that is not in the store letter for letter. A summary, a
 * trim or a "near enough" match counts as lost: the words are theirs.
 */
import { createHash } from 'node:crypto'

export interface Note { text: string; record: string; [field: string]: unknown }
export interface NoteDoc { collection: 'records'; docId: string; data: { kind: 'steer-note'; name: string; body: string; path: string; status: 'recorded' } }

/** The note as one string, its fields in one order. JSON quotes each part, so no two notes can share it. */
const whole = (note: Note) => JSON.stringify(Object.entries(note).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))

/** The id comes from the note itself, so carrying twice writes the same record. */
export function carry(notes: Note[]): NoteDoc[] {
  return notes.map((note) => {
    const docId = `steer-note-${createHash('sha256').update(whole(note)).digest('hex').slice(0, 16)}`
    return { collection: 'records', docId, data: { kind: 'steer-note', name: `steer-note/${docId}`, path: `board/steer-notes/${docId}.json`,
      status: 'recorded', body: JSON.stringify(note) } }
  })
}

/** The notes back out of the store, in the shape the page reads. A record that does not parse is left out, so `lost` names it. */
export function notesIn(records: Record<string, { kind?: unknown; body?: unknown } | null>): Note[] {
  return Object.values(records).flatMap((r) => {
    if (r?.kind !== 'steer-note' || typeof r.body !== 'string') return []
    try {
      const n = JSON.parse(r.body)
      return n && typeof n.text === 'string' && typeof n.record === 'string' ? [n as Note] : []
    } catch { return [] }
  })
}

export function lost(notes: Note[], held: Note[]): Note[] {
  const has = new Set(held.map(whole))
  return notes.filter((n) => !has.has(whole(n)))
}
