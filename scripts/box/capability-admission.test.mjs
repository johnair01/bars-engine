import assert from 'node:assert/strict';
import fs from 'node:fs';
import {routeWithAdmission,routeUndertaking} from './capability-routing.mjs';
const actual=JSON.parse(fs.readFileSync(new URL('./admission-fixture.json',import.meta.url)));
const now=Date.parse(actual.at);
let n=0; function test(name,fn){fn();n++;console.log('PASS '+name)}
const live=(s=actual,t=actual.task)=>routeWithAdmission(t,[],now,s);
test('captured-shape ChatGPT claim continues despite legacy worker_health false',()=>{assert.equal(actual.health.find(x=>x.lane==='chatgpt').eligibility.claiming.allowed,false); const x=live();assert.equal(x.status,'continue-current-claim');assert.equal(x.operationQualification,'not-established');assert.equal(x.automaticDispatch,false);assert.equal(x.authority,'none')});
test('other ticket refuses',()=>assert.equal(live(actual,{...actual.task,id:'other'}).reason,'live-claim-unverified'));
test('other lane refuses',()=>assert.equal(live(actual,{...actual.task,lane:'claude'}).reason,'live-claim-unverified'));
test('expired lease refuses',()=>assert.equal(live({...actual,claim:{...actual.claim,leaseUntil:actual.at}}).reason,'live-claim-unverified'));
test('another session refuses',()=>assert.equal(live({...actual,claim:{...actual.claim,sameSession:false}}).reason,'live-claim-unverified'));
test('unverified identity refuses',()=>assert.equal(live({...actual,claim:{...actual.claim,authenticated:false}}).reason,'live-claim-unverified'));
test('stale projection refuses',()=>assert.equal(live({...actual,at:new Date(now-60001).toISOString()}).reason,'missing-or-stale-admission-snapshot'));
const task={version:1,id:'pilot',strand:'polyhaven',stage:'offline-browser-proof',move:'clean',mode:'deterministic',state:'ready',authorized:true,gateReady:true,lanes:['claude','freebuff','chatgpt'],capabilities:['offline-webgl-browser'],operations:['browser-replay'],dependencies:[],verifiedDependencies:[],contextRefs:['record-001'],evidence:['browser-receipt'],maxCostMicros:0,maxSeconds:300,maxTokens:0};
const provider=lane=>({id:lane,lane,mode:'deterministic',authenticated:true,reachable:true,qualified:true,qualificationUntilMs:now+60000,capabilities:task.capabilities,operations:task.operations,availableSlots:1,quotaRemaining:1,costUpperMicros:0,secondsUpper:100,tokensUpper:0,operationGrant:{verified:true,providerId:lane,lane,expiresAtMs:now+60000,operations:task.operations,capabilities:task.capabilities,evidenceRef:'synthetic-grant'}});
const route=(ps,s=actual,t=task)=>routeWithAdmission(t,ps,now,s);
test('captured-shape health never implies any qualified browser dispatch',()=>assert.equal(route(['claude','freebuff','chatgpt'].map(provider)).reason,'no-qualified-provider'));
test('Freebuff cannot become auto dispatch despite synthetic grant',()=>assert.equal(route([provider('freebuff')]).exclusions[0].reason,'pull-only-not-auto-dispatch'));
test('ChatGPT recognized but not auto dispatch',()=>assert.equal(route([provider('chatgpt')],actual,{...task,lanes:['chatgpt']}).exclusions[0].reason,'pull-only-not-auto-dispatch'));
const healthy={...actual,health:actual.health.map(x=>x.lane==='claude'?{...x,eligibility:{routing:{allowed:true},claiming:{allowed:true}}}:x)};
test('synthetic verified automated candidate recommends but never dispatches',()=>{const x=route([provider('claude')],healthy);assert.equal(x.status,'recommended');assert.equal(x.authority,'none');assert.equal(x.automaticDispatch,false)});
test('unverified operation grant refuses',()=>assert.equal(route([{...provider('claude'),operationGrant:undefined}],healthy).exclusions[0].reason,'scoped-grant-not-established'));
test('expired scope grant refuses',()=>{const p=provider('claude');assert.equal(route([{...p,operationGrant:{...p.operationGrant,expiresAtMs:now}}],healthy).exclusions[0].reason,'scoped-grant-not-established')});
test('wrong operation scope refuses',()=>{const p=provider('claude');assert.equal(route([{...p,operationGrant:{...p.operationGrant,operations:['other']}}],healthy).exclusions[0].reason,'scoped-grant-not-established')});
test('wrong provider scope refuses',()=>{const p=provider('claude');assert.equal(route([{...p,operationGrant:{...p.operationGrant,providerId:'other'}}],healthy).exclusions[0].reason,'scoped-grant-not-established')});
test('mixed Zo remains blocked',()=>assert.equal(route([],actual,{...task,lanes:['zo','claude']}).reason,'explicit-night-lane-only'));
test('stale health row refusal',()=>assert.equal(live({...actual,refs:{...actual.refs,healthAt:new Date(now-60001).toISOString()}}).reason,'missing-or-stale-admission-snapshot'));
test('duplicate provider registry refuses before filtering',()=>assert.equal(route([provider('claude'),provider('claude')],healthy).reason,'invalid-provider-registry'));
const pullSnapshot=(lane,identityVerified=true)=>({...actual,requestedPull:{ticketId:task.id,lane,authenticated:true,identityVerified},health:actual.health.map(x=>x.lane===lane?{...x,eligibility:{routing:{allowed:false},claiming:{allowed:true}}}:x)});
test('explicit authenticated Freebuff pull offers only, never automatic dispatch',()=>{const x=route([provider('freebuff')],pullSnapshot('freebuff'));assert.equal(x.status,'pull-offer');assert.equal(x.automaticDispatch,false);assert.equal(x.authority,'none')});
test('explicit own identity ChatGPT pull offers only',()=>assert.equal(route([provider('chatgpt')],pullSnapshot('chatgpt')).status,'pull-offer'));
test('wrong interactive identity refuses explicit pull',()=>assert.equal(route([provider('chatgpt')],pullSnapshot('chatgpt',false)).reason,'explicit-pull-authority-unverified'));
test('explicit pull never falls over into other lanes',()=>assert.equal(route([provider('claude')],pullSnapshot('freebuff')).reason,'no-qualified-provider'));
test('wrong capability grant refuses',()=>{const p=provider('claude');assert.equal(route([{...p,operationGrant:{...p.operationGrant,capabilities:['other']}}],healthy).exclusions[0].reason,'scoped-grant-not-established')});
test('missing independent evidence reference refuses',()=>{const p=provider('claude');assert.equal(route([{...p,operationGrant:{...p.operationGrant,evidenceRef:undefined}}],healthy).exclusions[0].reason,'scoped-grant-not-established')});
console.log(n+' admission assertions passed');

// Two independent lane specimens qualify only their respective exact operation and bytes.
const {inheritedQualification}=await import('./capability-routing.mjs');
const sha='a'.repeat(64);
const scope={operations:['browser-replay'],capabilities:['offline-webgl-browser'],artifactSha256:sha};
for(const lane of ['freebuff','chatgpt']) {
  const receipt={id:'receipt-'+lane,lane,independentVerified:true,revoked:false,
    expiresAtMs:now+60000,...scope};
  test(lane+' inherits exact scoped receipt',()=>assert.equal(inheritedQualification(scope,lane,receipt,now).eligible,true));
  test(lane+' rejects other lane',()=>assert.equal(inheritedQualification(scope,'claude',receipt,now).eligible,false));
  test(lane+' rejects changed bytes',()=>assert.equal(inheritedQualification({...scope,artifactSha256:'b'.repeat(64)},lane,receipt,now).eligible,false));
  test(lane+' rejects expiry',()=>assert.equal(inheritedQualification(scope,lane,{...receipt,expiresAtMs:now},now).eligible,false));
  test(lane+' rejects revocation',()=>assert.equal(inheritedQualification(scope,lane,{...receipt,revoked:true},now).eligible,false));
}

const scopedTask={...task,artifactSha256:sha};
const inheritedProvider=provider('claude');
inheritedProvider.operationGrant.inheritedReceipt={id:'receipt-claude',lane:'claude',independentVerified:true,revoked:false,expiresAtMs:now+60000,...scope};
test('admission accepts exact inherited qualification behind existing verified grant',()=>assert.equal(route([inheritedProvider],healthy,scopedTask).status,'recommended'));
test('admission rejects drifted artifact despite existing grant',()=>assert.equal(route([inheritedProvider],healthy,{...scopedTask,artifactSha256:'b'.repeat(64)}).exclusions[0].reason,'inherited-qualification-outside-scope'));
test('inherited evidence alone never mints operation grant',()=>{const p={...inheritedProvider,operationGrant:{inheritedReceipt:inheritedProvider.operationGrant.inheritedReceipt}};assert.equal(route([p],healthy,scopedTask).exclusions[0].reason,'scoped-grant-not-established')});
const {proposeRepairOption}=await import('./capability-routing.mjs');
const option={ticketId:'capacity',frame:'root',move:'growUp',sources:['receiver-readback'],files:['scripts/box/capability-routing.mjs'],operation:'admission-qualification',acceptance:['hosted-readback'],alternatives:['reuse-registered-instrument','offline-receiver-repair']};
const contract={id:'capacity',files:['scripts/box/','src/lib/work/']};
const state={frame:'root',next:'growUp'};
test('diagnosis becomes an offered option under native Grow Up',()=>assert.equal(proposeRepairOption(option,contract,state).status,'offered'));
test('offered option carries no execution authority',()=>assert.deepEqual(proposeRepairOption(option,contract,state).pending,['native-claim','scoped-operation-authorization']));
test('wrong ticket cannot inherit claim',()=>assert.equal(proposeRepairOption({...option,ticketId:'polyhaven'},contract,state).reason,'wrong-ticket-or-move'));
test('wrong native move cannot advance',()=>assert.equal(proposeRepairOption({...option,move:'cleanUp'},contract,state).reason,'wrong-ticket-or-move'));
test('file outside ticket contract cannot be proposed here',()=>assert.equal(proposeRepairOption({...option,files:['public/sect/heaven.html']},contract,state).reason,'missing-evidence-or-outside-file-scope'));
test('missing source cannot become work',()=>assert.equal(proposeRepairOption({...option,sources:[]},contract,state).reason,'missing-evidence-or-outside-file-scope'));
test('native claim and operation authorization permit bounded option only',()=>{const x=proposeRepairOption(option,contract,state,{claimVerified:true,operationAuthorized:true});assert.equal(x.status,'admissible-option');assert.equal(x.authority,'none')});

// The qualification contract lives in this router, so its golden vectors run here too, without vitest or a database.
const {decideQualification,settleQualification}=await import('./capability-routing.mjs');
const vectors=JSON.parse(fs.readFileSync(new URL('../../src/lib/work/__tests__/fixtures/qualification/parity-vectors.json',import.meta.url)));
for (const v of vectors.route_vectors) test('qualification route '+v.name,()=>assert.deepEqual(decideQualification(v.obligation,v.snapshot,v.now),v.expected));
for (const v of vectors.return_vectors) test('qualification return '+v.name,()=>assert.deepEqual(settleQualification({...v,route:v.snapshot.routes.find(r=>r.route_id===v.route_id),at:v.now}),v.expected));
