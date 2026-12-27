import os from 'node:os'
import { accessSync, constants } from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { sealReceipt } from './lib/receipt.mjs'

const names = ['ollama','llama-cli','llama-server','llamafile','vllm','python3']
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
    const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']}).trim()
    console.log(JSON.stringify(receipt({ticketId:args[1],commit,report:inventory(),seconds:(performance.now()-start)/1000})))
  }catch{console.error('inventory refused or probe failed');process.exitCode=2}
}
