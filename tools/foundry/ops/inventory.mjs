import os from 'node:os'
import { accessSync, constants, statfsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { sealReceipt } from './lib/receipt.mjs'

const names = ['ollama','llama-cli','llama-server','llamafile','vllm','python3']
const validName = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(s)
const validOperationId = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,127}$/.test(s)
const validDigest = s => typeof s === 'string' && /^(sha256:)?[a-f0-9]{64}$/.test(s)
const finite = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
const safe = fn => { try { return fn() } catch { return null } }
const registry = () => JSON.parse(readFileSync(new URL('./registry.json',import.meta.url),'utf8'))
export function inventory({system=os, present=hasExecutable}={}) {
  const runtimes=names.map(name=>({name,presence:present(name)?'executable-on-path':'not-found-on-path',version:null,models:null}))
  return {platform:system.platform(),architecture:system.arch(),logicalCpus:system.cpus().length,
    hostMemoryBytes:system.totalmem(),hostFreeMemoryBytes:system.freemem(),nodeVersion:process.versions.node,
    runtimes,unknowns:['GPU and container memory limits','runtime versions and installed models','Council connectivity','tool calling and structured output','inference speed and cost'],
    modelTokens:0}
}
function hasExecutable(name) {
  for(const dir of (process.env.PATH??'').split(path.delimiter).filter(Boolean)){
    try {accessSync(path.join(dir,name),constants.X_OK);return true}catch{}
  }
  return false
}
// Only fixed loopback GETs. No credentials, redirects, caller-supplied URL,
// model generation, process listings, or unbounded response bodies.
export async function localJson(endpoint, fetcher=fetch) {
  if(!['tags','ps'].includes(endpoint)) throw Error('unsupported probe')
  const response=await fetcher('http://127.0.0.1:11434/api/'+endpoint,{method:'GET',redirect:'error',signal:AbortSignal.timeout(2500)})
  if(!response.ok || !response.body) throw Error('probe failed')
  const reader=response.body.getReader()
  const chunks=[];let size=0
  try {
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>262144)throw Error('probe too large')
      chunks.push(Buffer.from(value))
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally { await reader.cancel().catch(()=>{}) }
}
export function modelList(payload) {
  if(!payload || !Array.isArray(payload.models) || payload.models.length>128) return null
  const result=[]
  for(const m of payload.models){
    if(!m || !validName(m.name) || !validDigest(m.digest))return null
    result.push({name:m.name,digest:m.digest,sizeBytes:finite(m.size)})
  }
  if(new Set(result.map(m=>m.name)).size!==result.length)return null
  return result.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
}
export function registeredOperations(data) {
  if(!data || !data.operations || typeof data.operations!=='object')return null
  return Object.entries(data.operations).filter(([key,v])=>validName(key)&&validOperationId(v?.id))
    .map(([key,v])=>({name:key,id:v.id,budgetSeconds:finite(v.limits?.budgetSeconds),dispatchVerified:null}))
    .sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)
}
export async function observe({system=os,present=hasExecutable,probe=localJson,readRegistry=registry,
  disk=()=>statfsSync(fileURLToPath(new URL('.',import.meta.url))),clock=()=>new Date().toISOString()}={}){
  const report=inventory({system,present})
  const [tags,ps]=await Promise.all(['tags','ps'].map(async e=>{try{return await probe(e)}catch{return null}}))
  const installed=modelList(tags),loaded=modelList(ps)
  const fs=safe(disk),load=safe(()=>system.loadavg())
  const d=safe(readRegistry)
  const available=fs?finite(fs.bavail*fs.bsize):null
  const cpuLoad=Array.isArray(load)&&load.length===3&&load.every(n=>finite(n)!==null)?load:null
  const operations=registeredOperations(d)
  return {...report,observedAt:clock(),cpuLoad,diskAvailableBytes:available,
    ollama:{reachable:tags!==null||ps!==null,installed,loaded},
    operations,
    // Presence, memory and idle runtime are insufficient to prove Jitsi
    // safety or current lease/dispatch eligibility. Fail closed.
    admission:{eligible:false,reason:'host-safeguard-and-worker-policy-unverified',jitsiState:'unknown'},
    unknowns:['Jitsi safeguard state','worker registration and lease health','GPU and container memory limits','inference speed and cost','provider qualifications']}
}
export function receipt({ticketId,commit,report,seconds}) {
  if(!/^[a-zA-Z0-9._:-]{1,128}$/.test(ticketId)||!/^[a-f0-9]{40}$/.test(commit)) throw Error('invalid identity')
  return sealReceipt({operation:'inventory-001',version:1,registry:'foundry/inventory-001@1',ticketId,commit,
    exitCode:0,passed:1,expected:1,counts:{passed:1,expected:1,failed:0,skipped:0},
    assertions:[{name:'bounded inventory completed',status:'pass'}],verdict:'pass',modelTokens:0,seconds,inventory:report})
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const args=process.argv.slice(2)
    if(args.length!==2||args[0]!=='--ticket')throw Error('invalid arguments')
    const start=performance.now()
    const root=fileURLToPath(new URL('../../../',import.meta.url))
    const commit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']}).trim()
    const dirty=execFileSync('git',['status','--porcelain','--untracked-files=no'],{cwd:root,encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']}).trim()
    if(dirty)throw Error('dirty checkout')
    console.log(JSON.stringify(receipt({ticketId:args[1],commit,report:await observe(),seconds:(performance.now()-start)/1000})))
  }catch{console.error('inventory refused or probe failed');process.exitCode=2}
}
