import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { executionGrant } from './execution-access'
const who={via:'oauth',playerId:'fixture',clientId:'fixture-client',scope:'council'}
const env={BOX_EXECUTION_ENABLED:'1',BOX_EXECUTION_PLAYER_ID:'fixture',BOX_EXECUTION_CLIENT_SHA256:createHash('sha256').update(who.clientId).digest('hex'),BOX_EXECUTION_APPROVED_COMMITS:'a'.repeat(40)} as unknown as NodeJS.ProcessEnv
test('explicit execution grant only',()=>{
  assert.ok(executionGrant(who,env))
  for(const p of [{...who,via:'council-token'},{...who,scope:'council:read'},{...who,playerId:'other'},{...who,clientId:'other'}]) assert.equal(executionGrant(p,env),null)
  assert.equal(executionGrant(who,{...env,BOX_EXECUTION_ENABLED:'0'}),null)
  assert.equal(executionGrant(who,{...env,BOX_EXECUTION_APPROVED_COMMITS:'main'}),null)
})
