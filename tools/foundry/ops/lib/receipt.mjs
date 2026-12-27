/**
 * The browser-verify receipt: one JSON object that answers, for one commit, what ran, what passed, what the evidence
 * is, and whether the run can be believed.
 *
 * Bridge 002's receipt was `{operation, ticketId, commit, exitCode, passed, expected, outputSha256, verdict,
 * modelTokens}`. This keeps every one of those fields and adds named assertions and fingerprinted stills, so a receipt
 * from either bridge can be read by the same reader.
 *
 * `outputSha256` is the sha256 of the canonical JSON of the receipt without that field: two receipts have the same
 * fingerprint exactly when nothing in them differs, and a receipt whose stills changed is a different receipt (FR-007).
 */
import { createHash } from 'node:crypto'

export const RECEIPT_VERSION = 1
export const VERDICTS = ['pass', 'fail', 'refused', 'error']

/** JSON with its object keys in one order, so a fingerprint does not move when a key is written earlier. */
export function canonicalJson(value) {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
}

export function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex')
}

/** Counts a receipt carries, and the merge gate reads. */
export function countsOf(assertions = []) {
  const count = status => assertions.filter(a => a.status === status).length
  return {
    expected: assertions.length,
    passed: count('pass'),
    failed: count('fail'),
    skipped: count('skip'),
  }
}

/** `pass` only when nothing failed and something ran. A run with no assertions is not a pass. */
export function verdictOf(assertions = []) {
  const counts = countsOf(assertions)
  if (counts.failed > 0) return 'fail'
  if (counts.passed === 0) return 'fail'
  return 'pass'
}

/** Add the fingerprint. Everything else in the object is covered by it. */
export function sealReceipt(receipt) {
  const { outputSha256: _ignored, ...rest } = receipt
  return { ...rest, outputSha256: sha256Hex(canonicalJson(rest)) }
}

/** The four numbers `/api/board/receipts` has always taken, plus what the extended route accepts. */
export function mergeGateSummary(receipt) {
  return {
    sha: receipt.commit,
    passed: receipt.counts.passed,
    failed: receipt.counts.failed,
    skipped: receipt.counts.skipped,
    seconds: receipt.seconds,
    operation: receipt.operation,
    verdict: receipt.verdict,
    exitCode: receipt.exitCode,
    ticketId: receipt.ticketId,
    manifestSha256: receipt.manifest?.sha256,
    modelTokens: receipt.modelTokens,
    assertions: (receipt.assertions ?? []).map(a => ({ name: a.name, status: a.status })),
    evidence: (receipt.evidence ?? []).map(e => ({
      viewport: e.viewport,
      sha256: e.sha256,
      bytes: e.bytes,
      shot: e.shot,
    })),
  }
}

/**
 * Build a receipt. Callers pass the facts and nothing derived: counts, verdict and the merge-gate summary are computed
 * here so two callers cannot disagree about what a run was.
 */
export function buildReceipt({
  registry,
  ticketId,
  commit,
  branch = null,
  dirty = false,
  manifest = null,
  isolation = null,
  startedAt,
  finishedAt,
  seconds,
  exitCode,
  assertions = [],
  evidence = [],
  diagnostics = [],
  extra = {},
}) {
  const counts = countsOf(assertions)
  return sealReceipt({
    operation: 'browser-verify',
    version: RECEIPT_VERSION,
    registry,
    ticketId,
    commit,
    branch,
    dirty,
    manifest,
    isolation,
    startedAt,
    finishedAt,
    seconds,
    exitCode,
    counts,
    assertions,
    evidence,
    diagnostics,
    verdict: verdictOf(assertions),
    modelTokens: 0,
    ...extra,
  })
}
