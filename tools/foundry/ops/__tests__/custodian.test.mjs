import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {generateKeyPairSync,sign} from 'node:crypto'
import {canonicalJson,sha256Hex,sealReceipt} from '../lib/receipt.mjs'
import {adopt,provisionOperation} from '../lib/adoption.mjs'
import {descriptor,inspectAdoption,executeInventory} from '../lib/custodian.mjs'
const A=generateKeyPairSync('ed25519'),V=generateKeyPairSync('ed25519'),op='inventory-001',now=1000
const pem=k=>k.export({type:'spki',format:'pem'})
const policy={repo:'johnair01/bars-engine',maxAgeMs:5000,approverPublicKey:pem(A.publicKey),verifierPublicKey:pem(V.publicKey),operations:{[op]:{entry:'inventory.mjs',scope:'read-only',maxSeconds:15,maxArtifactBytes:4096}}}
const bytes=Buffer.from(canonicalJson(descriptor))
function envelope(b,revision=1){const manifest={version:1,operation:op,revision,repo:policy.repo,commit:'a'.repeat(40),artifactSha256:sha256Hex(b),artifactBytes:b.length,entry:'inventory.mjs',scope:'read-only',maxSeconds:15,expiresAtMs:2000,approvalRef:'approval-001',verificationRef:'verification-001'};const s=(role,k)=>sign(null,Buffer.from('foundry-release-v1:'+role+':'+canonicalJson(manifest)),k).toString('base64');return {manifest,approval:s('approval',A.privateKey),verification:s('verification',V.privateKey)}}
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'custodian-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));provisionOperation(root,op,policy);return root}
const run=(root,patch={})=>executeInventory({root,policy,ticketId:'test-ticket',expectedRevision:1,expectedArtifactSha256:sha256Hex(bytes),nowMs:now,...patch})
const install=(root,b=bytes,opts)=>adopt(root,envelope(b),b,policy,now,opts)
test('signed descriptor executes fixed real inventory child and yields sealed ticket-bound observation',t=>{const root=fixture(t);assert.equal(install(root).verdict,'pass');const r=run(root);assert.equal(r.verdict,'pass');assert.equal(r.ticketId,'test-ticket');assert.equal(r.modelTokens,0);assert.equal(r.authorityGranted,false);assert.equal(r.inventory.admission.eligible,false);assert.equal(r.isolation,'not-uid-isolated');assert.deepEqual(r,sealReceipt(r))})
test('unprovisioned activation and stale dispatch pins refuse',t=>{const root=fixture(t);assert.equal(run(root).verdict,'refused');install(root);assert.equal(run(root,{expectedRevision:2}).verdict,'refused');assert.equal(run(root,{expectedArtifactSha256:'f'.repeat(64)}).verdict,'refused')})
test('expired release or changed signing trust refuses',t=>{const root=fixture(t);install(root);assert.equal(run(root,{nowMs:2000}).verdict,'refused');assert.equal(run(root,{policy:{...policy,verifierPublicKey:policy.approverPublicKey}}).verdict,'refused')})
test('signed arbitrary code is inert and unsupported',t=>{const root=fixture(t),b=Buffer.from('throw Error("must not execute")');assert.equal(install(root,b).verdict,'pass');assert.equal(run(root,{expectedArtifactSha256:sha256Hex(b)}).verdict,'refused')})
test('interrupted adoption triggers non-mutating reconciliation and blocks dispatch',t=>{const root=fixture(t);assert.equal(install(root,bytes,{checkpoint:s=>{if(s==='after-commit')throw Error('interruption')}}).verdict,'unknown');const i=inspectAdoption(root,policy);assert.equal(i.locked,true);assert.equal(i.state.revision,1);assert.equal(i.recovery.move,'reconcile');assert.equal(run(root).verdict,'refused');assert.equal(fs.existsSync(path.join(root,op,'adoption.lock')),true)})
test('corrupted stored bytes refuse and require reconciliation',t=>{const root=fixture(t);install(root);fs.writeFileSync(path.join(root,op,sha256Hex(bytes)+'.blob'),'corrupt');assert.equal(inspectAdoption(root,policy).recovery.move,'reconcile');assert.equal(run(root).verdict,'refused')})
