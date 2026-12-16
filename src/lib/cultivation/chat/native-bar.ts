/**
 * Native cultivation BAR persistence. This is deliberately a narrow seam over
 * CustomBar and its existing birth-coin transaction, not another BAR database.
 * The private payload is encrypted even if a generic BAR share projects inputs.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { mintBarVibulon } from '@/lib/economy/bar-mint'
import { replay, type CultivationEvent } from '../contract'

const FORMAT = 'private-cultivation-v1'
const TITLE = 'Private cultivation BAR'
const DESCRIPTION = 'Owner-private cultivation record.'
type Db = Pick<PrismaClient, '$transaction' | 'customBar'>
export type Reading = { satisfied: Record<string, number>; dissatisfied: Record<string, number> }
export type NativePayload = { version: 1; game: string; round: number; events: CultivationEvent[]; before?: Reading; after?: Reading }
type Row = { id: string; creatorId: string; type: string; visibility: string; inputs: string; rootId: string | null }

export const nativeBarStorageConfigured = () => /^[a-fA-F0-9]{64}$/.test(process.env.MCP_PRIVATE_BAR_KEY ?? '')
function secret(): Buffer {
  const key = process.env.MCP_PRIVATE_BAR_KEY
  if (!key || !/^[a-fA-F0-9]{64}$/.test(key)) throw new Error('Private BAR storage key not configured.')
  return Buffer.from(key, 'hex')
}
export function nativeBarId(playerId: string, game: string, round: number): string {
  return 'cult-' + createHash('sha256').update(JSON.stringify([playerId, game, round])).digest('hex')
}
function aad(playerId: string, id: string): Buffer {
  return Buffer.from(JSON.stringify([FORMAT, playerId, id]))
}
export function encodeNativePayload(playerId: string, id: string, payload: NativePayload): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret(), iv)
  cipher.setAAD(aad(playerId, id))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()])
  return JSON.stringify([{ kind: FORMAT, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }])
}
export function decodeNativePayload(playerId: string, id: string, inputs: string): NativePayload {
  try {
    const box = JSON.parse(inputs)[0]
    if (box.kind !== FORMAT) throw new Error()
    const decipher = createDecipheriv('aes-256-gcm', secret(), Buffer.from(box.iv, 'base64'))
    decipher.setAAD(aad(playerId, id))
    decipher.setAuthTag(Buffer.from(box.tag, 'base64'))
    const payload = JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.ciphertext, 'base64')), decipher.final()]).toString('utf8')) as NativePayload
    if (payload.version !== 1 || !Array.isArray(payload.events) || !Number.isSafeInteger(payload.round) || payload.round < 1
      || nativeBarId(playerId, payload.game, payload.round) !== id) throw new Error()
    return payload
  } catch {
    throw new Error('Private BAR payload unavailable or failed integrity validation.')
  }
}

const select = { id: true, creatorId: true, type: true, visibility: true, inputs: true, rootId: true } as const
function unwrap(row: Row, playerId: string, game: string): NativePayload {
  if (row.creatorId !== playerId || row.type !== 'bar' || row.visibility !== 'private'
      || row.rootId !== nativeBarId(playerId,game,1)) throw new Error('Private BAR access refused.')
  const payload = decodeNativePayload(playerId,row.id,row.inputs)
  if (payload.game !== game) throw new Error('Private BAR encounter mismatch.')
  return payload
}
export async function readNativeRound(db: Db, playerId: string, game: string, round: number) {
  const id = nativeBarId(playerId, game, round)
  const row = await db.customBar.findUnique({ where: { id }, select })
  if (!row) return null
  return { id, revision: row.inputs, payload: unwrap(row,playerId,game) }
}
export async function readNativeGame(db: Db, playerId: string, game: string) {
  const rootId = nativeBarId(playerId,game,1)
  const rows = await db.customBar.findMany({where:{creatorId:playerId,rootId,id:{startsWith:'cult-'}},select})
  const rounds = rows.map(row=>({id:row.id,revision:row.inputs,payload:unwrap(row,playerId,game)}))
    .sort((a,b)=>a.payload.round-b.payload.round)
  for (const [i,round] of rounds.entries()) {
    if (round.payload.round!==i+1) throw new Error('Private BAR round history incomplete.')
    validate(round.payload)
    if (i<rounds.length-1) {
      const logicalId = i===0 ? game : game+':'+(i+1)
      const step = replay(logicalId,round.payload.events)
      if (!step.ok || step.session.derived.phase!=='refined') throw new Error('Private BAR round history incomplete.')
    }
  }
  return rounds
}
function validate(payload: NativePayload): void {
  const logicalId = payload.round === 1 ? payload.game : payload.game + ':' + payload.round
  if (!payload.events.length || payload.events[0].type !== 'plant' || !replay(logicalId,payload.events).ok)
    throw new Error('Refusing invalid cultivation event history.')
}
/** Unique native BAR insert and existing mint participate in one transaction. */
export async function createNativeRound(db: Db, playerId: string, payload: NativePayload, expectedPreviousRevision?: string): Promise<boolean> {
  validate(payload)
  const id = nativeBarId(playerId,payload.game,payload.round)
  const rootId = nativeBarId(playerId,payload.game,1)
  const inputs = encodeNativePayload(playerId,id,payload)
  return db.$transaction(async tx => {
    if (payload.round > 1) {
      const previousId = nativeBarId(playerId,payload.game,payload.round-1)
      const previous = await tx.customBar.findUnique({where:{id:previousId},select})
      if (!previous) throw new Error('Previous BAR round missing.')
      if (previous.inputs !== expectedPreviousRevision) return false
      const guarded = await tx.customBar.updateMany({where:{id:previousId,creatorId:playerId,type:'bar',visibility:'private',inputs:previous.inputs},data:{inputs:previous.inputs}})
      if (guarded.count !== 1) return false
      const prior = unwrap(previous,playerId,payload.game)
      const logicalId = prior.round === 1 ? prior.game : prior.game + ':' + prior.round
      const step = replay(logicalId,prior.events)
      if (!step.ok || step.session.derived.phase !== 'refined') throw new Error('Previous BAR round is not complete.')
    }
    const saved = await tx.customBar.createMany({data:[{
      id, rootId, creatorId: playerId, title:TITLE, description:DESCRIPTION,
      type:'bar', visibility:'private', status:'active', reward:0, inputs,
    }],skipDuplicates:true})
    if (saved.count !== 1) return false
    // The mark survives spent coins; do not remint a previously deleted/recovered BAR.
    const priorBirth = await tx.vibulonMark.findFirst({where:{playerId,originId:id,originSource:'bar_mint',act:'minted'},select:{id:true}})
    if (!priorBirth) await mintBarVibulon(tx,{barId:id,playerId,title:TITLE})
    return true
  })
}
/** Caller supplies the exact previously read encrypted revision, not a free-form owner id. */
export async function tendNativeRound(db: Db, playerId: string, game: string, round: number, revision: string, payload: NativePayload): Promise<boolean> {
  if (payload.game !== game || payload.round !== round) throw new Error('Private BAR encounter mismatch.')
  validate(payload)
  const id = nativeBarId(playerId,game,round)
  const previous = decodeNativePayload(playerId,id,revision)
  // Appending one confirmed move or one previously absent reading is allowed;
  // existing original evidence cannot be rewritten through this seam.
  for (const [i,event] of previous.events.entries()) {
    if (JSON.stringify(payload.events[i]) !== JSON.stringify(event)) throw new Error('Confirmed event cannot be rewritten.')
  }
  if (payload.events.length < previous.events.length || payload.events.length > previous.events.length+1) throw new Error('Invalid event increment.')
  for (const stage of ['before','after'] as const) {
    if (previous[stage] && JSON.stringify(previous[stage]) !== JSON.stringify(payload[stage])) throw new Error('Confirmed reading cannot be rewritten.')
  }
  const inputs = encodeNativePayload(playerId,id,payload)
  const saved = await db.customBar.updateMany({where:{id,creatorId:playerId,type:'bar',visibility:'private',inputs:revision},data:{inputs}})
  return saved.count === 1
}
