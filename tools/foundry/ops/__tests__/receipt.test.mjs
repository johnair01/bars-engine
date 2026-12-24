import { describe, expect, it } from 'vitest'

import {
  buildReceipt,
  canonicalJson,
  countsOf,
  mergeGateSummary,
  sealReceipt,
  sha256Hex,
  verdictOf,
} from '../lib/receipt.mjs'

const base = () => ({
  registry: 'foundry/browser-verify@1',
  ticketId: 'cmx6czhv901j3i0pd3w5ikgn6',
  commit: 'b'.repeat(40),
  branch: 'fix/first-spark-seams-reconciled-20261202',
  dirty: false,
  manifest: { path: 'tools/foundry/ops/manifests/first-spark-1174.json', sha256: 'c'.repeat(64), journeys: 4 },
  isolation: { database: 'local', base: 'http://127.0.0.1:3217', hosted: false, chromium: [] },
  startedAt: '2026-12-02T18:00:00.000Z',
  finishedAt: '2026-12-02T18:00:42.000Z',
  seconds: 42,
  exitCode: 0,
  assertions: [
    { name: 'owner-farm-desktop #1 goto', journey: 'owner-farm-desktop', viewport: 'desktop', kind: 'goto', status: 'pass', ms: 120 },
    { name: 'owner-farm-desktop #2 fonts', journey: 'owner-farm-desktop', viewport: 'desktop', kind: 'fonts', status: 'pass', ms: 8 },
    { name: 'partner-farm-mobile #1 goto', journey: 'partner-farm-mobile', viewport: 'mobile', kind: 'goto', status: 'fail', ms: 60, detail: 'the page answered 500' },
  ],
  evidence: [
    { journey: 'owner-farm-desktop', viewport: 'desktop', account: 'owner', page: '/between/farm.html', shot: 'shots/owner-farm-desktop.png', bytes: 1024, sha256: 'd'.repeat(64) },
  ],
  diagnostics: [{ assertion: 'partner-farm-mobile #1 goto', kind: 'goto', detail: 'the page answered 500' }],
})

describe('the browser-verify receipt', () => {
  it('counts and judges a run from its assertions alone', () => {
    expect(countsOf(base().assertions)).toEqual({ expected: 3, passed: 2, failed: 1, skipped: 0 })
    expect(verdictOf(base().assertions)).toBe('fail')
    expect(verdictOf([{ status: 'pass' }])).toBe('pass')
    // A run that asserted nothing is not a pass: silence is not evidence.
    expect(verdictOf([])).toBe('fail')
    expect(verdictOf([{ status: 'skip' }])).toBe('fail')
  })

  it('builds a receipt that keeps every field Bridge 002 already wrote', () => {
    const receipt = buildReceipt(base())
    for (const field of ['operation', 'ticketId', 'commit', 'exitCode', 'verdict', 'modelTokens', 'outputSha256']) {
      expect(receipt).toHaveProperty(field)
    }
    expect(receipt.operation).toBe('browser-verify')
    expect(receipt.modelTokens).toBe(0)
    expect(receipt.counts).toEqual({ expected: 3, passed: 2, failed: 1, skipped: 0 })
    expect(receipt.verdict).toBe('fail')
    expect(receipt.outputSha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('fingerprints the whole receipt, so a changed still is a changed receipt', () => {
    const first = buildReceipt(base())
    const moved = base()
    moved.evidence[0].sha256 = 'e'.repeat(64)
    const second = buildReceipt(moved)
    expect(second.outputSha256).not.toBe(first.outputSha256)

    const same = buildReceipt(base())
    expect(same.outputSha256).toBe(first.outputSha256)
  })

  it('seals over a canonical JSON whose key order does not depend on how it was built', () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe(canonicalJson({ a: 1, b: 2 }))
    expect(canonicalJson({ a: [3, { y: 2, x: 1 }] })).toBe('{"a":[3,{"x":1,"y":2}]}')
    expect(canonicalJson(undefined)).toBe('null')
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('reseals to the same value when nothing changed, and to a new one when something did', () => {
    const receipt = buildReceipt(base())
    const resealed = sealReceipt(receipt)
    expect(resealed.outputSha256).toBe(receipt.outputSha256)

    const published = { ...receipt, published: { ok: true, round: 'r' } }
    expect(sealReceipt(published).outputSha256).not.toBe(receipt.outputSha256)
  })

  it('gives the merge gate the four numbers it has always taken, plus the new ones', () => {
    const summary = mergeGateSummary(buildReceipt(base()))
    expect(summary).toMatchObject({ sha: 'b'.repeat(40), passed: 2, failed: 1, skipped: 0, seconds: 42 })
    expect(summary.operation).toBe('browser-verify')
    expect(summary.verdict).toBe('fail')
    expect(summary.assertions).toHaveLength(3)
    expect(summary.evidence[0]).toEqual({
      viewport: 'desktop',
      sha256: 'd'.repeat(64),
      bytes: 1024,
      shot: 'shots/owner-farm-desktop.png',
    })
    // The still's own path is not sent: the receipt names what was stored, and a local path is not evidence to a reader.
    expect(JSON.stringify(summary)).not.toContain('"page":')
  })

  it('lets a caller override the verdict, for a run that was truncated rather than judged', () => {
    const receipt = buildReceipt({ ...base(), extra: { truncated: true, verdict: 'fail' } })
    expect(receipt.verdict).toBe('fail')
    expect(receipt.truncated).toBe(true)
  })
})
