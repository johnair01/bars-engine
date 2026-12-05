import test from 'node:test'
import assert from 'node:assert/strict'
import { inventory, receipt, observe, modelList, registeredOperations, localJson } from '../inventory.mjs'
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
 if(process.env.PATH) assert.ok(!JSON.stringify(r).includes(process.env.PATH))
})
test('receipt sealed and identity bounded',()=>{
 const input={ticketId:'test',commit:'a'.repeat(40),report:inventory({system,present:()=>false}),seconds:0}
 const r=receipt(input)
 assert.deepEqual(r,sealReceipt(r))
 assert.equal(r.operation,'inventory-001')
 assert.throws(()=>receipt({...input,ticketId:'; arbitrary command'}))
})

const digest='a'.repeat(64)
const model={name:'llama3.2:3b',digest,size:2000,secret:'never-copy'}
const data={models:[model]}
test('allowlisted model fields only, malformed and duplicate entries fail closed',()=>{
 assert.deepEqual(modelList(data),[{name:model.name,digest,sizeBytes:2000}])
 for(const invalid of [null,{}, {models:[model,model]}, {models:[{...model,digest:'bad'}]}, {models:[{...model,name:'bad name'}]}])assert.equal(modelList(invalid),null)
 assert.deepEqual(modelList({models:[]}),[])
})
test('observations distinguish installed and loaded; no qualification inferred',async()=>{
 const r=await observe({system:{...system,loadavg:()=>[1,2,3]},present:()=>true,
 probe:async e=>e==='tags'?data:{models:[]},readRegistry:()=>({operations:{'inventory-001':{id:'foundry/inventory-001@1',limits:{budgetSeconds:15},secret:'not-copied'}}}),
 disk:()=>({bavail:10,bsize:4096}),clock:()=> '2026-12-02T00:00:00Z'})
 assert.equal(r.ollama.reachable,true);assert.equal(r.ollama.installed.length,1);assert.deepEqual(r.ollama.loaded,[])
 assert.equal(r.diskAvailableBytes,40960);assert.deepEqual(r.cpuLoad,[1,2,3])
 assert.equal(r.admission.eligible,false);assert.equal(r.admission.jitsiState,'unknown')
 assert.equal(r.operations[0].dispatchVerified,null)
 assert.ok(!JSON.stringify(r).includes('never-copy'));assert.ok(!JSON.stringify(r).includes('not-copied'))
})
test('unreachable endpoint, unavailable disk or registry retain unknowns',async()=>{
 const r=await observe({system,present:()=>false,probe:async()=>{throw Error('private error')},disk:()=>{throw Error('private path')},readRegistry:()=>{throw Error('private path')}})
 assert.equal(r.ollama.reachable,false);assert.equal(r.ollama.installed,null);assert.equal(r.ollama.loaded,null)
 assert.equal(r.diskAvailableBytes,null);assert.equal(r.operations,null);assert.equal(r.cpuLoad,null)
 assert.ok(!JSON.stringify(r).includes('private'))
})
test('registry is descriptive, not executable authorization',()=>{
 assert.deepEqual(registeredOperations({operations:{a:{id:'foundry/a@1'},bad:{id:'bad space'}}}),[{name:'a',id:'foundry/a@1',budgetSeconds:null,dispatchVerified:null}])
})
test('loopback GET only and response size bounded',async()=>{
 let calls=0
 const fake=async(url,opts)=>{calls++;assert.equal(url,'http://127.0.0.1:11434/api/tags');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');return new Response(JSON.stringify(data))}
 assert.deepEqual(await localJson('tags',fake),data)
 await assert.rejects(localJson('generate',fake));assert.equal(calls,1)
 await assert.rejects(localJson('tags',async()=>new Response('x'.repeat(262145))))
})
