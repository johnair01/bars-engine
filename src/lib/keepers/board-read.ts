/**
 * Reads a ticket and its logged moves from the Council Board for a keeper's replay. It can call three read tools and
 * nothing else, so a replay cannot write to the board.
 */
import { movesFrom, type RealTicket } from './replay'

const READS = ['read_ticket', 'find_records', 'read_rows'] as const
export type Call = (tool: (typeof READS)[number], args: Record<string, unknown>) => Promise<unknown>
const FIND_MAX = 100, READ_MAX = 40

export function boardCall(url = 'https://bars-engine.vercel.app/api/mcp', token = process.env.COUNCIL_MENU_TOKEN || 'x'): Call {
  return async (tool, args) => {
    if (!READS.includes(tool)) throw new Error(`${tool} is not a read`)
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      signal: AbortSignal.timeout(30_000),
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`The board answered ${res.status} to ${tool}`)
    const json = /^(event|data):/.test(text) ? text.split('\n').find((l) => l.startsWith('data:'))!.slice(5) : text
    const { result, error } = JSON.parse(json)
    if (error || result?.isError) throw new Error(`The board refused ${tool}: ${error?.message ?? result.content[0].text}`)
    return JSON.parse(result.content[0].text)
  }
}

export async function readTicket(id: string, call: Call): Promise<RealTicket> {
  const { ticket } = await call('read_ticket', { id }) as { ticket: { title: string; state: string; doneAt?: string | null } }
  const found = Object.values(await call('find_records', { query: `move-${id}`, limit: FIND_MAX }) as Record<string, unknown>)
    .find(Array.isArray) as { docId: string }[] | undefined
  if (!found) throw new Error('The board answered no list of records')
  // A full page may hide moves, and a replay with moves missing would be wrong without saying so.
  if (found.length >= FIND_MAX) throw new Error(`${id} has ${FIND_MAX} records or more, and the board lists no further`)
  const ids = found.map((h) => h.docId).filter((d) => d.startsWith(`move-${id}-`))
  const records: Record<string, unknown> = {}
  for (let i = 0; i < ids.length; i += READ_MAX) {
    const { docs } = await call('read_rows', { collection: 'records', ids: ids.slice(i, i + READ_MAX) }) as { docs: Record<string, unknown> }
    Object.assign(records, docs)
  }
  const missing = ids.filter((d) => !records[d])
  if (missing.length) throw new Error(`The board did not answer ${missing.join(', ')}`)
  return { id, title: ticket.title, state: ticket.state, doneAt: ticket.doneAt ?? null, moves: movesFrom(id, records) }
}
