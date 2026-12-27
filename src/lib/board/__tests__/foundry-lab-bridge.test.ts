import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { APPROVED_LAB, FIXTURE, chunkPlan, compactReceipt, newPending, verifyArtifactMessage, verifyReadback } from '../foundry-lab-bridge'

// SYNTHETIC fixture: deterministic JSON padded to 879555 bytes. Its SHA is its own; the ACTUAL warrior package is not in this repo.
function synthetic(bytes: number = FIXTURE.bytes) {
  const head = '{"synthetic":true,"pad":"'
  const tail = '"}'
  const buf = Buffer.alloc(bytes, 'a')
  buf.write(head, 0); buf.write(tail, bytes - tail.length)
  return buf
}
const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const win = {}
const art = synthetic()
const exp = { sha: sha(art), bytes: art.length }
const msg = (p: { nonce: string }, over: Record<string, unknown> = {}, source: unknown = win) => ({ source, data: { nonce: p.nonce, artifact: ab(art), ...over } })

describe('foundry lab bridge (synthetic fixture)', () => {
  it('accepts exact payload from the exact frame', async () => {
    const p = newPending(win)
    expect(await verifyArtifactMessage(p, msg(p), Date.now(), exp)).toMatchObject({ ok: true, size: 879555, sha: exp.sha })
  })
  it('refuses wrong frame, nonce, replay, expiry', async () => {
    let p = newPending(win)
    expect(await verifyArtifactMessage(p, msg(p, {}, {}), Date.now(), exp)).toEqual({ ok: false, gate: 'wrong-source-frame' })
    expect(await verifyArtifactMessage(p, msg(p, { nonce: 'x' }), Date.now(), exp)).toEqual({ ok: false, gate: 'wrong-nonce' })
    await verifyArtifactMessage(p, msg(p), Date.now(), exp)
    expect(await verifyArtifactMessage(p, msg(p), Date.now(), exp)).toEqual({ ok: false, gate: 'replayed-request' })
    p = newPending(win, 0)
    expect(await verifyArtifactMessage(p, msg(p), 10 * 60_000, exp)).toEqual({ ok: false, gate: 'expired-request' })
    expect(await verifyArtifactMessage(newPending(null), { source: null, data: {} }, Date.now(), exp)).toEqual({ ok: false, gate: 'wrong-source-frame' })
  })
  it('refuses oversize, size, sha, malformed package, bad message', async () => {
    const p = () => newPending(win)
    let q = p()
    expect((await verifyArtifactMessage(q, msg(q, { artifact: ab(Buffer.alloc(FIXTURE.bytes + 1)) }), Date.now(), exp))).toEqual({ ok: false, gate: 'oversized-input' })
    q = p(); expect((await verifyArtifactMessage(q, msg(q, { artifact: ab(synthetic(100)) }), Date.now(), exp))).toEqual({ ok: false, gate: 'size-mismatch' })
    const flipped = Buffer.from(art); flipped[100] = 98
    q = p(); expect((await verifyArtifactMessage(q, msg(q, { artifact: ab(flipped) }), Date.now(), exp))).toEqual({ ok: false, gate: 'sha-mismatch' })
    const bad = Buffer.alloc(50, 'z'); const e2 = { sha: sha(bad), bytes: 50 }
    q = p(); expect((await verifyArtifactMessage(q, msg(q, { artifact: ab(bad) }), Date.now(), e2))).toEqual({ ok: false, gate: 'malformed-package' })
    const arr = Buffer.from('[1,2]'); const e3 = { sha: sha(arr), bytes: 5 }
    q = p(); expect((await verifyArtifactMessage(q, msg(q, { artifact: ab(arr) }), Date.now(), e3))).toEqual({ ok: false, gate: 'malformed-package' })
    q = p(); expect((await verifyArtifactMessage(q, { source: win, data: 'str' }, Date.now(), exp))).toEqual({ ok: false, gate: 'malformed-message' })
    q = p(); expect((await verifyArtifactMessage(q, msg(q, { artifact: 'x' }), Date.now(), exp))).toEqual({ ok: false, gate: 'malformed-message' })
  })
  it('default expected pin is the warrior SHA, so the synthetic fixture is refused against it', async () => {
    const p = newPending(win)
    expect(await verifyArtifactMessage(p, msg(p))).toEqual({ ok: false, gate: 'sha-mismatch' })
  })
  it('readback: chunks reassemble and corruption refuses', async () => {
    const parts = chunkPlan(art.length).map(([a, b]) => ab(art.subarray(a, b)))
    expect(parts.length).toBe(1)
    expect(await verifyReadback(parts, exp)).toMatchObject({ ok: true, sha: exp.sha })
    const bad = Buffer.from(art); bad[7] = 1
    expect(await verifyReadback([ab(bad)], exp)).toEqual({ ok: false, gate: 'readback-sha-mismatch' })
    expect(await verifyReadback([ab(art.subarray(1))], exp)).toEqual({ ok: false, gate: 'readback-size-mismatch' })
  })
  it('receipt is compact and verified only with readback', () => {
    const r = { fileId: 'foundry-file-x', sha: exp.sha, size: exp.bytes, verified: true, associationAlreadyStored: true }
    expect(new TextEncoder().encode(compactReceipt(r, true)).length).toBeLessThanOrEqual(8192)
    expect(JSON.parse(compactReceipt(r, false)).verified).toBe(false)
  })
  it('holds: no lab revision is approved/pinned', () => { expect(APPROVED_LAB).toBeNull() })
})
