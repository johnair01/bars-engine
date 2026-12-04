// Candidate only: no live policy or activation changes.
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {readActive} from './adoption.mjs'
import {validateRelease,recommendRecovery} from './cultivation.mjs'
import {canonicalJson,sha256Hex,sealReceipt} from './receipt.mjs'
const op='ontology-qualifier-001'
const handler=fileURLToPath(new URL('../../ontology/handler.py',import.meta.url))
const check=(ok,reason)=>{if(!ok)throw Error(reason)}
function read(p,max){
 const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)
 try{const s=fs.fstatSync(fd);check(s.isFile()&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.nlink===1&&s.size<=max,'untrusted-file');const b=fs.readFileSync(fd);check(b.length===s.size,'file-changed');return b}finally{fs.closeSync(fd)}
}
function unlocked(dir){try{fs.lstatSync(path.join(dir,'adoption.lock'));return false}catch(e){if(e.code==='ENOENT')return true;throw e}}
export function executeOntology({root,policy,ticketId,expectedRevision,expectedArtifactSha256,nowMs=Date.now()}){
 const validTicket=typeof ticketId==='string'&&/^[a-zA-Z0-9._:-]{1,128}$/.test(ticketId)
 const result=(verdict,extra={})=>sealReceipt({operation:op,ticketId:validTicket?ticketId:null,verdict,authorityGranted:false,modelTokens:0,...extra})
 try{
  check(validTicket&&Number.isSafeInteger(expectedRevision)&&expectedRevision>0&&/^[a-f0-9]{64}$/.test(expectedArtifactSha256),'invalid-pin')
  const dir=path.join(root,op)
  check(unlocked(dir),'adoption-not-ready')
  const s=readActive(root,op,policy)
  check(s.revision===expectedRevision&&s.artifactSha256===expectedArtifactSha256,'stale-dispatch')
  const bytes=read(path.join(dir,s.artifactSha256+'.blob'),65536)
  const envelope=JSON.parse(read(path.join(dir,s.envelopeSha256+'.release.json'),16384))
  check(sha256Hex(bytes)===s.artifactSha256&&sha256Hex(canonicalJson(envelope))===s.envelopeSha256,'integrity')
  const v=validateRelease(envelope,bytes,policy,nowMs,s.revision-1)
  check(v.ok&&v.manifestSha256===s.manifestSha256&&envelope.manifest.operation===op&&envelope.manifest.entry==='ontology/handler.py'&&envelope.manifest.scope==='read-only','release-not-current')
  // No caller-selected interpreter, executable, environment or input path.
  const child=spawnSync('/usr/bin/python3',['-I',handler],{input:bytes,env:{PATH:'/usr/bin:/bin',LANG:'C',HOME:'/nonexistent'},cwd:'/tmp',encoding:'utf8',timeout:Math.min(envelope.manifest.maxSeconds,15)*1000,maxBuffer:262144})
  check(!child.error&&child.status===0&&!child.signal,'handler-failed')
  const o=JSON.parse(child.stdout)
  check(o.operation===op&&o.authorityGranted===false&&o.truthVerified===false,'invalid-observation')
  check(unlocked(dir)&&canonicalJson(readActive(root,op,policy))===canonicalJson(s),'adoption-changed')
  if(o.status==='refused'&&['dependency-version','dependency-unavailable'].includes(o.reason))return result('refused',{reason:o.reason,recovery:recommendRecovery({kind:'dependency'})})
  check(o.status==='observed'&&typeof o.accepted==='boolean','handler-refused')
  return result(o.accepted?'pass':'fail',{observation:o,revision:s.revision,artifactSha256:s.artifactSha256,commit:envelope.manifest.commit,isolation:'not-uid-isolated'})
 }catch(e){return result('refused',{reason:'custodian-refused',recovery:recommendRecovery({kind:'conflict'})})}
}
