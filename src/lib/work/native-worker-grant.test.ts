import { describe,it,expect } from 'vitest'
import { createHash } from 'node:crypto'
import { nativeWorkerGrant } from './native-worker-grant'
const principal = {via:'oauth',scope:'council',playerId:'fixture-player',clientId:'fixture-client'}
const env = {NATIVE_WORKER_ENABLED:'1',NATIVE_WORKER_PLAYER_ID:principal.playerId,NATIVE_WORKER_CLIENT_SHA256:createHash('sha256').update(principal.clientId).digest('hex')}
describe('native worker grant',()=>{
 it('binds identity to authorized OAuth principal',()=>{const grant=nativeWorkerGrant(principal,env);expect(grant?.lane).toBe('chatgpt');expect(grant).toEqual(nativeWorkerGrant(principal,env))})
 it('refuses disabled, read-only, token and mismatched identities',()=>{expect(nativeWorkerGrant(principal,{})).toBeNull();for(const p of [{...principal,scope:'council:read'},{...principal,via:'council-token'},{...principal,playerId:'other'},{...principal,clientId:'other'}])expect(nativeWorkerGrant(p,env)).toBeNull()})
})
