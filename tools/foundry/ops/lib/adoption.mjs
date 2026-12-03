// Durable, inert artifact adoption. No execution, download, unpack, or worker update.
// Deployment prerequisite: root is provisioned on a local POSIX filesystem, exclusively
// writable by a trusted installer identity (not the runner or model), with trusted parents.
// A stale lock deliberately requires operator reconciliation; never steal it by age.
import * as fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { validateRelease } from './cultivation.mjs'
import { canonicalJson, sha256Hex, sealReceipt } from './receipt.mjs'

const hash = x => typeof x==='string' && /^[a-f0-9]{64}$/.test(x)
const nat = x => Number.isSafeInteger(x) && x>=0
const check = (ok,reason) => {if(!ok)throw Error(reason)}
const flags = fs.constants
const exact = (x,ks) => x && typeof x==='object' && !Array.isArray(x) && Object.keys(x).length===ks.length && ks.every(k=>Object.hasOwn(x,k))
const keys=['version','operation','revision','manifestSha256','envelopeSha256','artifactSha256','previous']
function privateDir(p){
  const s=fs.lstatSync(p)
  check(s.isDirectory()&&!s.isSymbolicLink()&&(s.mode&0o077)===0&&s.uid===process.getuid(),'untrusted-directory')
}
function syncDir(p){const fd=fs.openSync(p,flags.O_RDONLY|flags.O_DIRECTORY|flags.O_NOFOLLOW);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function readFile(p,max){
  const fd=fs.openSync(p,flags.O_RDONLY|flags.O_NOFOLLOW|flags.O_NONBLOCK)
  try{
    const s=fs.fstatSync(fd)
    check(s.isFile()&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.nlink===1&&s.size<=max,'untrusted-file')
    const b=fs.readFileSync(fd)
    check(b.length===s.size,'file-changed')
    return b
  }finally{fs.closeSync(fd)}
}
function writeNew(p,bytes){
  const fd=fs.openSync(p,flags.O_WRONLY|flags.O_CREAT|flags.O_EXCL|flags.O_NOFOLLOW,0o600)
  try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function current(dir,operation,maxBytes){
  const b=readFile(path.join(dir,'active.json'),8192)
  const s=JSON.parse(b.toString('utf8'))
  check(exact(s,keys)&&s.version===1&&s.operation===operation&&nat(s.revision),'bad-state')
  if(s.revision===0){
    check(s.artifactSha256===null&&s.manifestSha256===null&&s.envelopeSha256===null&&s.previous===null,'bad-genesis')
  }else{
    check(hash(s.artifactSha256)&&hash(s.manifestSha256)&&hash(s.envelopeSha256)&&(s.previous===null||hash(s.previous)),'bad-state')
    const data=readFile(path.join(dir,s.artifactSha256+'.blob'),maxBytes)
    check(sha256Hex(data)===s.artifactSha256,'active-artifact-corrupt')
    const release=readFile(path.join(dir,s.envelopeSha256+'.release.json'),16384)
    check(sha256Hex(release)===s.envelopeSha256,'active-release-corrupt')
    const m=JSON.parse(release.toString('utf8')).manifest
    check(sha256Hex(canonicalJson(m))===s.manifestSha256&&m.operation===operation&&m.revision===s.revision&&m.artifactSha256===s.artifactSha256,'release-state-mismatch')
  }
  return s
}
function locate(root,operation,policy){
  check(typeof root==='string'&&path.isAbsolute(root)&&typeof operation==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(operation),'invalid-location')
  check(Object.hasOwn(policy.operations,operation),'unknown-operation')
  const p=policy.operations[operation]
  check(nat(p.maxArtifactBytes)&&p.maxArtifactBytes>0&&p.maxArtifactBytes<=64*1024*1024,'invalid-cap')
  privateDir(root)
  const dir=path.join(root,operation)
  privateDir(dir)
  return {dir,max:p.maxArtifactBytes}
}
// Explicit provisioning only: never automatically recreate missing state.
export function provisionOperation(root,operation,policy){
  check(path.isAbsolute(root)&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(operation)&&Object.hasOwn(policy.operations,operation),'invalid-location')
  privateDir(root)
  const dir=path.join(root,operation)
  fs.mkdirSync(dir,{mode:0o700})
  writeNew(path.join(dir,'active.json'),Buffer.from(canonicalJson({version:1,operation,revision:0,manifestSha256:null,envelopeSha256:null,artifactSha256:null,previous:null})))
  syncDir(dir);syncDir(root)
}
export function readActive(root,operation,policy){
  const {dir,max}=locate(root,operation,policy)
  return current(dir,operation,max)
}
// Synchronous single-writer transaction. hooks are local test instrumentation,
// never accepted from a ticket. Artifacts remain inert .blob files.
export function adopt(root,envelope,bytes,policy,nowMs,{checkpoint=()=>{}}={}){
  let dir,lock,locked=false,temp=null,commitStarted=false
  const result=(verdict,extra={})=>sealReceipt({operation:'instrument-adoption',verdict,executionAuthorized:false,modelTokens:0,...extra})
  try{
    const operation=envelope?.manifest?.operation
    const loc=locate(root,operation,policy);dir=loc.dir
    lock=path.join(dir,'adoption.lock')
    try{fs.mkdirSync(lock,{mode:0o700});locked=true}catch(e){if(e.code==='EEXIST')return result('refused',{reason:'locked-reconcile'});throw e}
    syncDir(dir)
    const old=current(dir,operation,loc.max)
    const v=validateRelease(envelope,bytes,policy,nowMs,old.revision)
    if(!v.ok)return result('refused',{reason:v.reason})
    // Make a private copy, then verify the staged copy before publishing pointer.
    const data=Buffer.from(bytes)
    const final=path.join(dir,v.artifactSha256+'.blob')
    try{
      const existing=readFile(final,loc.max)
      check(sha256Hex(existing)===v.artifactSha256,'stored-artifact-corrupt')
    }catch(e){
      if(e.code!=='ENOENT')throw e
      temp=path.join(dir,'.stage-'+randomUUID())
      writeNew(temp,data)
      check(sha256Hex(readFile(temp,loc.max))===v.artifactSha256,'staging-hash')
      // Exclusive per-operation lock and trusted directory prevent competing writes.
      fs.renameSync(temp,final);temp=null
    }
    // Preserve the signed envelope for later audit; readback is not execution authorization.
    const release=Buffer.from(canonicalJson(envelope))
    check(release.length<=16384,'release-too-large')
    const envelopeSha256=sha256Hex(release)
    const releasePath=path.join(dir,envelopeSha256+'.release.json')
    try{check(readFile(releasePath,16384).equals(release),'stored-release-corrupt')}catch(e){
      if(e.code!=='ENOENT')throw e
      temp=path.join(dir,'.release-'+randomUUID())
      writeNew(temp,release)
      check(readFile(temp,16384).equals(release),'release-staging-hash')
      fs.renameSync(temp,releasePath);temp=null
    }
    syncDir(dir)
    checkpoint('artifact-durable')
    const next={version:1,operation,revision:v.revision,manifestSha256:v.manifestSha256,envelopeSha256,artifactSha256:v.artifactSha256,previous:old.artifactSha256}
    temp=path.join(dir,'.pointer-'+randomUUID())
    writeNew(temp,Buffer.from(canonicalJson(next)))
    checkpoint('before-commit')
    commitStarted=true
    fs.renameSync(temp,path.join(dir,'active.json'));temp=null
    syncDir(dir)
    checkpoint('after-commit')
    const actual=current(dir,operation,loc.max)
    check(canonicalJson(actual)===canonicalJson(next),'readback-mismatch')
    fs.rmdirSync(lock);locked=false;syncDir(dir)
    return result('pass',{stage:'stored-inert',state:actual})
  }catch(e){
    // After rename is attempted, a failure is not evidence of rollback.
    return result(commitStarted?'unknown':'refused',{reason:commitStarted?'reconcile-durable-state':'adoption-refused'})
  }finally{
    if(temp)try{fs.unlinkSync(temp)}catch{}
    if(locked&&!commitStarted)try{fs.rmdirSync(lock);syncDir(dir)}catch{}
    // Unknown post-commit outcomes retain the lock unless cleanup already began.
    // An operator must inspect durable state before clearing a stale lock.
  }
}
