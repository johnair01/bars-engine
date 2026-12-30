import { describe, expect, it } from 'vitest'
import { WAITS_SOURCE, writeRowEdges } from '../edges-write'

const link = (id: string, toNode: string, source: string) => ({ id, fromNode: 'row:go-ground-look-3', toNode, kind: 'blocks', source })

/** Saves a row that names no blocker over these live links, and answers the ids the save retired. */
async function resave(live: ReturnType<typeof link>[], waitsOn: Record<string, string[]> = {}) {
  const retired: string[] = []
  const db = {
    boardEdge: { upsert: async () => {}, findMany: async () => live,
      updateMany: async ({ where }: { where: { id: { in: string[] } } }) => { retired.push(...where.id.in) } },
    workTicket: { findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
      where.id.in.map(id => ({ id, basis: { waits: { on: waitsOn[id] } } })) },
    boardDocHead: { findMany: async () => [] },
  } as never
  expect(await writeRowEdges(db, 'go-ground-look-3', { kind: 'questions', q: 'Is this how it should feel?' }, 'mcp')).toBeNull()
  return retired
}

describe('a row re-save and the holds that point out of it', () => {
  it('leaves a link a hold stored live', async () => {
    expect(await resave([link('e1', 'ticket:held', WAITS_SOURCE)])).toEqual([])
  })

  it('leaves a link live when the ticket still says it waits on the row, whoever wrote it', async () => {
    expect(await resave([link('e1', 'ticket:held', 'mcp')], { held: ['row:go-ground-look-3'] })).toEqual([])
  })

  it('still retires a link the row stopped naming and no ticket waits on', async () => {
    expect(await resave([link('e1', 'ticket:other', 'mcp')])).toEqual(['e1'])
  })
})
