import type { PrismaClient } from '@prisma/client'

const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted) :
  v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))
    .map(([k, x]) => [k, sorted(x)])) : v

/** Called only after log_move has written and read back a picked Show Up. */
export async function witnessPickedMove(db: Pick<PrismaClient, 'boardSave' | 'fruitMoveWitness'>, input: {
  moveRecordId: string; expectedData: Record<string, unknown>; ticketId: string
  sourceBarId: string; ownerPlayerId: string
}): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const row = await db.boardSave.findFirst({
    where: { board: 'council', collection: 'records', docId: input.moveRecordId },
    orderBy: { seq: 'desc' }, select: { id: true, data: true },
  })
  if (!row || JSON.stringify(sorted(row.data)) !== JSON.stringify(sorted(input.expectedData))) {
    return { ok: false, reason: 'The native move write was not read back at its exact content.' }
  }
  try {
    await db.fruitMoveWitness.create({ data: {
      moveRecordId: input.moveRecordId, boardSaveId: row.id, ticketId: input.ticketId,
      sourceBarId: input.sourceBarId, ownerPlayerId: input.ownerPlayerId,
    } })
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error
  }
  const witness = await db.fruitMoveWitness.findUnique({ where: { moveRecordId: input.moveRecordId } })
  return witness?.boardSaveId === row.id && witness.sourceBarId === input.sourceBarId &&
    witness.ownerPlayerId === input.ownerPlayerId ? { ok: true, id: input.moveRecordId } :
    { ok: false, reason: 'A different source already holds this move witness.' }
}
