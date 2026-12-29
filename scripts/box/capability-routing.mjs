// Pure, opt-in capability routing proof. No queue writes, network, secrets, or model calls.
// Inputs must come from the authenticated Council and independent qualification service,
// never directly from a model. This module is not yet a claim or completion authorization boundary.
import {createHash} from 'node:crypto';
const validId = x => typeof x === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(x);
const ids = x => Array.isArray(x) && x.every(validId) && new Set(x).size === x.length;
const nonnegative = x => Number.isSafeInteger(x) && x >= 0;
const ordered = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const modes = ['deterministic','model'];
const allowedLanes = ['claude','freebuff','deepai','zo','calrunian'];

export function routeUndertaking(task, providers, nowMs, knownLanes = allowedLanes) {
  const blocked = (reason, exclusions = []) => ({status:'blocked',reason,exclusions});
  if (!task || task.version !== 1 || !validId(task.id) || !modes.includes(task.mode) ||
      !ids(task.lanes) || !task.lanes.length || !task.lanes.every(x=>knownLanes.includes(x)) ||
      !ids(task.capabilities) || !task.capabilities.length || !ids(task.operations) || !task.operations.length ||
      !ids(task.dependencies) || !ids(task.verifiedDependencies) || !ids(task.contextRefs) ||
      !ids(task.evidence) || !task.evidence.length || !validId(task.strand) ||
      !validId(task.stage) || !['wake','open','clean','grow','show'].includes(task.move) ||
      !nonnegative(task.maxCostMicros) || !nonnegative(task.maxSeconds) || !task.maxSeconds ||
      !nonnegative(task.maxTokens) || !nonnegative(nowMs) || !Array.isArray(providers))
    return blocked('invalid-contract');
  if (task.state !== 'ready' || task.authorized !== true || task.gateReady !== true)
    return blocked('authority-or-gate');
  if (!task.dependencies.every(x=>task.verifiedDependencies.includes(x)))
    return blocked('missing-dependency');
  if (task.mode === 'deterministic' && task.maxTokens !== 0) return blocked('deterministic-token-budget');
  if (task.lanes.includes('zo') && task.lanes.length !== 1)
    return blocked('explicit-night-lane-only');
  const seen = new Set();
  if (providers.some(p=>!p || !validId(p.id) || seen.has(p.id) || !seen.add(p.id)))
    return blocked('invalid-provider-registry');
  const exclusions = [], eligible = [];
  for (const p of providers) {
    let reason = null;
    if (!task.lanes.includes(p.lane)) reason = 'lane-not-authorized';
    else if (p.mode !== task.mode) reason = 'wrong-mode';
    else if (p.authenticated !== true || p.reachable !== true || p.qualified !== true ||
             !nonnegative(p.qualificationUntilMs) || p.qualificationUntilMs <= nowMs)
      reason = 'not-currently-qualified';
    else if (!ids(p.capabilities) || !task.capabilities.every(x=>p.capabilities.includes(x)))
      reason = 'missing-capability';
    else if (!ids(p.operations) || !task.operations.every(x=>p.operations.includes(x)))
      reason = 'operation-not-authorized';
    else if (!nonnegative(p.availableSlots) || p.availableSlots === 0)
      reason = 'no-capacity';
    else if (!nonnegative(p.quotaRemaining) || p.quotaRemaining === 0)
      reason = 'quota-unknown-or-exhausted';
    else if (!nonnegative(p.costUpperMicros) || p.costUpperMicros > task.maxCostMicros)
      reason = 'cost-unknown-or-over-budget';
    else if (!nonnegative(p.secondsUpper) || p.secondsUpper > task.maxSeconds ||
             !nonnegative(p.tokensUpper) || p.tokensUpper > task.maxTokens)
      reason = 'resource-budget';
    if (reason) exclusions.push({providerId:p.id,reason});
    else eligible.push(p);
  }
  exclusions.sort((a,b)=>ordered(a.providerId,b.providerId));
  eligible.sort((a,b)=>a.costUpperMicros-b.costUpperMicros ||
    task.lanes.indexOf(a.lane)-task.lanes.indexOf(b.lane) ||
    a.secondsUpper-b.secondsUpper || ordered(a.id,b.id));
  if (!eligible.length) return blocked('no-qualified-provider',exclusions);
  const p=eligible[0];
  return {status:'recommended',providerId:p.id,lane:p.lane,exclusions,
    packet:{version:1,ticketId:task.id,strand:task.strand,stage:task.stage,move:task.move,
      mode:task.mode,contextRefs:[...task.contextRefs],allowedOperations:[...task.operations],
      requiredEvidence:[...task.evidence],maxCostMicros:task.maxCostMicros,
      maxSeconds:task.maxSeconds,maxTokens:task.maxTokens}};
}

// Accept only evidence supplied by an independent trusted verifier. Caller must authenticate it,
// resolve artifact hashes and enforce the actual lease/claim before any state transition.
export function checkEvidence(packet, receipt) {
  if (!packet || !receipt || receipt.ticketId !== packet.ticketId ||
      receipt.verdict !== 'pass' || !ids(packet.requiredEvidence) || !packet.requiredEvidence.length ||
      !ids(receipt.verifiedEvidence)) return {ok:false,reason:'invalid-or-failed-receipt'};
  const missing=packet.requiredEvidence.filter(x=>!receipt.verifiedEvidence.includes(x));
  return missing.length ? {ok:false,reason:'missing-evidence',missing} : {ok:true};
}

// Candidate admission projection for the existing pure router. Inputs are trusted server
// readbacks, NOT model assertions; this returns recommendations, never grants or claims.
// Reuse lane_availability, worker_health and the actual work-loop claim. A live claim is
// continuation authority for the frame only, not evidence of any operation qualification.
export function routeWithAdmission(task, providers, nowMs, snapshot) {
  const block=(reason,exclusions=[])=>({status:'blocked',reason,exclusions,authority:'none'});
  if (!snapshot || !nonnegative(nowMs) || !Array.isArray(snapshot.lanes) ||
      !Array.isArray(snapshot.health) || !ids(snapshot.lanes.map(x=>x?.lane)) ||
      !ids(snapshot.health.map(x=>x?.lane)) ||
      !snapshot.lanes.every(x=>['interactive','attended','unattended'].includes(x.kind)) ||
      !Number.isFinite(Date.parse(snapshot.at)) || Date.parse(snapshot.at)>nowMs ||
      nowMs-Date.parse(snapshot.at)>60000 ||
      !Number.isFinite(Date.parse(snapshot.refs?.healthAt)) || Date.parse(snapshot.refs.healthAt)>nowMs ||
      nowMs-Date.parse(snapshot.refs.healthAt)>60000) return block('missing-or-stale-admission-snapshot');
  const lane=snapshot.lanes.find(x=>x.lane===task?.lane);
  const claim=snapshot.claim;
  if (task?.state==='claimed') {
    if (!lane || !claim || claim.authenticated!==true || claim.sameSession!==true ||
        claim.ticketId!==task.id || claim.lane!==task.lane ||
        !Number.isFinite(Date.parse(claim.leaseUntil)) || Date.parse(claim.leaseUntil)<=nowMs)
      return block('live-claim-unverified');
    // Do not apply unattended dispatch health to an already admitted live session.
    return {status:'continue-current-claim',lane:task.lane,authority:'none',
      operationQualification:'not-established',automaticDispatch:false};
  }
  if (!task || !Array.isArray(task.lanes) || !Array.isArray(providers)) return block('invalid-contract');
  if (!ids(providers.map(p=>p?.id))) return block('invalid-provider-registry');
  if (task.lanes.includes('zo') && task.lanes.length!==1) return block('explicit-night-lane-only');
  const pull=snapshot.requestedPull;
  if (pull && (pull.authenticated!==true || pull.ticketId!==task.id || !task.lanes.includes(pull.lane) ||
      !snapshot.lanes.some(l=>l.lane===pull.lane && l.kind!=='unattended' &&
        (l.requiresOwnIdentity!==true || pull.identityVerified===true))))
    return block('explicit-pull-authority-unverified');
  const eligible=[], exclusions=[];
  for (const p of providers) {
    const l=snapshot.lanes.find(x=>x.lane===p?.lane);
    const h=snapshot.health.find(x=>x.lane===p?.lane);
    const g=p?.operationGrant;
    let reason;
    if (!l || l.available!==true) reason='lane-unavailable';
    else if (pull && p.lane!==pull.lane) reason='outside-explicit-pull';
    else if (l.kind!=='unattended' && !pull) reason='pull-only-not-auto-dispatch';
    else if (pull ? h?.eligibility?.claiming?.allowed!==true : h?.eligibility?.routing?.allowed!==true)
      reason=pull?'pull-capacity-not-established':'routing-health-not-established';
    else if (g?.inheritedReceipt && !inheritedQualification(task,p.lane,g.inheritedReceipt,nowMs).eligible) reason='inherited-qualification-outside-scope';
    else if (!g || g.verified!==true || g.providerId!==p.id || g.lane!==p.lane ||
             !nonnegative(g.expiresAtMs) || g.expiresAtMs<=nowMs ||
             !validId(g.evidenceRef) || !ids(g.operations) || !Array.isArray(task.operations) ||
             !task.operations.every(x=>g.operations.includes(x)) ||
             !ids(g.capabilities) || !Array.isArray(task.capabilities) ||
             !task.capabilities.every(x=>g.capabilities.includes(x))) reason='scoped-grant-not-established';
    if (reason) exclusions.push({providerId:p?.id,reason});
    else eligible.push(p);
  }
  const result=routeUndertaking(task,eligible,nowMs,snapshot.lanes.map(x=>x.lane));
  return {...result,...(pull && result.status==='recommended'?{status:'pull-offer'}:{}),authority:'none',automaticDispatch:false,
    exclusions:[...exclusions,...(result.exclusions??[])].sort((a,b)=>ordered(a.providerId,b.providerId))};
}

// A verifier may inherit a previous receipt for the exact operation and artifact.
// This is an eligibility read, not a grant. The admission caller must authenticate
// the receipt and its revocation status from the canonical source before calling.
export function inheritedQualification(task, lane, receipt, nowMs) {
  const no = reason => ({eligible:false,reason});
  if (!task || !validId(lane) || !receipt || !nonnegative(nowMs) ||
      receipt.independentVerified !== true || receipt.revoked !== false ||
      receipt.lane !== lane || !validId(receipt.id) ||
      !nonnegative(receipt.expiresAtMs) || receipt.expiresAtMs <= nowMs)
    return no('unverified-or-expired-receipt');
  if (!ids(task.operations) || !ids(task.capabilities) ||
      !ids(receipt.operations) || !ids(receipt.capabilities) ||
      !task.operations.every(x => receipt.operations.includes(x)) ||
      !task.capabilities.every(x => receipt.capabilities.includes(x)))
    return no('operation-outside-demonstrated-scope');
  if (!validId(task.artifactSha256) || !/^[a-f0-9]{64}$/.test(task.artifactSha256) ||
      receipt.artifactSha256 !== task.artifactSha256)
    return no('artifact-version-not-demonstrated');
  return {eligible:true,receiptId:receipt.id,lane,artifactSha256:task.artifactSha256,
    operations:[...task.operations],capabilities:[...task.capabilities],
    expiresAtMs:receipt.expiresAtMs};
}

// Diagnose into a reviewable option without turning a model's proposed fix into authority.
// The native move result and ticket contract are trusted readbacks supplied by the caller.
export function proposeRepairOption(candidate, ticket, moveState, admission) {
  const refuse = reason => ({status:'refused',reason});
  if (!candidate || !ticket || !moveState || !validId(ticket.id) ||
      candidate.ticketId !== ticket.id || candidate.frame !== moveState.frame ||
      candidate.move !== moveState.next || !['cleanUp','growUp'].includes(candidate.move))
    return refuse('wrong-ticket-or-move');
  if (!ids(candidate.sources) || !candidate.sources.length ||
      !Array.isArray(candidate.files) || !candidate.files.length ||
      !candidate.files.every(x => typeof x === 'string' && x.length > 0 && !x.startsWith('/') && !x.split('/').includes('..')) ||
      !Array.isArray(ticket.files) ||
      !candidate.files.every(file => ticket.files.some(allowed =>
        file === allowed || (allowed.endsWith('/') && file.startsWith(allowed)))))
    return refuse('missing-evidence-or-outside-file-scope');
  if (!validId(candidate.operation) || !ids(candidate.acceptance) || !candidate.acceptance.length ||
      !ids(candidate.alternatives) || !candidate.alternatives.length)
    return refuse('incomplete-option');
  if (admission?.claimVerified !== true || admission?.operationAuthorized !== true)
    return {status:'offered',ticketId:ticket.id,frame:candidate.frame,move:candidate.move,
      sources:[...candidate.sources],alternatives:[...candidate.alternatives],
      pending:[...(admission?.claimVerified === true ? [] : ['native-claim']),
        ...(admission?.operationAuthorized === true ? [] : ['scoped-operation-authorization'])]};
  return {status:'admissible-option',ticketId:ticket.id,frame:candidate.frame,move:candidate.move,
    operation:candidate.operation,files:[...candidate.files],acceptance:[...candidate.acceptance],
    authority:'none'};
}

// Qualification contract v1: the same decisions as the Pydantic reference
// (record great-cultivation-qualification-contract-v1-candidate-008), kept beside the router it extends.
// Pure. Every Trusted* value is built by the server's own readers (src/lib/work/queue-shared.ts), never from a request.
// A key is for matching and deduplication; it authorizes nothing. Parity is held by the golden vectors in
// src/lib/work/__tests__/fixtures/qualification and by the tests that read them.
const REF={type:'string',max:256}, HEX64=/^[0-9a-f]{64}$/, HEX40=/^[0-9a-f]{40}$/;
const RECIPE=/^[a-z][a-z0-9_./-]*@[1-9][0-9]*$/, CHECK=/^[a-z][a-z0-9_./-]*$/;
const text=pattern=>({type:'string',pattern}), oneOf=(...values)=>({type:'enum',values});
const int=min=>({type:'int',min}), list=(item,min=0)=>({type:'list',item,min});
const opt=(field,value=null)=>({...field,optional:true,value});
const nullable=field=>opt({...field,nullable:true});
const BOOL={type:'bool'}, TIME={type:'time'}, DIGEST=text(HEX64);
const PHASES=oneOf('component','integration_tree','hosted_readback');
const ISOLATION=oneOf('no_db','disposable_db','readonly_hosted');
const KIND=oneOf('local','ci','unattended','attended');
const TARGET={type:'target'};
const ORIGIN={type:'object',fields:{campaign_ref:REF,ticket_ref:REF,quest_ref:nullable(REF),goal_ref:REF,native_offer_ref:REF}};
const TARGETS={
  git:{kind:opt(oneOf('git'),'git'),repo:text(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),revision:text(HEX40),tree:nullable(text(HEX40)),schema_baseline:nullable(REF)},
  artifact:{kind:opt(oneOf('artifact'),'artifact'),artifact_ref:REF,digest:DIGEST}};
const ROUTE={route_id:REF,kind:KIND,instrument_id:REF,principal:REF,lane:nullable(REF),request_key:DIGEST,
  allowed_recipe:text(RECIPE),recipe_digest:DIGEST,grant_ref:REF,capability_receipt_ref:REF,authorization_readback_ref:REF,
  verifier:REF,observed_at:TIME,expires_at:TIME,revoked:BOOL,available:BOOL,can_access_private:BOOL,
  allowed_isolation:ISOLATION,automatic_dispatch_allowed:BOOL,session_ref:nullable(REF),ship_authority_ref:nullable(REF)};
const MODELS={
  Obligation:{version:opt(oneOf('qualification/v1'),'qualification/v1'),origin:ORIGIN,operation:text(RECIPE),recipe:text(RECIPE),
    recipe_digest:DIGEST,target:TARGET,phase:PHASES,privacy:oneOf('public_fixture','private'),isolation:ISOLATION,
    checks:list({type:'object',fields:{check_id:text(CHECK),min_assertions:int(1)}},1),ship_authority_ref:nullable(REF)},
  TrustedSnapshot:{at:TIME,expires_at:TIME,requester_session:REF,coverage_complete:BOOL,source_refs:list(REF,1),
    routes:list({type:'object',fields:ROUTE,model:'TrustedRoute'}),authorized_request_keys:list(DIGEST),ship_authorities:opt(list(REF),[])},
  TrustedRoute:ROUTE,
  TrustedStart:{request_key:DIGEST,route_id:REF,instrument_id:REF,principal:REF,grant_ref:REF,kind:KIND,started_at:TIME,
    start_receipt_ref:REF,claim_id:nullable(REF),fencing_token:nullable(int(1)),job_id:nullable(REF)},
  ExecutionReceipt:{request_key:DIGEST,start_receipt_ref:REF,route_id:REF,principal:REF,target:TARGET,recipe_digest:DIGEST,
    isolation:ISOLATION,actual_environment_ref:REF,isolation_evidence_ref:REF,ended_at:TIME,
    checks:list({type:'object',fields:{check_id:text(CHECK),passed:int(0),failed:int(0),skipped:int(0),exit_code:int(0),evidence_ref:REF}},1),
    evidence_digest:DIGEST},
  TrustedSettlement:{request_key:DIGEST,receipt_key:DIGEST,verifier:REF,evidence_readback_ref:REF,authority_readback_ref:REF,
    checked_at:TIME,expires_at:TIME,evidence_verified:BOOL,grant_not_revoked:BOOL,start_fence_or_job_verified:BOOL,
    persisted_receipt_ref:REF,origin_link_ref:REF,verified_origin:ORIGIN}};

const STAMP=/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d:\d\d)$/;
// Pydantic writes UTC as Z, drops a zero fraction and pads any other to microseconds.
function stamp(value) {
  const m=typeof value==='string' && STAMP.exec(value);
  if (!m || !Number.isFinite(Date.parse(m[1]+'T'+m[2]+m[4]))) return null;
  const [y,mo,d]=m[1].split('-').map(Number), days=new Date(Date.UTC(y,mo,0)).getUTCDate();
  if (d>days || m[2]>'23:59:59') return null;
  const frac=(m[3]??'').padEnd(6,'0');
  return m[1]+'T'+m[2]+(Number(frac)?'.'+frac:'')+(/^[+-]00:00$/.test(m[4])?'Z':m[4]);
}
/** Whole microseconds, so two times compare as the reference compares them. */
function micros(value) {
  const m=STAMP.exec(value);
  return Date.parse(m[1]+'T'+m[2]+m[4])*1000+Number((m[3]??'').padEnd(6,'0'));
}
function readField(field,value,path) {
  if (value===null && field.nullable) return null;
  const bad=()=>{throw new Error('invalid '+path)};
  if (field.type==='string') return typeof value==='string' && value.length && (!field.max || [...value].length<=field.max) &&
    (!field.pattern || field.pattern.test(value)) ? value : bad();
  if (field.type==='enum') return field.values.includes(value) ? value : bad();
  if (field.type==='bool') return typeof value==='boolean' ? value : bad();
  if (field.type==='int') return Number.isSafeInteger(value) && value>=field.min ? value : bad();
  if (field.type==='time') return stamp(value) ?? bad();
  if (field.type==='list') return Array.isArray(value) && value.length>=field.min ? value.map((x,i)=>readField(field.item,x,path+'.'+i)) : bad();
  if (field.type==='target') return readFields(TARGETS[Object.hasOwn(TARGETS,value?.kind)?value.kind:'']??bad(),value,path);
  const out=readFields(field.fields,value,path);
  if (field.model) checkModel(field.model,out);
  return out;
}
function readFields(fields,value,path) {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('invalid '+path);
  for (const key of Object.keys(value)) if (!Object.hasOwn(fields,key)) throw new Error('unexpected '+path+'.'+key);
  const out={};
  for (const [key,field] of Object.entries(fields)) {
    if (!Object.hasOwn(value,key)) { if (!field.optional) throw new Error('missing '+path+'.'+key); out[key]=structuredClone(field.value); }
    else out[key]=readField(field,value[key],path+'.'+key);
  }
  return out;
}
const unique=values=>new Set(values).size===values.length;
function checkModel(model,x) {
  const no=why=>{throw new Error(why)};
  if (model==='Obligation') {
    if (!unique(x.checks.map(c=>c.check_id))) no('duplicate check ID');
    if (x.phase==='integration_tree' && !x.target.tree) no('integration requires exact combined git tree');
    if (x.isolation==='disposable_db' && x.target.kind==='git' && !x.target.schema_baseline) no('DB test requires explicit schema baseline');
    if (x.phase==='hosted_readback') { if (x.isolation!=='readonly_hosted' || !x.ship_authority_ref) no('hosted readback requires read-only scope and ship authority reference'); }
    else if (x.isolation==='readonly_hosted' || x.ship_authority_ref) no('hosted readback is a distinct obligation');
  } else if (model==='TrustedRoute') {
    if (micros(x.expires_at)<=micros(x.observed_at)) no('invalid capability validity interval');
    if (x.verifier===x.principal) no('independent capability verification required');
    if (['attended','local'].includes(x.kind) && x.automatic_dispatch_allowed) no('attended/local session cannot be classified as unattended dispatch');
    if (['attended','unattended'].includes(x.kind) && !x.lane) no('worker route must name existing lane');
    if (x.kind==='local' && !x.session_ref) no('local route must identify current session');
  } else if (model==='TrustedSnapshot') {
    if (micros(x.expires_at)<=micros(x.at) || !unique(x.routes.map(r=>r.route_id))) no('invalid snapshot interval or duplicate route');
  } else if (model==='TrustedStart') {
    if (x.kind!=='ci' ? !x.claim_id || x.fencing_token===null || x.job_id : !x.job_id || x.claim_id || x.fencing_token!==null)
      no(x.kind==='ci'?'CI requires actual registered job receipt':'session work requires native claim and fence');
  } else if (model==='ExecutionReceipt') {
    if (!unique(x.checks.map(c=>c.check_id))) no('duplicate check results');
  } else if (model==='TrustedSettlement' && micros(x.expires_at)<=micros(x.checked_at)) no('invalid settlement interval');
}
/** Read one contract model, with its defaults filled, or throw naming the field. */
export function readQualification(model,value) {
  const out=readFields(MODELS[model],value,model);
  checkModel(model,out);
  return out;
}
/** Sorted keys, no spaces, ASCII only: byte for byte what the Python reference hashes. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return '['+value.map(canonicalJson).join(',')+']';
  if (value && typeof value==='object') return '{'+Object.keys(value).sort(ordered).map(k=>canonicalJson(k)+':'+canonicalJson(value[k])).join(',')+'}';
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
}
const digestOf=value=>createHash('sha256').update(canonicalJson(value)).digest('hex');
const keyOf=(model,value)=>{const x=readQualification(model,value);return digestOf({...x,checks:[...x.checks].sort((a,b)=>ordered(a.check_id,b.check_id))})};
export const obligationKey=o=>keyOf('Obligation',o);
export const receiptKey=r=>keyOf('ExecutionReceipt',r);

function ineligible(o,key,r,s,now) {
  if (!(micros(s.at)<=now && now<micros(s.expires_at))) return 'stale_snapshot';
  if (!s.authorized_request_keys.includes(key)) return 'native_offer_not_authorized';
  if (r.request_key!==key || r.allowed_recipe!==o.recipe || r.recipe_digest!==o.recipe_digest) return 'wrong_scope';
  if (!(micros(r.observed_at)<=now && now<micros(r.expires_at)) || r.revoked) return 'stale_or_revoked';
  if (!r.available) return 'unavailable';
  if (r.allowed_isolation!==o.isolation) return 'isolation_mismatch';
  if (o.privacy==='private' && (!r.can_access_private || r.kind==='ci')) return 'private_access_denied';
  if (o.phase==='hosted_readback' && (!s.ship_authorities.includes(o.ship_authority_ref) || r.ship_authority_ref!==o.ship_authority_ref)) return 'ship_authority_missing';
  if (r.kind==='local' && r.session_ref!==s.requester_session) return 'not_current_session';
  if (['ci','unattended'].includes(r.kind) && !r.automatic_dispatch_allowed) return 'dispatch_not_authorized';
  return null;
}
/** Which proven route may be offered this obligation. An offer, never a dispatch; partial coverage is never "no fit". */
export function decideQualification(obligation,snapshot,at) {
  const o=readQualification('Obligation',obligation), s=readQualification('TrustedSnapshot',snapshot), now=micros(stamp(at));
  const request_key=obligationKey(o), answer=(state,route_id,reasons)=>({request_key,state,route_id,source_refs:s.source_refs,reasons});
  if (!(micros(s.at)<=now && now<micros(s.expires_at))) return answer('unknown',null,['stale_snapshot']);
  const rank=['local','ci','unattended','attended'], rejected=[], valid=[];
  for (const r of [...s.routes].sort((a,b)=>rank.indexOf(a.kind)-rank.indexOf(b.kind) || ordered(a.route_id,b.route_id))) {
    const why=ineligible(o,request_key,r,s,now);
    if (why) rejected.push(r.route_id+':'+why); else valid.push(r);
  }
  if (valid.length) return answer(valid[0].kind==='local'?'local_ready':valid[0].kind==='attended'?'attended_offer':'dispatch_offer',valid[0].route_id,rejected);
  return answer(s.coverage_complete?'no_fit':'unknown',null,rejected.length?rejected:['no_routes_observed']);
}
/** Does this receipt settle this obligation? The caller persists the answer and holds the fence. */
export function settleQualification(input) {
  const o=readQualification('Obligation',input.obligation), s=readQualification('TrustedSnapshot',input.snapshot);
  const r=readQualification('TrustedRoute',input.route), start=readQualification('TrustedStart',input.start);
  const receipt=readQualification('ExecutionReceipt',input.receipt), v=readQualification('TrustedSettlement',input.verification);
  const now=micros(stamp(input.at)), key=obligationKey(o), receipt_key=receiptKey(receipt), same=(a,b)=>canonicalJson(a)===canonicalJson(b);
  const answer=(state,reasons,continuation,persisted_receipt_ref=null)=>({state,request_key:key,origin:o.origin,receipt_key,reasons,continuation,persisted_receipt_ref});
  const started=micros(start.started_at), bad=[];
  if (!s.routes.some(x=>same(x,r)) || ineligible(o,key,r,s,now)) bad.push('route_not_currently_eligible');
  if (!(micros(r.observed_at)<=started && started<micros(r.expires_at))) bad.push('start_outside_capability_window');
  if (!same([start.request_key,start.route_id,start.instrument_id,start.principal,start.grant_ref,start.kind],
    [key,r.route_id,r.instrument_id,r.principal,r.grant_ref,r.kind])) bad.push('wrong_start_scope');
  if (!same([receipt.request_key,receipt.route_id,receipt.principal,receipt.start_receipt_ref],[key,r.route_id,r.principal,start.start_receipt_ref])) bad.push('wrong_receipt_origin');
  if (!same([receipt.target,receipt.recipe_digest,receipt.isolation],[o.target,o.recipe_digest,o.isolation])) bad.push('wrong_execution_scope');
  const ended=micros(receipt.ended_at), checked=micros(v.checked_at);
  if (!(started<=ended && ended<=checked && checked<=now && now<micros(v.expires_at))) bad.push('invalid_receipt_time');
  if (!same(v.verified_origin,o.origin)) bad.push('wrong_origin_link');
  if (v.request_key!==key || v.receipt_key!==receipt_key) bad.push('wrong_verified_content');
  if (v.verifier===start.principal || !(v.evidence_verified && v.grant_not_revoked && v.start_fence_or_job_verified)) bad.push('unverified_evidence_or_authority');
  const got=new Map(receipt.checks.map(c=>[c.check_id,c]));
  if (got.size!==o.checks.length || o.checks.some(c=>!got.has(c.check_id))) bad.push('missing_or_unrequested_checks');
  if (bad.length) return answer('unverified',bad,'reconcile_existing_receipt');
  const failures=o.checks.filter(c=>{const g=got.get(c.check_id);return g.exit_code || g.failed || g.skipped || g.passed<c.min_assertions}).map(c=>c.check_id);
  return failures.length ? answer('failed_checks',failures,'retain_obligation',v.persisted_receipt_ref)
    : answer('qualified',[],'call_native_next_move',v.persisted_receipt_ref);
}

// The recipes a qualification may name. An obligation carries a recipe's id and digest, never a command of its own.
const recipe=(operation,commands,isolation='disposable_db')=>{const body={operation,isolation,commands};return Object.freeze({...body,digest:digestOf(body)})};
export const QUALIFICATION_RECIPES=Object.freeze({
  'postgres/local-build@1':recipe('postgres/verify@1',['scripts/local/dev.sh up','scripts/local/check.sh --build']),
  'postgres/regression@1':recipe('postgres/verify@1',['scripts/local/dev.sh up','scripts/local/dev.sh run npx vitest run <check_id>']),
  // Existing Box registered job; its isolation is offline, never authenticated hosted gameplay.
  'browser/verify-qualifying@1':recipe('browser/offline-webgl@1',['browser-verify-qualifying'],'no_db'),
});


/** Scope of the existing offline browser probe; a successful attempt must carry rendered evidence.
 *  Called only on an existing fenced receipt, then independently verified by the queue.
 *  A CDP timeout is explicit missing transport, not a failed world check or a grant.
 */
export function browserProbeFault(probe, obligation, recipe) {
  if (!probe || !obligation || recipe?.operation !== 'browser/offline-webgl@1' ||
      obligation.phase === 'hosted_readback' || obligation.isolation !== 'no_db') return 'browser-probe-wrong-scope';
  const browser=probe.browser;
  if (!browser || browser.transport !== 'ready') return browser?.transport === 'timeout' ? 'browser-transport-timeout' : 'browser-transport-unverified';
  if (browser.network !== 'none' || browser.webgl !== true || browser.rendered !== true ||
      typeof browser.witness_ref !== 'string' || !browser.witness_ref || !HEX64.test(browser.witness_sha256 ?? '')) return 'browser-render-witness-missing';
  const t=obligation.target;
  if (t?.kind === 'git') {
    if (probe.revision !== t.revision || (t.tree && probe.tree !== t.tree)) return 'browser-probe-target-mismatch';
  } else if (t?.kind === 'artifact') {
    if (browser.artifact_ref !== t.artifact_ref || browser.artifact_sha256 !== t.digest) return 'browser-probe-target-mismatch';
  } else return 'browser-probe-target-mismatch';
  return null;
}
