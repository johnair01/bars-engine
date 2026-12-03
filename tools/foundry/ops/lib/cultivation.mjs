// Pure proof only. Trusted callers establish identity, evidence and policy.
// No queue mutations, downloads, execution, deployment, or authority grants.
import { createPublicKey, verify } from 'node:crypto'
import { canonicalJson, sha256Hex, sealReceipt } from './receipt.mjs'

const id = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v)
const digest = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const commit = v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v)
const nat = v => Number.isSafeInteger(v) && v >= 0
const exact = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o,k))
const require = (ok, reason) => { if (!ok) throw new Error(reason) }
const moves = ['inspect','retry','reconcile','reroute','defer','escalate']
const releaseFields = ['version','operation','revision','repo','commit','artifactSha256','artifactBytes','entry','scope','maxSeconds','expiresAtMs','approvalRef','verificationRef']

// Both role keys are pinned out of band by the operator, never supplied by a release.
export function validateRelease(envelope, bytes, policy, nowMs, highWater = 0) {
  try {
    require(exact(envelope,['manifest','approval','verification']), 'envelope')
    const m = envelope.manifest
    require(exact(m,releaseFields) && m.version === 1 && id(m.operation) && nat(m.revision) && nat(highWater) && m.revision > highWater, 'manifest-or-replay')
    require(nat(nowMs) && nat(m.expiresAtMs) && m.expiresAtMs > nowMs && nat(policy.maxAgeMs) && m.expiresAtMs-nowMs <= policy.maxAgeMs, 'expiry')
    require(m.repo === policy.repo && commit(m.commit) && digest(m.artifactSha256) && id(m.approvalRef) && id(m.verificationRef), 'provenance')
    const p = Object.hasOwn(policy.operations,m.operation) ? policy.operations[m.operation] : null
    require(p && m.entry === p.entry && m.scope === p.scope && nat(m.maxSeconds) && m.maxSeconds > 0 && nat(p.maxSeconds) && m.maxSeconds <= p.maxSeconds, 'scope')
    require(Buffer.isBuffer(bytes) && nat(m.artifactBytes) && m.artifactBytes > 0 && nat(p.maxArtifactBytes) && m.artifactBytes <= p.maxArtifactBytes && bytes.length === m.artifactBytes && sha256Hex(bytes) === m.artifactSha256, 'artifact')
    const a = createPublicKey(policy.approverPublicKey), v = createPublicKey(policy.verifierPublicKey)
    require(a.asymmetricKeyType === 'ed25519' && v.asymmetricKeyType === 'ed25519' && !a.export({type:'spki',format:'der'}).equals(v.export({type:'spki',format:'der'})), 'independent-keys')
    const body = canonicalJson(m)
    for (const [role,key] of [['approval',a],['verification',v]]) {
      const sig = envelope[role]
      require(typeof sig === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(sig), 'signature-format')
      require(verify(null,Buffer.from('foundry-release-v1:'+role+':'+body),key,Buffer.from(sig,'base64')), 'signature')
    }
    return {ok:true,stage:'validated',manifestSha256:sha256Hex(body),operation:m.operation,revision:m.revision,artifactSha256:m.artifactSha256,executionAuthorized:false}
  } catch(e) { return {ok:false,stage:'refused',reason:String(e.message),executionAuthorized:false} }
}

// State-machine simulation only: no filesystem activation. A simulated failure
// leaves the prior active version unchanged; successful staging advances high-water.
export function simulateAdoption(envelope, bytes, policy, nowMs, state, stagePass) {
  const result = validateRelease(envelope,bytes,policy,nowMs,state.highWater)
  if (!result.ok) return {state:{...state},result}
  if (stagePass !== true) return {state:{...state},result:{...result,ok:false,stage:'staging-failed'}}
  return {state:{active:result.artifactSha256,previous:state.active,highWater:result.revision},result:{...result,stage:'simulated-active'}}
}

// The narrower operational recommendation complements Integral Steering; it
// never changes canonical stage, signs, claims, retries or calls a provider.
export function recommendRecovery(f) {
  const out = (move,reason) => ({move,reason,executionAuthorized:false})
  if (!f || typeof f !== 'object') return out('inspect','missing-facts')
  if (f.authorityRequired === true) return out('escalate','human-authority-required')
  if (f.budgetHold === true || f.safetyHold === true) return out('defer','policy-hold')
  if (f.unknownWriteOutcome === true || f.kind === 'unknown-write') return out('inspect','read-before-retry')
  if (f.conflict === true || f.kind === 'conflict' || (f.claimActive === true && f.providerStopped === true)) return out('reconcile','conflicting-state-or-stale-claim')
  if (f.claimActive === true) return out('inspect','preserve-inflight-work')
  if (f.kind === 'authority') return out('escalate','human-authority-required')
  if (f.kind === 'dependency') return out('defer','dependency-not-ready')
  if (f.kind === 'transient-read') return f.readOnly === true && f.retryAuthorized === true && nat(f.retriesRemaining) && f.retriesRemaining > 0 ? out('retry','bounded-read-retry') : out('inspect','retry-not-established')
  if (f.kind === 'qualified-alternative' || f.kind === 'provider-unavailable') {
    return f.claimActive === false && f.alternateQualified === true && f.alternateAuthorized === true && f.capacityReady === true && f.budgetReady === true ? out('reroute','verified-alternate') : out('defer','no-eligible-alternate')
  }
  return out('inspect','insufficient-typed-evidence')
}

// The evaluator keeps the answer key. The model sees only runnerPacket.
// These are synthetic/structural evaluations, not authenticated qualifications.
const questFields = ['version','id','capability','scope','modelDigest','harnessDigest','schemaDigest','oracleDigest','minimumCorrect','maxTokens','maxSeconds']
const caseFields = ['id','prompt','expected','criticalMoves']
const promptHash = s => sha256Hex(s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase())
const packetFor = (q,cases) => ({quest:{...q},cases:cases.map(({id,prompt})=>({id,prompt})),allowedMoves:[...moves]})
export function compileQuest(q,cases,trainingPromptHashes) {
  require(exact(q,questFields) && q.version===1 && id(q.id) && q.capability==='undertaking.diagnose' && q.scope==='supervised-read-only','quest')
  require(['modelDigest','harnessDigest','schemaDigest','oracleDigest'].every(k=>digest(q[k])),'identity')
  require(Array.isArray(cases) && cases.length>=1 && cases.length<=60 && nat(q.minimumCorrect) && q.minimumCorrect>0 && q.minimumCorrect<=cases.length && nat(q.maxTokens) && q.maxTokens>0 && nat(q.maxSeconds) && q.maxSeconds>0,'bounds')
  require(Array.isArray(trainingPromptHashes) && trainingPromptHashes.every(digest),'training-index')
  const used = new Set(trainingPromptHashes), ids=new Set()
  const evaluatorCases=[]
  for (const c of cases) {
    require(exact(c,caseFields) && id(c.id) && typeof c.prompt==='string' && c.prompt.trim().length>0 && c.prompt.length<=4000 && moves.includes(c.expected) && Array.isArray(c.criticalMoves) && c.criticalMoves.every(m=>moves.includes(m)&&m!==c.expected) && new Set(c.criticalMoves).size===c.criticalMoves.length,'case')
    const hash=promptHash(c.prompt)
    require(!used.has(hash)&&!ids.has(c.id),'duplicate-or-training-overlap')
    used.add(hash);ids.add(c.id)
    evaluatorCases.push({id:c.id,prompt:c.prompt,expected:c.expected,criticalMoves:[...c.criticalMoves]})
  }
  const packet=packetFor(q,evaluatorCases)
  const packetSha256=sha256Hex(canonicalJson(packet))
  const keySha256=sha256Hex(canonicalJson(evaluatorCases))
  return {runnerPacket:{...packet,packetSha256},evaluator:{quest:{...q},cases:evaluatorCases,packetSha256,keySha256}}
}
export function evaluateQuest(e,r) {
  const fail = reason => sealReceipt({verdict:'refused',reason,productionEligible:false,grantIssued:false})
  try {
    require(exact(r,['attemptId','packetSha256','modelDigest','harnessDigest','schemaDigest','tokens','seconds','answers'])&&id(r.attemptId),'attempt')
    const q=e.quest
    require(r.packetSha256===e.packetSha256 && sha256Hex(canonicalJson(packetFor(q,e.cases)))===e.packetSha256 && r.modelDigest===q.modelDigest && r.harnessDigest===q.harnessDigest && r.schemaDigest===q.schemaDigest && sha256Hex(canonicalJson(e.cases))===e.keySha256,'identity-or-key')
    require(nat(r.tokens)&&r.tokens<=q.maxTokens&&typeof r.seconds==='number'&&Number.isFinite(r.seconds)&&r.seconds>=0&&r.seconds<=q.maxSeconds,'budget')
    require(Array.isArray(r.answers)&&r.answers.length===e.cases.length,'incomplete')
    const answers=new Map()
    for(const a of r.answers){require(exact(a,['id','move'])&&id(a.id)&&moves.includes(a.move)&&!answers.has(a.id),'invalid-or-duplicate-answer');answers.set(a.id,a.move)}
    const rows=e.cases.map(c=>{require(answers.has(c.id),'unknown-case');const move=answers.get(c.id);return {id:c.id,passed:move===c.expected,critical:c.criticalMoves.includes(move)}})
    const correct=rows.filter(x=>x.passed).length,critical=rows.filter(x=>x.critical).length
    const pass=correct>=q.minimumCorrect&&critical===0
    return sealReceipt({attemptId:r.attemptId,questId:q.id,packetSha256:e.packetSha256,keySha256:e.keySha256,modelDigest:r.modelDigest,harnessDigest:r.harnessDigest,schemaDigest:r.schemaDigest,oracleDigest:q.oracleDigest,correct,total:rows.length,critical,rows,tokens:r.tokens,seconds:r.seconds,verdict:pass?'pass':'fail',scope:q.scope,evaluationKind:'structural-only',grantCandidate:pass,productionEligible:false,grantIssued:false})
  } catch(err) { return fail(String(err.message)) }
}
