import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { MANDATORY_MOVES as RULE_MANDATORY, MOVES, PASSABLE_MOVES, moveKey, passOverErrors, type Move } from '@/lib/board/move-rules'

/**
 * The five basic moves of the work loop, in order. The move order, the mandatory set and the skip rule come from the one
 * rule module, src/lib/board/move-rules.ts (NPG-15, position ou-1490-yields); this file keeps the claim's fenced stages,
 * which use that module's `fenced` policy: forward only, a stage skipped only by an exemption Wake Up or Open Up recorded.
 */
export const LOOP_MOVES = MOVES
export type LoopMove = Move
export const MANDATORY_MOVES: readonly LoopMove[] = RULE_MANDATORY
export const EXEMPTABLE_MOVES: readonly LoopMove[] = PASSABLE_MOVES

export interface LoopExemption {
  move: 'cleanUp' | 'growUp'
  reason: string
  by: 'wakeUp' | 'openUp'
}
export interface LoopSkip {
  move: 'cleanUp' | 'growUp'
  reason: string
}
export interface LoopCheck {
  command: string
  exit: number
}
export interface CloseEvidence {
  check?: LoopCheck
  url?: string
}

export const loopMove = (raw: unknown): LoopMove | null => moveKey(raw)

const clip = (v: unknown, max: number): string => typeof v === 'string' ? v.trim().slice(0, max) : ''
const cleanList = (raw: unknown): unknown[] => Array.isArray(raw) ? raw : []

export function cleanExemptions(raw: unknown, by: LoopMove): LoopExemption[] | string {
  const rows = cleanList(raw)
  if (!rows.length) return []
  if (by !== 'wakeUp' && by !== 'openUp') return `${by} cannot exempt a later move; only Wake Up or Open Up can`
  const out: LoopExemption[] = []
  for (const row of rows) {
    const o = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>
    const move = loopMove(o.move)
    const reason = clip(o.reason, 500)
    if (move !== 'cleanUp' && move !== 'growUp') return 'only Clean Up and Grow Up can be exempted'
    if (!reason) return `exemption for ${move} needs a reason`
    if (!out.some(e => e.move === move)) out.push({ move, reason, by })
  }
  return out
}

export function cleanSkips(raw: unknown): LoopSkip[] | string {
  const rows = cleanList(raw)
  const out: LoopSkip[] = []
  for (const row of rows) {
    const o = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>
    const move = loopMove(o.move)
    const reason = clip(o.reason, 500)
    if (move !== 'cleanUp' && move !== 'growUp') return 'Wake Up, Open Up and Show Up cannot be skipped'
    if (!reason) return `skip for ${move} needs a reason`
    if (!out.some(e => e.move === move)) out.push({ move, reason })
  }
  return out
}

export function closeEvidence(raw: unknown): CloseEvidence | string {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const url = clip(o.url, 2000)
  if (url && !/^https:\/\//.test(url)) return 'evidence url must start with https://'
  const rawCheck = o.check && typeof o.check === 'object' ? o.check as Record<string, unknown> : null
  const command = rawCheck ? clip(rawCheck.command, 1000) : ''
  const exit = rawCheck ? rawCheck.exit : undefined
  if (rawCheck && command && !Number.isInteger(exit)) return 'check exit must be an integer'
  const check = rawCheck && command && Number.isInteger(exit) ? { command, exit: exit as number } : undefined
  if (!url && !check) return 'Show Up needs a check command and its exit status, or an https link'
  if (rawCheck && !check) return 'check needs a command and an integer exit status'
  return { ...(check ? { check } : {}), ...(url ? { url } : {}) }
}

export function closeResult(summary: string, evidence: CloseEvidence): string {
  const parts = [summary.trim()]
  if (evidence.url) parts.push(evidence.url)
  if (evidence.check) parts.push(`check: ${evidence.check.command} (exit ${evidence.check.exit})`)
  return parts.filter(Boolean).join('\n').slice(0, 2000)
}

/** The exemptions already recorded on completed Wake Up and Open Up records. */
export function exemptionsOf(moves: { move: string; status: string; exemption: unknown }[]): LoopExemption[] {
  const out: LoopExemption[] = []
  for (const m of moves) {
    if (m.status !== 'done' || (m.move !== 'wakeUp' && m.move !== 'openUp') || !Array.isArray(m.exemption)) continue
    for (const row of m.exemption) {
      if (!row || typeof row !== 'object') continue
      const e = row as Partial<LoopExemption>
      if ((e.move === 'cleanUp' || e.move === 'growUp') && typeof e.reason === 'string' && e.by === m.move)
        out.push({ move: e.move, reason: e.reason, by: e.by })
    }
  }
  return out
}

export interface StageStep {
  move: LoopMove
  status: 'open' | 'skipped'
  reason?: string
  exemptionBy?: 'wakeUp' | 'openUp'
}

/**
 * What comes after the move just completed. A Clean Up or Grow Up stage is skipped with a validated reason (cleanSkips:
 * one of those two, a non-empty reason), ahead of the move just completed and never past a stage still open; an exemption
 * Wake Up or Open Up recorded earlier is kept on the skipped stage. Show Up is always the last open stage.
 */
export function planAfter(
  completed: LoopMove,
  exemptions: LoopExemption[],
  skips: LoopSkip[],
): { ok: true; steps: StageStep[] } | { ok: false; error: string } {
  const start = LOOP_MOVES.indexOf(completed)
  if (start < 0) return { ok: false, error: 'unknown move' }
  if (completed === 'showUp') return { ok: false, error: 'Show Up closes the ticket with work_finish' }
  const ahead = LOOP_MOVES.slice(start + 1)
  for (const s of skips) if (!ahead.includes(s.move)) return { ok: false, error: `skip for ${s.move} is not ahead of ${completed}` }
  const steps: StageStep[] = []
  let opened = false
  for (const move of ahead) {
    if (opened) {
      if (skips.some(s => s.move === move))
        return { ok: false, error: `cannot skip ${move} while ${steps[steps.length - 1]?.move} is still open` }
      continue
    }
    const skip = skips.find(s => s.move === move)
    if (skip) {
      const exemption = exemptions.find(e => e.move === move)
      const refused = passOverErrors({ between: [move], skipped: [skip], exempted: exemption ? [exemption] : [], done: [] }, 'fenced')
      if (refused.length) return { ok: false, error: refused[0] }
      steps.push({ move, status: 'skipped', reason: skip.reason, ...(exemption ? { exemptionBy: exemption.by } : {}) })
      continue
    }
    steps.push({ move, status: 'open' })
    opened = true
  }
  if (!steps.some(s => s.status === 'open')) {
    // Show Up is never skippable, so the loop always has an open stage after a non-final move.
    return { ok: false, error: 'Show Up must stay open' }
  }
  return { ok: true, steps }
}

export function makeSessionSecret(): string {
  return randomBytes(24).toString('base64url')
}

export function hashSessionSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

export function sessionSecretMatches(secret: string, hash: string): boolean {
  if (!secret || !/^[a-f0-9]{64}$/.test(hash)) return false
  const given = createHash('sha256').update(secret).digest()
  return timingSafeEqual(given, Buffer.from(hash, 'hex'))
}

export const sessionKeyOf = (id: string, secret: string): string => `${id}.${secret}`

export function parseSessionKey(raw: unknown): { id: string; secret: string } | null {
  if (typeof raw !== 'string') return null
  const at = raw.indexOf('.')
  if (at <= 0 || at === raw.length - 1) return null
  const id = raw.slice(0, at).trim(), secret = raw.slice(at + 1).trim()
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id) || !/^[A-Za-z0-9_-]{16,120}$/.test(secret)) return null
  return { id, secret }
}
