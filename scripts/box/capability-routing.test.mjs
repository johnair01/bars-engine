import assert from 'node:assert/strict';
import { routeUndertaking, checkEvidence } from './capability-routing.mjs';
const now=1000;
const task={version:1,id:'first-spark',strand:'first-spark',stage:'verification',move:'clean',
 mode:'deterministic',state:'ready',authorized:true,gateReady:true,lanes:['calrunian','claude'],
 capabilities:['local-db','http-test'],operations:['first-spark-route-check'],
 dependencies:['approved-ref'],verifiedDependencies:['approved-ref'],contextRefs:['record-006'],
 evidence:['exit-zero','route-receipt'],maxCostMicros:0,maxSeconds:120,maxTokens:0};
const runner={id:'box-runner',lane:'calrunian',mode:'deterministic',authenticated:true,reachable:true,
 qualified:true,qualificationUntilMs:2000,capabilities:['local-db','http-test'],
 operations:['first-spark-route-check'],availableSlots:1,quotaRemaining:1,costUpperMicros:0,secondsUpper:100,tokensUpper:0};
const local={...runner,id:'local-model',mode:'model'};
let n=0;
const test=(name,fn)=>{fn();n++;console.log('PASS '+name)};
const route=(t=task,ps=[runner])=>routeUndertaking(t,ps,now);
test('deterministic runner chosen without model',()=>assert.equal(route(task,[local,runner]).providerId,runner.id));
test('model alone cannot execute test',()=>assert.equal(route(task,[local]).reason,'no-qualified-provider'));
test('missing browser capability blocks',()=>assert.equal(route({...task,capabilities:['browser']}).reason,'no-qualified-provider'));
test('unknown qualification blocks',()=>assert.equal(route(task,[{...runner,qualified:false}]).reason,'no-qualified-provider'));
test('expired qualification blocks',()=>assert.equal(route(task,[{...runner,qualificationUntilMs:now}]).reason,'no-qualified-provider'));
test('unauthorized operation blocks',()=>assert.equal(route({...task,operations:['unapproved-shell']}).reason,'no-qualified-provider'));
test('missing prerequisite blocks',()=>assert.equal(route({...task,verifiedDependencies:[]}).reason,'missing-dependency'));
test('held and unsigned gates block',()=>{assert.equal(route({...task,state:'held'}).reason,'authority-or-gate');assert.equal(route({...task,gateReady:false}).reason,'authority-or-gate')});
test('unknown cost not free',()=>assert.equal(route(task,[{...runner,costUpperMicros:null}]).reason,'no-qualified-provider'));
test('quota unknown fails closed',()=>assert.equal(route(task,[{...runner,quotaRemaining:null}]).reason,'no-qualified-provider'));
test('capacity exhausted fails closed',()=>assert.equal(route(task,[{...runner,availableSlots:0}]).reason,'no-qualified-provider'));
test('paid escalation cannot exceed budget',()=>assert.equal(route(task,[{...runner,costUpperMicros:1}]).reason,'no-qualified-provider'));
test('unlisted lane cannot claim',()=>assert.equal(route(task,[{...runner,lane:'freebuff'}]).reason,'no-qualified-provider'));
test('stable tie break independent of input order',()=>{const z={...runner,id:'z'},a={...runner,id:'a'};assert.equal(route(task,[z,a]).providerId,'a');assert.deepEqual(route(task,[z,a]),route(task,[a,z]))});
test('duplicate provider identity rejected',()=>assert.equal(route(task,[runner,runner]).reason,'invalid-provider-registry'));
test('legacy free form input blocked',()=>assert.equal(route({id:'legacy',brief:'do this'}).reason,'invalid-contract'));
test('explicit night lane policy preserved',()=>assert.equal(route({...task,lanes:['zo','claude']}).reason,'explicit-night-lane-only'));
test('small model receives only bounded extraction contract',()=>{const t={...task,mode:'model',capabilities:['extract'],operations:['extract-record'],maxTokens:300};const p={...local,capabilities:['extract'],operations:['extract-record'],tokensUpper:250};const r=route(t,[p,runner]);assert.equal(r.providerId,p.id);assert.deepEqual(r.packet.allowedOperations,['extract-record']);assert.deepEqual(r.packet.contextRefs,['record-006'])});
test('missing evidence cannot close',()=>{const p=route().packet;assert.equal(checkEvidence(p,{ticketId:task.id,verdict:'pass',verifiedEvidence:['exit-zero']}).ok,false)});
test('wrong ticket or failed verifier cannot close',()=>{const p=route().packet;assert.equal(checkEvidence(p,{ticketId:'other',verdict:'pass',verifiedEvidence:task.evidence}).ok,false);assert.equal(checkEvidence(p,{ticketId:task.id,verdict:'fail',verifiedEvidence:task.evidence}).ok,false)});
test('complete independent evidence accepted by pure predicate',()=>assert.equal(checkEvidence(route().packet,{ticketId:task.id,verdict:'pass',verifiedEvidence:task.evidence}).ok,true));
console.log(n+' assertions groups passed');
