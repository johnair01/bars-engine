// Pure, opt-in capability routing proof. No queue writes, network, secrets, or model calls.
// Inputs must come from the authenticated Council and independent qualification service,
// never directly from a model. This module is not yet a claim or completion authorization boundary.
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
