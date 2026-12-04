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
import {ontologyBoxRequest,ontologyBoxStagedRequest} from '../lib/ontology-box-request.mjs'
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
test('modified handler is refused in an isolated checkout',t=>{
 const repo=fs.mkdtempSync(path.join(os.tmpdir(),'ontology-checkout-'))
 t.after(()=>fs.rmSync(repo,{recursive:true,force:true}))
 const files=['tools/foundry/ontology/handler.py','tools/foundry/ontology/canonical.py','tools/foundry/ontology/qualifier.py','tools/foundry/ops/lib/ontology-custodian.mjs','tools/foundry/ops/lib/adoption.mjs','tools/foundry/ops/lib/cultivation.mjs','tools/foundry/ops/lib/receipt.mjs']
 for(const name of files){const dest=path.join(repo,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(checkout,name),dest)}
 const git=args=>execFileSync('/usr/bin/git',args,{cwd:repo,stdio:'ignore'})
 git(['init','-q']);git(['add','.']);git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture'])
 fs.appendFileSync(path.join(repo,files[0]),'\n# altered after commit\n')
 const script=`
 import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {execFileSync} from 'node:child_process';import {generateKeyPairSync,sign} from 'node:crypto';
 import {canonicalJson,sha256Hex} from './tools/foundry/ops/lib/receipt.mjs';import {adopt,provisionOperation} from './tools/foundry/ops/lib/adoption.mjs';import {executeOntology} from './tools/foundry/ops/lib/ontology-custodian.mjs';
 const op='ontology-qualifier-001',A=generateKeyPairSync('ed25519'),V=generateKeyPairSync('ed25519'),pem=k=>k.export({type:'spki',format:'pem'}),policy={repo:'johnair01/bars-engine',maxAgeMs:5000,approverPublicKey:pem(A.publicKey),verifierPublicKey:pem(V.publicKey),operations:{[op]:{entry:'ontology/handler.py',scope:'read-only',maxSeconds:15,maxArtifactBytes:65536}}};
 const bytes=Buffer.from('{}'),hash=sha256Hex(bytes),commit=execFileSync('/usr/bin/git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),manifest={version:1,operation:op,revision:1,repo:policy.repo,commit,artifactSha256:hash,artifactBytes:bytes.length,entry:'ontology/handler.py',scope:'read-only',maxSeconds:15,expiresAtMs:2000,approvalRef:'approval',verificationRef:'verification'},sig=(role,key)=>sign(null,Buffer.from('foundry-release-v1:'+role+':'+canonicalJson(manifest)),key).toString('base64'),envelope={manifest,approval:sig('approval',A.privateKey),verification:sig('verification',V.privateKey)},root=fs.mkdtempSync(path.join(os.tmpdir(),'ont-adopt-'));
 try{provisionOperation(root,op,policy);if(adopt(root,envelope,bytes,policy,1000).verdict!=='pass')process.exit(2);const r=executeOntology({root,policy,ticketId:'fixture',expectedRevision:1,expectedArtifactSha256:hash,nowMs:1000});process.stdout.write(JSON.stringify(r))}finally{fs.rmSync(root,{recursive:true,force:true})}`
 const result=spawnSync(process.execPath,['--input-type=module','-e',script],{cwd:repo,encoding:'utf8'})
 assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).reason,'checkout-identity')
})
test('invalid approval signature is refused before adoption',t=>{const root=fixture(t);const before=readActive(root,op,policy);const release=envelope();release.approval=release.verification;assert.equal(adopt(root,release,bytes,policy,now).verdict,'refused');assert.deepEqual(readActive(root,op,policy),before)})
test('signed release produces deterministic fixed Box request without execution authority',()=>{const release=envelope();const args={envelope:release,bytes,policy,nowMs:now,ticketId:'fixture-ticket'};const r=ontologyBoxRequest(args);assert.deepEqual(r,ontologyBoxRequest(args));assert.equal(r.commit,commit);assert.deepEqual(r.argv.slice(0,3),['python3','-I','tools/foundry/ontology/box_entry.py']);assert.deepEqual(Buffer.from(r.argv[3],'base64'),bytes);assert.match(r.idempotencyKey,/^ontology-[a-f0-9]{64}$/);release.approval=release.verification;assert.throws(()=>ontologyBoxRequest(args),/release/)})
test('staged request carries only signed artifact digest and has separate idempotency',()=>{const args={envelope:envelope(),bytes,policy,nowMs:now,ticketId:'fixture-ticket'};const r=ontologyBoxStagedRequest(args);assert.deepEqual(r,ontologyBoxStagedRequest(args));assert.deepEqual(r.argv.slice(3),['--staged-sha256',hash]);assert.notEqual(r.idempotencyKey,ontologyBoxRequest(args).idempotencyKey);assert.ok(!JSON.stringify(r).includes(bytes.toString()));args.bytes=Buffer.from('tampered');assert.throws(()=>ontologyBoxStagedRequest(args),/release/)})
test('unbound runtime refuses before dispatch and preserves state',t=>{const root=fixture(t);install(root);const before=readActive(root,op,policy);const handler=fileURLToPath(new URL('../../ontology/handler.py',import.meta.url));const child=spawnSync('/usr/bin/python3',['-I',handler],{input:bytes,encoding:'utf8',env:{PATH:'/usr/bin:/bin',LANG:'C',HOME:'/nonexistent'},cwd:'/tmp'});assert.equal(child.status,0);const observation=JSON.parse(child.stdout);assert.equal(observation.authorityGranted,false);const r=run(root);assert.equal(r.verdict,'refused');assert.equal(r.reason,'runtime-identity-unverified');assert.equal(r.authorityGranted,false);assert.deepEqual(r,sealReceipt(r));assert.deepEqual(r,run(root));assert.deepEqual(readActive(root,op,policy),before)})
