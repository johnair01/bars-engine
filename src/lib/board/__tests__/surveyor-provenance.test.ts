import { describe, expect, it } from 'vitest'
import { projectMoveAwards, type SurveyRecord } from '../surveyor-provenance'

const window = { since: '2025-01-01T00:00:00.000Z', until: '2025-01-02T00:00:00.000Z', highwaterSeq: '20' }
const records: SurveyRecord[] = [
  { docId: 'move-t-1', seq: BigInt(1), data: { provenance: { source: 'log_move', ticket: 't', agentPlayerId: 'worker-1', move: 'showUp' } } },
  { docId: 'award-a', seq: BigInt(2), data: { links: [{ to: 'record:move-t-1', kind: 'cites' }], provenance: {
    charge: { reporter: { kind: 'player' } }, vibeulons: [{ id: 'v-1' }, { id: 'v-2' }] } } },
  { docId: 'award-b', seq: BigInt(3), data: { links: [{ to: 'ticket:t2', kind: 'cites' }], provenance: {
    charge: { reporter: { kind: 'player' } }, vibeulons: [{ id: 'v-2' }, { id: 'v-3' }] } } },
  { docId: 'award-c', seq: BigInt(4), data: { provenance: { charge: { reporter: { kind: 'agent' } }, vibeulons: [{ id: 'colorless' }] } } },
]

describe('Surveyor explicit provenance', () => {
  it('joins persisted IDs without inferring class or quest from worker and lane', () => {
    const receipt = projectMoveAwards(records, window, null)
    expect(receipt).toMatchObject({ status: 'partial', distinctMoves: 1, distinctAwards: 3,
      humanReports: 2, mintedVibeulons: 3,
      unknown: { target: 0, move: 1, ticket: 0, quest: 2, worker: 1, workerClass: 2 } })
    expect(receipt.entries[0]).toMatchObject({ awardId: 'award-a', moveId: 'move-t-1', ticketId: 't',
      workerId: 'worker-1', workerClass: null, vibeulonIds: ['v-1', 'v-2'] })
    expect(receipt.entries[1].vibeulonIds).toEqual(['v-3'])
    expect(receipt.errors).toContain('duplicate vibeulon id v-2 in award-b')
  })

  it('labels incomplete source traversal partial, even with valid joined entries', () => {
    const receipt = projectMoveAwards(records.slice(0, 2), window, '2', ['source page 2 failed'])
    expect(receipt.status).toBe('partial')
    expect(receipt.nextSeq).toBe('2')
    expect(receipt.errors).toContain('source page 2 failed')
  })
})
