import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { executionGrant, qualifyRegisteredInstrument, observeRegisteredQualification, qualificationCheckpoint } from './execution-access'
const who={via:'oauth',playerId:'fixture',clientId:'fixture-client',scope:'council'}
const env={NODE_ENV:'test' as const,BOX_EXECUTION_ENABLED:'1',BOX_EXECUTION_PLAYER_ID:'fixture',BOX_EXECUTION_CLIENT_SHA256:createHash('sha256').update(who.clientId).digest('hex'),BOX_EXECUTION_APPROVED_COMMITS:'a'.repeat(40)}
test('explicit execution grant only',()=>{
  assert.ok(executionGrant(who,env))
  for(const p of [{...who,via:'council-token'},{...who,scope:'council:read'},{...who,playerId:'other'},{...who,clientId:'other'}]) assert.equal(executionGrant(p,env),null)
  assert.equal(executionGrant(who,{...env,BOX_EXECUTION_ENABLED:'0'}),null)
  assert.equal(executionGrant(who,{...env,BOX_EXECUTION_APPROVED_COMMITS:'main'}),null)
})

test('registered qualification rejects injected commands and unknown instruments before database access', async () => {
  const db = {} as Parameters<typeof qualifyRegisteredInstrument>[0]
  const args = { instrument: 'foundry/instrument-use@1', commit: 'a'.repeat(40), idempotencyKey: 'qualification-test-001' }
  await assert.rejects(qualifyRegisteredInstrument(db, who, { ...args, argv: ['python3', '-c', 'print(1)'] }), /Invalid qualification fields/)
  await assert.rejects(qualifyRegisteredInstrument(db, who, { ...args, instrument: 'unknown' }), /Unknown qualification target/)
  await assert.rejects(qualifyRegisteredInstrument(db, { ...who, via: 'council-token' }, args), /Execution grant required/)
  await assert.rejects(observeRegisteredQualification(db, { ...who, scope: 'council:read' }, { jobId: 'fixture' }), /Execution grant required/)
})

test('qualification checkpoints suppress only identical projected state', () => {
  const initial = qualificationCheckpoint({ jobId: 'job-1', state: 'ready', receipt: null })
  assert.equal(initial.unchanged, false)
  assert.deepEqual(qualificationCheckpoint({ receipt: null, state: 'ready', jobId: 'job-1' }, initial.checkpoint), { checkpoint: initial.checkpoint, unchanged: true })
  const changed = qualificationCheckpoint({ jobId: 'job-1', state: 'held', receipt: null }, initial.checkpoint)
  assert.equal(changed.unchanged, false)
  assert.notEqual(changed.checkpoint, initial.checkpoint)
})
test('checkpoint cursor never bypasses observation authority', async () => {
  const db = {} as Parameters<typeof observeRegisteredQualification>[0]
  await assert.rejects(observeRegisteredQualification(db, { ...who, scope: 'council:read' }, { jobId: 'fixture', since: 'a'.repeat(64) }), /Execution grant required/)
  await assert.rejects(observeRegisteredQualification(db, who, { jobId: 'fixture', since: 'latest' }), /Invalid observation fields/)
})
