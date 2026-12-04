import test from 'node:test'
import assert from 'node:assert/strict'
import { inventory, receipt } from '../inventory.mjs'
import { sealReceipt } from '../lib/receipt.mjs'
const system={platform:()=> 'linux',arch:()=> 'x64',cpus:()=>[{}],totalmem:()=>100,freemem:()=>50}
test('missing runtimes are observations, not qualifications',()=>{
 const r=inventory({system,present:()=>false})
 assert.equal(r.modelTokens,0)
 assert.ok(r.runtimes.every(x=>x.presence==='not-found-on-path'&&x.models===null))
})
test('presence is not verified model support',()=>{
 const r=inventory({system,present:n=>n==='ollama'})
 assert.equal(r.runtimes.find(x=>x.name==='ollama').presence,'executable-on-path')
 assert.equal(r.runtimes.find(x=>x.name==='ollama').models,null)
 assert.ok(!JSON.stringify(r).includes(process.env.PATH??'unlikely-placeholder'))
})
test('receipt sealed and identity bounded',()=>{
 const input={ticketId:'test',commit:'a'.repeat(40),report:inventory({system,present:()=>false}),seconds:0}
 const r=receipt(input)
 assert.deepEqual(r,sealReceipt(r))
 assert.equal(r.operation,'inventory-001')
 assert.throws(()=>receipt({...input,ticketId:'; arbitrary command'}))
})
