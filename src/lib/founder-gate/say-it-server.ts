import 'server-only'

/** The player's own word plants their second crop (H-say-it). The family comes from their saved packet, never from the request. */
import { updatePlayerFarm } from '@/lib/between/farm-store'
import { feelingFor } from './seed-packet'
import { getPacket } from './packet-server'
import { sayIt, type SayItResult } from './say-it'

export async function saySeedDone(m: { playerId: string; domain: string; line: string }): Promise<Pick<SayItResult, 'ok' | 'why' | 'again' | 'crop'>> {
  const rec = await getPacket(m.playerId)
  if (!rec) return { ok: false, why: 'Pick the feeling you were after first' }
  const now = new Date().toISOString()
  let out: SayItResult | undefined
  const farm = await updatePlayerFarm(m.playerId, (f) => {
    out = sayIt(f, { domain: m.domain, family: feelingFor(rec.packet), line: m.line, playerId: m.playerId, now, today: now.slice(0, 10) })
    return out.ok && !out.again ? out.farm : null
  })
  if (!out) return { ok: false, why: 'No farm for that player' }
  if (!out.ok) return { ok: false, why: out.why }
  if (!farm && !out.again) return { ok: false, why: 'No farm for that player' }
  return { ok: true, again: out.again, crop: out.crop }
}
