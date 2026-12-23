import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { executionGrant } from './execution-access'
const who={via:'oauth',playerId:'fixture',clientId:'fixture-client',scope:'council'}
const env={NODE_ENV:'test' as const,BOX_EXECUTION_ENABLED:'1',BOX_EXECUTION_PLAYER_ID:'fixture',BOX_EXECUTION_CLIENT_SHA256:createHash('sha256').update(who.clientId).digest('hex'),BOX_EXECUTION_APPROVED_COMMITS:'a'.repeat(40)}
test('explicit execution grant only',()=>{
  assert.ok(executionGrant(who,env))
  for(const p of [{...who,via:'council-token'},{...who,scope:'council:read'},{...who,playerId:'other'},{...who,clientId:'other'}]) assert.equal(executionGrant(p,env),null)
  assert.equal(executionGrant(who,{...env,BOX_EXECUTION_ENABLED:'0'}),null)
  assert.equal(executionGrant(who,{...env,BOX_EXECUTION_APPROVED_COMMITS:'main'}),null)
})

import { executionTool } from './execution-access'
import { expandRegisteredJob, isRegisteredNode } from './registered-jobs'
function setEnv() { Object.assign(process.env,{BOX_EXECUTION_ENABLED:'1',BOX_EXECUTION_PLAYER_ID:'fixture',BOX_EXECUTION_CLIENT_SHA256:env.BOX_EXECUTION_CLIENT_SHA256,BOX_EXECUTION_APPROVED_COMMITS:'a'.repeat(40)}) }
function stubDb() {
  let basis=''
  const db={ $executeRaw:async(_s:unknown,...v:unknown[])=>{basis=v.find(x=>typeof x==='string'&&x.startsWith('{"requester"')) as string; return 1},
    workTicket:{findUniqueOrThrow:async()=>({id:'t1',state:'ready',lane:'box-execution',basis:JSON.parse(basis)})} }
  return {db:db as never,sent:()=>JSON.parse(basis)}
}
test('registered Node job: fixed arguments, nothing free-form',async()=>{
  setEnv()
  const job='qualify-mcp-compact'
  const s=stubDb()
  const out=await executionTool(s.db,who,'box_exec',{job,commit:'a'.repeat(40),idempotencyKey:'registered-job-0001'}) as {jobId:string}
  assert.equal(out.jobId,'t1')
  const sent=s.sent().request
  assert.equal(sent.argv[0],'node'); assert.equal(sent.cwd,'.'); assert.equal(sent.timeout,300)
  assert.deepEqual(sent,expandRegisteredJob(job,'a'.repeat(40),'registered-job-0001'))
  const bad=[{argv:['node','-e','1']},{job:'nope'},{job,commit:'b'.repeat(40)}]
  for(const extra of bad) await assert.rejects(executionTool(stubDb().db,who,'box_exec',{repository:'johnair01/bars-engine',commit:'a'.repeat(40),profile:'development',argv:['node'],cwd:'.',timeout:30,idempotencyKey:'registered-job-0002',...extra}))
  assert.equal(isRegisteredNode(['node','-e','1'],'.',30),false)
  const caps=await executionTool(stubDb().db,who,'box_capabilities',{}) as {registeredJobs:string[]}
  assert.deepEqual(caps.registeredJobs,[job])
})

test('host inspection is opt-in, revision pinned and name-only',async()=>{
  setEnv()
  const old={enabled:process.env.BOX_HOST_INSPECT_ENABLED,revision:process.env.BOX_HOST_INSPECT_REVISION}
  const rev='a'.repeat(40), request={job:'host-inspect-v1',commit:rev,idempotencyKey:'host-inspect-test-001'}
  try {
    delete process.env.BOX_HOST_INSPECT_ENABLED
    process.env.BOX_HOST_INSPECT_REVISION=rev
    await assert.rejects(executionTool(stubDb().db,who,'box_exec',request),/not approved/)
    process.env.BOX_HOST_INSPECT_ENABLED='1'
    const s=stubDb()
    await executionTool(s.db,who,'box_exec',request)
    assert.deepEqual(s.sent().request,{repository:'johnair01/bars-engine',commit:rev,profile:'host-inspect',argv:['host-inspect-v1'],cwd:'.',timeout:20,idempotencyKey:request.idempotencyKey})
    await assert.rejects(executionTool(stubDb().db,who,'box_exec',{...request,argv:['sh']}))
    await assert.rejects(executionTool(stubDb().db,who,'box_exec',{...request,commit:'b'.repeat(40)}))
    await assert.rejects(executionTool(stubDb().db,who,'box_exec',s.sent().request))
    await assert.rejects(executionTool(stubDb().db,{...who,scope:'council:read'},'box_exec',request))
  } finally {
    for(const [key,value] of [['BOX_HOST_INSPECT_ENABLED',old.enabled],['BOX_HOST_INSPECT_REVISION',old.revision]] as const) {
      if(value===undefined) delete process.env[key]; else process.env[key]=value
    }
  }
})

import { laneForToken } from './execution-access'
test('per-lane tokens: hashed, revocable, registered jobs only, no oauth needed',async()=>{
  const h=(t:string)=>createHash('sha256').update(t).digest('hex')
  const e={BOX_EXECUTION_LANE_TOKENS:JSON.stringify({chatgpt:h('tok-a'),freebuff:h('tok-b')})} as unknown as NodeJS.ProcessEnv
  assert.equal(laneForToken('tok-a',e),'chatgpt'); assert.equal(laneForToken('tok-b',e),'freebuff')
  assert.equal(laneForToken('nope',e),null); assert.equal(laneForToken(null,e),null)
  assert.equal(laneForToken('tok-a',{BOX_EXECUTION_LANE_TOKENS:JSON.stringify({freebuff:h('tok-b')})} as unknown as NodeJS.ProcessEnv),null)
  setEnv()
  const lane={via:'lane-token',lane:'chatgpt'}
  assert.ok(executionGrant(lane,{...env}))
  assert.equal(executionGrant(lane,{...env,BOX_EXECUTION_ENABLED:'0'}),null)
  await assert.rejects(executionTool(stubDb().db,lane,'box_exec',{repository:'johnair01/bars-engine',commit:'a'.repeat(40),profile:'development',argv:['python3','-c','1'],cwd:'.',timeout:30,idempotencyKey:'lane-free-shell-1'}))
  const out=await executionTool(stubDb().db,lane,'box_exec',{job:'qualify-mcp-compact',commit:'a'.repeat(40),idempotencyKey:'lane-registered-01'}) as {jobId:string}
  assert.equal(out.jobId,'t1')
})
