import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
export const sha256 = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex')
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + canonical((v as Record<string, unknown>)[k])).join(',') + '}'
  return JSON.stringify(v)
}
export const hmac = (secret: string, msg: string) => createHmac('sha256', secret).update(msg).digest('hex')
export function safeEqualHex(a: string, b: string) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !/^[a-f0-9]+$/.test(a)) return false
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
}
