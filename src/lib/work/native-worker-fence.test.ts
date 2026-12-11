import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { nativeWorkerMove } from './native-worker-fence'
import { nativeWorkerGrant } from './native-worker-grant'
const who={via:'oauth',scope:'council',playerId:'fixture',clientId:'client'}
const now=new Date('2026-12-10T00:00:00Z')
const fixture=()=>{const updateMany=vi.fn().mockResolvedValue({count:1});return {updateMany,db:{workTicket:{updateMany}} as unknown as Parameters<typeof nativeWorkerMove>[0]}}
beforeEach(()=>{vi.stubEnv('NATIVE_WORKER_ENABLED','1');vi.stubEnv('NATIVE_WORKER_PLAYER_ID',who.playerId);vi.stubEnv('NATIVE_WORKER_CLIENT_SHA256',createHash('sha256').update(who.clientId).digest('hex'))})
afterEach(()=>vi.unstubAllEnvs())
describe('native worker fence',()=>{
 it('binds all ownership conditions to one update',async()=>{const {db,updateMany}=fixture();expect(await nativeWorkerMove(db,who,'ticket',2,'done','receipt',now)).toEqual({ok:true});expect(updateMany).toHaveBeenCalledWith({where:{id:'ticket',lane:'chatgpt',state:'claimed',claimedBy:nativeWorkerGrant(who)?.claimant,attempts:2,leaseUntil:{gt:now}},data:{state:'done',result:'receipt',doneAt:now,leaseUntil:null}})})
 it('refuses unmatched or stale ownership',async()=>{const {db,updateMany}=fixture();updateMany.mockResolvedValue({count:0});expect(await nativeWorkerMove(db,who,'ticket',1,'heartbeat','',now)).toEqual({ok:false})})
 it('rejects unauthorized caller before database mutation',async()=>{const {db,updateMany}=fixture();await expect(nativeWorkerMove(db,{...who,clientId:'other'},'ticket',1,'done','receipt',now)).rejects.toThrow();expect(updateMany).not.toHaveBeenCalled()})
 it('rejects empty completion and checkpoint',async()=>{const {db,updateMany}=fixture();for(const move of ['done','release'] as const)await expect(nativeWorkerMove(db,who,'ticket',1,move,' ',now)).rejects.toThrow();expect(updateMany).not.toHaveBeenCalled()})
 it('holds released work for reconciliation',async()=>{const {db,updateMany}=fixture();await nativeWorkerMove(db,who,'ticket',1,'release','checkpoint',now);expect(updateMany.mock.calls[0][0].data).toEqual({state:'held',result:'checkpoint',claimedBy:null,leaseUntil:null})})
})
