import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import { submitExecution, claimExecution, completeExecution } from './execution-jobs'
import { claimTicket, closeTicket, laneDepth, moveTicket, retryTicket, steerTicket, unholdTicket } from './queue'
import { quarantineExpiredExecutions, renewExecution } from './execution-fence'

test('execution queue concurrency on disposable PostgreSQL', async () => {
  const url = process.env.BOX_TEST_DATABASE_URL
  assert.ok(url, 'disposable test database required')
  const parsed = new URL(url)
  assert.ok(['localhost','127.0.0.1'].includes(parsed.hostname))
  assert.equal(parsed.pathname, '/bars_execution_test')
  const db = new PrismaClient({datasources:{db:{url}}})
  try {
    assert.equal(await db.workTicket.count(),0,'database must be empty')
    const request = {repository:'johnair01/bars-engine',commit:'a'.repeat(40),profile:'development',argv:['python3','-V'],cwd:'.',timeout:30,idempotencyKey:'integration-test-001'}
    const tickets = await Promise.all(Array.from({length:12},()=>submitExecution(db,'test-requester',request)))
    assert.equal(new Set(tickets.map(t=>t.id)).size,1)
    await assert.rejects(submitExecution(db,'test-requester',{...request,timeout:31}),/idempotency conflict/)
    const privateId = tickets[0].id
    const before = await db.workTicket.findUniqueOrThrow({where:{id:privateId}})
    assert.equal(Object.hasOwn(await laneDepth(db),'box-execution'),false)
    await assert.rejects(claimTicket(db,'box-execution','ordinary'),/execution-specific/)
    for (const result of [await closeTicket(db,privateId,'ordinary close','council'),await moveTicket(db,privateId,null,'done','ordinary done'),await retryTicket(db,privateId,'review','council'),await steerTicket(db,privateId,'claude','council'),await unholdTicket(db,privateId)]) assert.equal(result.ok,false)
    assert.deepEqual(await db.workTicket.findUniqueOrThrow({where:{id:privateId}}),before)
    const now = new Date()
    const claims = await Promise.all(Array.from({length:12},(_,i)=>claimExecution(db,'broker-'+i,now)))
    const winners = claims.filter(c=>c!==null)
    assert.equal(winners.length,1)
    const c = winners[0]!
    const receipt = {outcome:'succeeded' as const,cleanupConfirmed:true as const,backend:'podman' as const,receiptSha256:'a'.repeat(64),jobId:c.id,claimant:c.claimedBy,attempt:c.attempts}
    assert.equal(await completeExecution(db,c.id,c.claimedBy,c.attempts+1,{...receipt,attempt:c.attempts+1},now),false)
    assert.equal(await completeExecution(db,c.id,'stale',{...receipt}.attempt,{...receipt,claimant:'stale'},now),false)
    assert.equal(await completeExecution(db,c.id,c.claimedBy,c.attempts,receipt,now),true)
    assert.equal(await completeExecution(db,c.id,c.claimedBy,c.attempts,receipt,now),false)
    const second = await submitExecution(db,'other-requester',request)
    assert.notEqual(second.id,c.id)
    const d = await claimExecution(db,'broker',now)
    assert.ok(d)
    const expired = new Date(now.getTime()+60001)
    assert.equal(await renewExecution(db,d.id,d.claimedBy,d.attempts,expired,new Date(expired.getTime()+1000)),false)
    assert.equal((await quarantineExpiredExecutions(db,expired)).count,1)
    assert.equal(await claimExecution(db,'other',expired),null)
    assert.equal((await db.workTicket.findUniqueOrThrow({where:{id:d.id}})).state,'held')
    const host=await submitExecution(db,'test-requester',{...request,profile:'host-inspect',argv:['host-inspect-v1'],timeout:20,idempotencyKey:'host-integration-001'})
    assert.equal(await claimExecution(db,'legacy',expired),null)
    assert.equal(await claimExecution(db,'wrong-revision',expired,'b'.repeat(40)),null)
    const h=await claimExecution(db,'host-broker',expired,request.commit)
    assert.equal(h?.id,host.id)
    assert.equal(await claimExecution(db,'other-host',expired,request.commit),null)
    assert.ok(h)
    assert.equal(await completeExecution(db,h.id,h.claimedBy,h.attempts,{...receipt,backend:'host-readonly',jobId:h.id,claimant:h.claimedBy,attempt:h.attempts},expired),true)
    const life=await submitExecution(db,'test-requester',{...request,profile:'broker-lifecycle',argv:['stage-broker'],timeout:300,idempotencyKey:'lifecycle-integration-001'})
    const dev=await submitExecution(db,'test-requester',{...request,idempotencyKey:'development-integration-002'})
    assert.equal((await claimExecution(db,'ordinary',expired))?.id,dev.id)
    assert.equal(await claimExecution(db,'ordinary',expired,request.commit),null)
    const lc=await claimExecution(db,'box-lifecycle-001',expired,null,true)
    assert.equal(lc?.id,life.id)
    assert.ok(lc)
    assert.equal(await claimExecution(db,'box-lifecycle-001',expired,null,true),null)
    assert.equal(await completeExecution(db,lc.id,lc.claimedBy,lc.attempts,{...receipt,backend:'host-lifecycle',jobId:lc.id,claimant:lc.claimedBy,attempt:lc.attempts},expired),true)
  } finally {
    await db.$disconnect()
  }
})
