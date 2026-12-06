// Pure, opt-in capability routing proof. No queue writes, network, secrets, or model calls.
// Inputs must come from the authenticated Council and independent qualification service,
// never directly from a model. This module is not yet a claim or completion authorization boundary.
const validId = x => typeof x === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(x);
const ids = x => Array.isArray(x) && x.every(validId) && new Set(x).size === x.length;
const nonnegative = x => Number.isSafeInteger(x) && x >= 0;
const ordered = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const modes = ['deterministic','model'];
const allowedLanes = ['claude','freebuff','deepai','zo','calrunian'];

export function routeUndertaking(task, providers, nowMs) {
  const blocked = (reason, exclusions = []) => ({status:'blocked',reason,exclusions});
  if (!task || task.version !== 1 || !validId(task.id) || !modes.includes(task.mode) ||
      !ids(task.lanes) || !task.lanes.length || !task.lanes.every(x=>allowedLanes.includes(x)) ||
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
