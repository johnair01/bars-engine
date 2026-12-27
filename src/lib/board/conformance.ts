import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Verifies the signed receipt scripts/box/conformance.py writes beside a round's judge.json (conformance.json).
 * The box measures real files (GLB triangle and material counts, rig names, palette, silhouette) and signs the result
 * with BOX_RECEIPT_KEY; this gate recomputes the signature and refuses a round the receipt does not clear.
 */
export type ConformanceResult = { kind: string; key: string; status: 'pass' | 'fail' | 'unmeasured'; detail: string }
export type ConformanceReceipt = {
  schema?: string
  contractId?: string | null
  glbSha256?: string
  results?: ConformanceResult[]
  ok?: boolean
  capturedAt?: number
  mac?: string
}

/** Same bytes the box signs: sorted keys, no spaces (json.dumps sort_keys, separators (",", ":")). */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  if (v && typeof v === 'object')
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(v)
}

/** Python's json.dumps escapes non-ASCII; do the same so the two sides sign identical bytes. */
function asciiEscaped(s: string): string {
  return s.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

export type ConformanceVerdict = { ok: boolean; reasons: string[]; failing: ConformanceResult[] }

export function verifyConformance(text: string, key: string | undefined, maxAgeS = 7 * 24 * 3600, now = Date.now() / 1000): ConformanceVerdict {
  const no = (reason: string, failing: ConformanceResult[] = []): ConformanceVerdict => ({ ok: false, reasons: [reason], failing })
  let rec: ConformanceReceipt
  try {
    rec = JSON.parse(text) as ConformanceReceipt
  } catch {
    return no('conformance.json is not JSON; run scripts/box/conformance.py on the box again')
  }
  if (!key || key.length < 32) return no('BOX_RECEIPT_KEY is not set here, so the conformance receipt cannot be verified')
  if (!rec.mac || !Array.isArray(rec.results)) return no('conformance.json carries no signature or results')
  const { mac, ...body } = rec
  const want = createHmac('sha256', Buffer.from(key)).update(asciiEscaped(canon(body))).digest('hex')
  const a = Buffer.from(mac), b = Buffer.from(want)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return no('conformance.json signature does not match: it was not signed by the box, or was edited')
  if (typeof rec.capturedAt !== 'number' || now - rec.capturedAt > maxAgeS)
    return no('conformance.json is older than seven days; run scripts/box/conformance.py again')
  const failing = rec.results.filter((r) => r.status !== 'pass')
  if (!rec.results.length) return no('conformance.json holds no results')
  if (failing.length || rec.ok === false)
    return { ok: false, reasons: [`conformance: ${failing.map((r) => `${r.kind}:${r.key} ${r.status}`).join(', ') || 'receipt says not ok'}`], failing }
  return { ok: true, reasons: [], failing: [] }
}
