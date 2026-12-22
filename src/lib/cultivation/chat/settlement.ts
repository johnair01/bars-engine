/**
 * Cultivation settlement adapter over the existing issuance resolver (mintsVibeulon in src/lib/board/charge.ts).
 * It reads only explicit player-confirmed before/after readings and the confirmed outcome. It never infers a reading,
 * never turns the design energyDelta into a payout, and caps an eligible event at one reward coin distinct from the
 * BAR's birth coin. Simulated dice specimens are marked in evidence, not written into human reading fields.
 */
import { mintsVibeulon, type Charge } from '@/lib/board/charge'
import { moveById } from '../contract'
import type { NativePayload } from './native-bar'

const CHANNEL: Record<string, string> = { wood: 'joy', fire: 'anger', earth: 'neutrality', metal: 'fear', water: 'sadness' }
const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0)

export function settlementEligibility(playerId: string, payload: NativePayload): { eligible: boolean; coins: number; reason: string } {
  const confirm = [...payload.events].reverse().find((e) => e.type === 'confirm') as { outcome?: string } | undefined
  const chosen = [...payload.events].reverse().find((e) => e.type === 'choose_move') as { moveId?: string } | undefined
  const move = chosen?.moveId ? moveById(chosen.moveId) : undefined
  const vector = move
    ? `${CHANNEL[move.from]}:dissatisfied->${CHANNEL[move.to]}:satisfied`
    : 'neutrality:dissatisfied->sadness:satisfied'
  if (!payload.before || !payload.after) {
    return { eligible: false, coins: 0, reason: 'paired before and after readings are incomplete' }
  }
  if (confirm?.outcome !== 'shift_confirmed') {
    return { eligible: false, coins: 0, reason: `outcome ${confirm?.outcome ?? 'missing'} does not confirm a shift` }
  }
  const charge: Charge = {
    vector,
    source: 'reported',
    reporter: { kind: 'player', id: playerId },
    at: '1970-01-01T00:00:00.000Z',
    shift: {
      dissatisfaction: [sum(payload.before.dissatisfied), sum(payload.after.dissatisfied)],
      satisfaction: [sum(payload.before.satisfied), sum(payload.after.satisfied)],
    },
  }
  const eligible = mintsVibeulon(charge)
  return {
    eligible,
    coins: eligible ? 1 : 0,
    reason: eligible
      ? 'existing satisfaction issuance resolver eligible; bounded to one settlement coin separate from the birth coin'
      : 'existing satisfaction issuance resolver: the confirmed shift does not meet the player issuance predicate',
  }
}
