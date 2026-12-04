import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {generateKeyPairSync,sign} from 'node:crypto'
import {spawnSync,execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {canonicalJson,sha256Hex,sealReceipt} from '../lib/receipt.mjs'
import {adopt,provisionOperation,readActive} from '../lib/adoption.mjs'
import {executeOntology} from '../lib/ontology-custodian.mjs'
const op='ontology-qualifier-001', now=1000
const A=generateKeyPairSync('ed25519'), V=generateKeyPairSync('ed25519')
const pem=k=>k.export({type:'spki',format:'pem'})
const policy={repo:'johnair01/bars-engine',maxAgeMs:5000,approverPublicKey:pem(A.publicKey),verifierPublicKey:pem(V.publicKey),operations:{[op]:{entry:'ontology/handler.py',scope:'read-only',maxSeconds:15,maxArtifactBytes:65536}}}
const bytes=Buffer.from(canonicalJson({coverage:{},record:{}}))
const hash=sha256Hex(bytes)
const checkout=fileURLToPath(new URL('../../../../',import.meta.url))
const commit=execFileSync('/usr/bin/git',['rev-parse','HEAD'],{cwd:checkout,encoding:'utf8'}).trim()
function envelope(commitId=commit){const manifest={version:1,operation:op,revision:1,repo:policy.repo,commit:commitId,artifactSha256:hash,artifactBytes:bytes.length,entry:'ontology/handler.py',scope:'read-only',maxSeconds:15,expiresAtMs:2000,approvalRef:'fixture-approval',verificationRef:'fixture-verification'};const sig=(role,k)=>sign(null,Buffer.from('foundry-release-v1:'+role+':'+canonicalJson(manifest)),k).toString('base64');return {manifest,approval:sig('approval',A.privateKey),verification:sig('verification',V.privateKey)}}
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'ontology-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));provisionOperation(root,op,policy);return root}
const run=(root,patch={})=>executeOntology({root,policy,ticketId:'fixture-ticket',expectedRevision:1,expectedArtifactSha256:hash,nowMs:now,...patch})
const install=root=>assert.equal(adopt(root,envelope(),bytes,policy,now).verdict,'pass')
test('unadopted release refuses',t=>{assert.equal(run(fixture(t)).verdict,'refused')})
test('stale revision refuses',t=>{const root=fixture(t);install(root);assert.equal(run(root,{expectedRevision:2}).verdict,'refused')})
test('expired release refuses',t=>{const root=fixture(t);install(root);assert.equal(run(root,{nowMs:2000}).verdict,'refused')})
test('corrupt artifact refuses',t=>{const root=fixture(t);install(root);fs.writeFileSync(path.join(root,op,hash+'.blob'),'corrupt');assert.equal(run(root).verdict,'refused')})
test('locked adoption refuses without clearing lock',t=>{const root=fixture(t);install(root);const lock=path.join(root,op,'adoption.lock');fs.writeFileSync(lock,'fixture');assert.equal(run(root).verdict,'refused');assert.ok(fs.existsSync(lock))})
test('signed release for a different checkout refuses before child execution',t=>{const root=fixture(t);assert.equal(adopt(root,envelope('a'.repeat(40)),bytes,policy,now).verdict,'pass');const before=readActive(root,op,policy);const r=run(root);assert.equal(r.reason,'checkout-identity');assert.deepEqual(readActive(root,op,policy),before)})
test('invalid approval signature is refused before adoption',t=>{const root=fixture(t);const before=readActive(root,op,policy);const release=envelope();release.approval=release.verification;assert.equal(adopt(root,release,bytes,policy,now).verdict,'refused');assert.deepEqual(readActive(root,op,policy),before)})
test('dispatcher matches real isolated child dependency refusal and preserves state',t=>{const root=fixture(t);install(root);const before=readActive(root,op,policy);const handler=fileURLToPath(new URL('../../ontology/handler.py',import.meta.url));const child=spawnSync('/usr/bin/python3',['-I',handler],{input:bytes,encoding:'utf8',env:{PATH:'/usr/bin:/bin',LANG:'C',HOME:'/nonexistent'},cwd:'/tmp'});assert.equal(child.status,0);const observation=JSON.parse(child.stdout);if(!['dependency-unavailable','dependency-version'].includes(observation.reason)){t.skip('isolated interpreter has candidate dependencies; positive execution requires a valid fixture');return}const r=run(root);assert.equal(r.verdict,'refused');assert.equal(r.reason,observation.reason);assert.equal(r.authorityGranted,false);assert.deepEqual(r,sealReceipt(r));assert.deepEqual(r,run(root));assert.deepEqual(readActive(root,op,policy),before)})
