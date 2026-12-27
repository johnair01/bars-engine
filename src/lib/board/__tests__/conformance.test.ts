import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHmac } from 'node:crypto'
import { join } from 'node:path'
import { verifyConformance } from '../conformance'

// fixture signed by scripts/box/conformance.py with the key below, so the two languages are checked against each other
const KEY = 'k'.repeat(32)
const text = readFileSync(join(__dirname, 'fixtures/conformance-receipt.json'), 'utf8')
const NOW = 1766000100

describe('verifyConformance', () => {
  it('accepts the box-signed receipt, accents and integral floats included', () => {
    expect(verifyConformance(text, KEY, 1e9, NOW)).toEqual({ ok: true, reasons: [], failing: [] })
  })
  it('refuses when no key is set here', () => {
    expect(verifyConformance(text, undefined, 1e9, NOW).ok).toBe(false)
  })
  it('refuses an edited receipt', () => {
    const r = JSON.parse(text); r.results[0].detail = 'edited'
    expect(verifyConformance(JSON.stringify(r), KEY, 1e9, NOW).reasons[0]).toMatch(/signature/)
  })
  it('refuses a receipt signed with another key', () => {
    expect(verifyConformance(text, 'z'.repeat(32), 1e9, NOW).ok).toBe(false)
  })
  it('refuses a stale receipt', () => {
    expect(verifyConformance(text, KEY, 10, NOW).reasons[0]).toMatch(/older/)
  })
  it('refuses a signed receipt that has a failing rule', () => {
    // a failing rule re-signed is still refused: sign it in node the same way the box does
    const r = JSON.parse(text); r.results[0].status = 'fail'; r.ok = false
    delete r.mac
    const canon = (v: unknown): string => Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon((v as any)[k])}`).join(',')}}` : JSON.stringify(v)
    r.mac = createHmac('sha256', KEY).update(canon(r).replace(/[\u007f-\uffff]/g, (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)).digest('hex')
    const v = verifyConformance(JSON.stringify(r), KEY, 1e9, NOW)
    expect(v.ok).toBe(false); expect(v.failing[0].status).toBe('fail')
  })
})
