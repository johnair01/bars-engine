import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { generateKeyPairSync, sign } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { canonicalJson, sha256Hex, sealReceipt } from '../lib/receipt.mjs'
import { adopt, readActive, provisionOperation } from '../lib/adoption.mjs'
const A=generateKeyPairSync('ed25519'), V=generateKeyPairSync('ed25519')
const pem=k=>k.export({type:'spki',format:'pem'})
const op='inventory-001', now=1000
const policy={repo:'johnair01/bars-engine',maxAgeMs:5000,approverPublicKey:pem(A.publicKey),verifierPublicKey:pem(V.publicKey),operations:{[op]:{entry:'inventory.mjs',scope:'read-only',maxSeconds:15,maxArtifactBytes:4096}}}
const old=Buffer.from('old instrument, never executed'), next=Buffer.from('new instrument, never executed')
function envelope(bytes,revision){
  const manifest={version:1,operation:op,revision,repo:policy.repo,commit:'a'.repeat(40),artifactSha256:sha256Hex(bytes),artifactBytes:bytes.length,entry:'inventory.mjs',scope:'read-only',maxSeconds:15,expiresAtMs:2000,approvalRef:'approval-001',verificationRef:'verification-001'}
  const s=(role,k)=>sign(null,Buffer.from('foundry-release-v1:'+role+':'+canonicalJson(manifest)),k).toString('base64')
  return {manifest,approval:s('approval',A.privateKey),verification:s('verification',V.privateKey)}
}
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'adoption-proof-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));provisionOperation(root,op,policy);return root}
const state=root=>readActive(root,op,policy)
const install=(root,bytes,revision,opts)=>adopt(root,envelope(bytes,revision),bytes,policy,now,opts)
const dir=root=>path.join(root,op)
const lock=root=>path.join(dir(root),'adoption.lock')
function crash(root,phase){
  const module=new URL('../lib/adoption.mjs',import.meta.url).href
  const script=`import {adopt} from ${JSON.stringify(module)}; const {root,e,b,p,now,phase}=JSON.parse(process.argv[1]); adopt(root,e,Buffer.from(b,'base64'),p,now,{checkpoint:s=>{if(s===phase)process.kill(process.pid,'SIGKILL')}})`
  const run=spawnSync(process.execPath,['--input-type=module','-e',script,JSON.stringify({root,e:envelope(next,2),b:next.toString('base64'),p:policy,now,phase})],{timeout:5000,encoding:'utf8'})
  assert.equal(run.signal,'SIGKILL',run.stderr)
}
test('durable adoption preserves envelope and artifact; new reader sees committed state',t=>{
  const root=fixture(t), r=install(root,old,1)
  assert.equal(r.verdict,'pass');assert.equal(r.executionAuthorized,false);assert.deepEqual(r,sealReceipt(r))
  assert.equal(state(root).revision,1);assert.deepEqual(r.state,state(root))
  assert.deepEqual(fs.readFileSync(path.join(dir(root),r.state.artifactSha256+'.blob')),old)
  const e=JSON.parse(fs.readFileSync(path.join(dir(root),r.state.envelopeSha256+'.release.json'),'utf8'))
  assert.deepEqual(e,envelope(old,1));assert.equal(fs.existsSync(lock(root)),false)
  assert.equal(fs.statSync(path.join(dir(root),r.state.artifactSha256+'.blob')).mode&0o777,0o600)
})
test('replay denied; higher signed revision restores previous bytes without lowering revision',t=>{
  const root=fixture(t);assert.equal(install(root,old,1).verdict,'pass');assert.equal(install(root,next,2).verdict,'pass')
  assert.equal(state(root).previous,sha256Hex(old));assert.equal(install(root,old,1).verdict,'refused')
  assert.equal(install(root,old,3).verdict,'pass');assert.equal(state(root).revision,3);assert.equal(state(root).artifactSha256,sha256Hex(old))
})
test('bad signature or altered bytes cannot change active state',t=>{
  const root=fixture(t);install(root,old,1);const prior=state(root)
  assert.equal(adopt(root,envelope(next,2),old,policy,now).verdict,'refused')
  assert.equal(adopt(root,{...envelope(next,2),approval:''},next,policy,now).verdict,'refused');assert.deepEqual(state(root),prior)
})
test('precommit interruption preserves prior version; retry reuses staged bytes',t=>{
  const root=fixture(t);install(root,old,1);const prior=state(root)
  assert.equal(install(root,next,2,{checkpoint:s=>{if(s==='before-commit')throw Error('test')}}).verdict,'refused')
  assert.deepEqual(state(root),prior);assert.equal(fs.existsSync(lock(root)),false);assert.equal(install(root,next,2).verdict,'pass')
})
test('postcommit exception reports unknown and refuses further adoption pending reconciliation',t=>{
  const root=fixture(t);install(root,old,1)
  const r=install(root,next,2,{checkpoint:s=>{if(s==='after-commit')throw Error('test')}})
  assert.equal(r.verdict,'unknown');assert.equal(state(root).revision,2);assert.equal(install(root,old,3).reason,'locked-reconcile')
})
test('real SIGKILL before pointer commit leaves prior version and stale lock',t=>{
  const root=fixture(t);install(root,old,1);crash(root,'before-commit');assert.equal(state(root).revision,1);assert.equal(install(root,next,2).reason,'locked-reconcile')
})
test('real SIGKILL after pointer commit leaves new version and stale lock',t=>{
  const root=fixture(t);install(root,old,1);crash(root,'after-commit');assert.equal(state(root).revision,2);assert.equal(state(root).artifactSha256,sha256Hex(next));assert.equal(install(root,old,3).reason,'locked-reconcile')
})
test('overlapping attempt cannot acquire lock or replace artifact',t=>{
  const root=fixture(t);install(root,old,1);let other
  const first=install(root,next,2,{checkpoint:s=>{if(s==='artifact-durable')other=install(root,old,3)}})
  assert.equal(first.verdict,'pass');assert.equal(other.reason,'locked-reconcile');assert.equal(state(root).revision,2)
})
test('missing pointer or tampered active blob fails closed, no automatic reset',t=>{
  const root=fixture(t);install(root,old,1);fs.writeFileSync(path.join(dir(root),sha256Hex(old)+'.blob'),'changed');assert.throws(()=>state(root));assert.equal(install(root,next,2).verdict,'refused')
  fs.unlinkSync(path.join(dir(root),'active.json'));assert.equal(install(root,next,2).verdict,'refused');assert.throws(()=>provisionOperation(root,op,policy))
})
test('tampered signed envelope refuses readback and next adoption',t=>{
  const root=fixture(t);install(root,old,1);fs.writeFileSync(path.join(dir(root),state(root).envelopeSha256+'.release.json'),'{}');assert.throws(()=>state(root));assert.equal(install(root,next,2).verdict,'refused')
})
test('symlink pointer, permissive root and traversal are rejected',t=>{
  const root=fixture(t);install(root,old,1);const pointer=path.join(dir(root),'active.json');fs.renameSync(pointer,pointer+'.saved');fs.symlinkSync(pointer+'.saved',pointer);assert.throws(()=>state(root));assert.equal(install(root,next,2).verdict,'refused')
  fs.chmodSync(root,0o755);assert.equal(install(root,next,2).verdict,'refused');fs.chmodSync(root,0o700)
  assert.throws(()=>provisionOperation(root,'../escape',{operations:{'../escape':{}}}))
})
