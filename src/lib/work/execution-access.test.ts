import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { executionGrant, executionTool } from './execution-access'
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

test('role lookup failure denies access',async()=>{
  const broken={playerRole:{findFirst:async()=>{throw new Error('unavailable')}}} as unknown as typeof db
  assert.equal(await executionGrant(broken,{...who,playerId:'other'},{...env,BOX_EXECUTION_ALLOW_ADMINS:'1'}),null)
})
test('portable job reads and cross-player denial',async()=>{
  const previous={...process.env}
  Object.assign(process.env,env,{BOX_EXECUTION_PLAYER_IDS:'fixture,other',BOX_EXECUTION_ALLOW_ADMINS:'0'})
  try {
    const grant=await executionGrant(db,who)
    assert.ok(grant)
    const ticket={id:'job',state:'done',attempts:1,basis:{requester:grant.requester},result:JSON.stringify({streams:{}})}
    const fake={...db,workTicket:{findFirst:async()=>ticket}} as unknown as Parameters<typeof executionTool>[0]
    assert.equal((await executionTool(fake,{...who,clientId:'second'},'box_status',{jobId:'job'}) as any).state,'done')
    await assert.rejects(executionTool(fake,{...who,playerId:'other'},'box_logs',{jobId:'job'}),/Job not found/)
    ticket.basis.requester=grant.legacyRequester
    assert.ok(await executionTool(fake,who,'box_status',{jobId:'job'}))
    await assert.rejects(executionTool(fake,{...who,clientId:'second'},'box_status',{jobId:'job'}),/Job not found/)
    await assert.rejects(executionTool(fake,who,'box_exec',{commit:'b'.repeat(40),argv:['python3']}),/Target not approved/)
  } finally {
    for(const k of Object.keys(process.env)) if(!(k in previous)) delete process.env[k]
    Object.assign(process.env,previous)
  }
})
