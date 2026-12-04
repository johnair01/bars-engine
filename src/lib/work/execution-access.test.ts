import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { executionGrant } from './execution-access'
const who={via:'oauth',playerId:'fixture',clientId:'fixture-client',scope:'council'}
const env={BOX_EXECUTION_ENABLED:'1',BOX_EXECUTION_PLAYER_ID:'fixture',BOX_EXECUTION_CLIENT_SHA256:createHash('sha256').update(who.clientId).digest('hex'),BOX_EXECUTION_APPROVED_COMMITS:'a'.repeat(40)}
let admin=false
const db={playerRole:{findFirst:async (q:any)=>{assert.equal(q.where.role.key,'admin');return admin?{id:'role'}:null}}} as unknown as Parameters<typeof executionGrant>[0]
test('legacy grant and fail closed',async()=>{
  assert.ok(await executionGrant(db,who,env))
  for(const p of [{...who,via:'council-token'},{...who,scope:'council:read'},{...who,playerId:'other'},{...who,clientId:'other'}]) assert.equal(await executionGrant(db,p,env),null)
  assert.equal(await executionGrant(db,who,{...env,BOX_EXECUTION_ENABLED:'0'}),null)
  assert.equal(await executionGrant(db,who,{...env,BOX_EXECUTION_APPROVED_COMMITS:'main'}),null)
})
test('explicit players portable across clients and distinct from each other',async()=>{
  const e={...env,BOX_EXECUTION_PLAYER_IDS:'fixture,other'}
  const a=await executionGrant(db,who,e)
  const b=await executionGrant(db,{...who,clientId:'other-client'},e)
  const c=await executionGrant(db,{...who,playerId:'other'},e)
  assert.ok(a&&b&&c)
  assert.equal(a.requester,b.requester)
  assert.notEqual(a.requester,c.requester)
})
test('admin class opt in and live revocation; stewardship alone denied',async()=>{
  const p={...who,playerId:'steward'}
  const e={...env,BOX_EXECUTION_ALLOW_ADMINS:'1'}
  admin=false
  assert.equal(await executionGrant(db,p,e),null)
  admin=true
  assert.equal(await executionGrant(db,p,env),null)
  assert.ok(await executionGrant(db,p,e))
  admin=false
  assert.equal(await executionGrant(db,p,e),null)
})
