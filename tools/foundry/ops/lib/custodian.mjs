// First inheritance: declarative inventory descriptor only. Never execute artifact bytes.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { readActive } from './adoption.mjs'
import { validateRelease, recommendRecovery } from './cultivation.mjs'
import { canonicalJson, sha256Hex, sealReceipt } from './receipt.mjs'

export const descriptor=Object.freeze({version:1,operation:'inventory-001',handler:'trusted-inventory-v1'})
const op=descriptor.operation
const ticketOk=x=>typeof x==='string'&&/^[a-zA-Z0-9._:-]{1,128}$/.test(x)
const maxOutput=262144
const checked=(ok,reason)=>{if(!ok)throw Error(reason)}
function privateRead(p,max){
  const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)
  try{const s=fs.fstatSync(fd);checked(s.isFile()&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.nlink===1&&s.size<=max,'untrusted-file');const b=fs.readFileSync(fd);checked(b.length===s.size,'file-changed');return b}finally{fs.closeSync(fd)}
}
function hasLock(root){
  try{fs.lstatSync(path.join(root,op,'adoption.lock'));return true}catch(e){if(e.code==='ENOENT')return false;throw e}
}
// Inspection is intentionally non-mutating. A stale lock cannot be cleared
// solely on age, or on a model's recommendation.
export function inspectAdoption(root,policy){
  try{
    const state=readActive(root,op,policy)
    const locked=hasLock(root)
    return {state,locked,recovery:locked?recommendRecovery({conflict:true}):null,executionEligible:!locked&&state.revision>0}
  }catch{return {state:null,locked:null,recovery:recommendRecovery({conflict:true}),executionEligible:false}}
}
export function executeInventory({root,policy,ticketId,expectedRevision,expectedArtifactSha256,nowMs=Date.now()}){
  const result=(verdict,extra={})=>sealReceipt({operation:op,ticketId:ticketOk(ticketId)?ticketId:null,verdict,modelTokens:0,authorityGranted:false,...extra})
  try{
    checked(ticketOk(ticketId),'invalid-ticket')
    checked(Number.isSafeInteger(expectedRevision)&&expectedRevision>0&&typeof expectedArtifactSha256==='string'&&/^[a-f0-9]{64}$/.test(expectedArtifactSha256),'invalid-pin')
    const inspection=inspectAdoption(root,policy)
    checked(inspection.executionEligible,'adoption-not-ready')
    const s=inspection.state
    checked(s.revision===expectedRevision&&s.artifactSha256===expectedArtifactSha256,'stale-dispatch')
    const dir=path.join(root,op)
    const bytes=privateRead(path.join(dir,s.artifactSha256+'.blob'),4096)
    const envelope=JSON.parse(privateRead(path.join(dir,s.envelopeSha256+'.release.json'),16384).toString('utf8'))
    checked(sha256Hex(bytes)===s.artifactSha256&&sha256Hex(canonicalJson(envelope))===s.envelopeSha256,'integrity')
    const v=validateRelease(envelope,bytes,policy,nowMs,s.revision-1)
    checked(v.ok&&v.manifestSha256===s.manifestSha256,'release-not-current')
    checked(bytes.equals(Buffer.from(canonicalJson(descriptor))),'unsupported-descriptor')
    // Fixed checked-in handler, no caller-supplied command, path, or environment.
    // This scrubs inherited environment, not same-UID filesystem access.
    const handler=fileURLToPath(new URL('../inventory-child.mjs',import.meta.url))
    const child=spawnSync(process.execPath,[handler],{
      env:{PATH:'/usr/bin:/bin',LANG:'C',HOME:'/nonexistent'},
      cwd:'/tmp',encoding:'utf8',timeout:Math.min(envelope.manifest.maxSeconds,15)*1000,maxBuffer:maxOutput,
      stdio:['ignore','pipe','pipe']
    })
    checked(!child.error&&child.status===0&&!child.signal,'handler-failed')
    const observation=JSON.parse(child.stdout)
    checked(observation&&observation.modelTokens===0&&observation.admission?.eligible===false,'invalid-observation')
    const after=inspectAdoption(root,policy)
    checked(after.executionEligible&&canonicalJson(after.state)===canonicalJson(s),'adoption-changed-during-run')
    return result('pass',{revision:s.revision,artifactSha256:s.artifactSha256,commit:envelope.manifest.commit,inventory:observation,executionMode:'fixed-handler-scrubbed-env',isolation:'not-uid-isolated'})
  }catch(e){return result('refused',{reason:e.message==='adoption-not-ready'?'reconcile-or-provision': 'custodian-refused'})}
}
