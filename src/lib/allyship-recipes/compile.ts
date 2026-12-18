import { createHash } from 'node:crypto'
import type { CompiledQuest, Recipe } from './types'

export const MAX_DEPTH = 4 // bounded recursion

export function stableId(...parts: string[]): string {
  return 'aq_' + createHash('sha256').update(parts.join('\u0001')).digest('hex').slice(0, 16)
}

export interface Integrity {
  ok: boolean
  errors: string[]
}

/** Dependency integrity: known keys, no self-edge, no cycle in REQUIRED edges, bounded depth. */
export function validateRecipe(r: Recipe): Integrity {
  const errors: string[] = []
  const keys = new Set(r.subquests.map((s) => s.key))
  if (keys.size !== r.subquests.length) errors.push(`${r.recipeId}: duplicate subquest key`)
  for (const d of r.dependencies) {
    if (!keys.has(d.from) || !keys.has(d.to)) errors.push(`${r.recipeId}: dependency ${d.from}->${d.to} names an unknown subquest`)
    if (d.from === d.to) errors.push(`${r.recipeId}: self dependency ${d.from}`)
  }
  const req = new Map<string, string[]>()
  for (const d of r.dependencies) if (d.required) req.set(d.from, [...(req.get(d.from) ?? []), d.to])
  const state = new Map<string, 1 | 2>()
  let maxDepth = 0
  const visit = (k: string, depth: number): void => {
    maxDepth = Math.max(maxDepth, depth)
    if (state.get(k) === 2) return
    if (state.get(k) === 1) {
      errors.push(`${r.recipeId}: required-dependency cycle through ${k}`)
      return
    }
    state.set(k, 1)
    for (const n of req.get(k) ?? []) visit(n, depth + 1)
    state.set(k, 2)
  }
  for (const k of keys) visit(k, 0)
  if (maxDepth > MAX_DEPTH) errors.push(`${r.recipeId}: required depth ${maxDepth} exceeds ${MAX_DEPTH}`)
  if (r.agency.autoPost || r.agency.autoComplete) errors.push(`${r.recipeId}: automatic posting or completion is not allowed`)
  const origin = r.subquests.find((s) => s.moveId === r.originMoveId)
  if (!origin) errors.push(`${r.recipeId}: origin move ${r.originMoveId} has no subquest`)
  else if (origin.domain !== r.originDomain) errors.push(`${r.recipeId}: origin subquest domain differs from origin domain`)
  for (const s of r.subquests) {
    if (s.moveId === null && s.mapping === 'authored') errors.push(`${r.recipeId}/${s.key}: authored mapping needs a move id`)
  }
  return { ok: errors.length === 0, errors }
}

/** Deterministic compile: same recipe, same quests, same ids, same order. */
export function compileRecipe(r: Recipe): CompiledQuest[] {
  const idOf = (key: string) => stableId(r.recipeId, key)
  const sorted = [...r.subquests].sort((a, b) => a.key.localeCompare(b.key))
  return sorted.map((s) => ({
    questId: idOf(s.key),
    recipeId: r.recipeId,
    subquestKey: s.key,
    domain: s.domain,
    originDomain: r.originDomain,
    originMoveId: r.originMoveId,
    moveId: s.moveId,
    mapping: s.mapping,
    title: s.label,
    dependsOn: r.dependencies
      .filter((d) => d.from === s.key)
      .map((d) => ({ questId: idOf(d.to), required: d.required }))
      .sort((a, b) => a.questId.localeCompare(b.questId)),
    status: 'offered' as const,
    evidenceKind: s.evidenceKind,
  }))
}

/** Replay ledger: applying the same compile twice mints nothing new. Offers only; never completes. */
export function applyToLedger(ledger: Map<string, CompiledQuest>, quests: CompiledQuest[]): { added: number; skipped: number } {
  let added = 0
  let skipped = 0
  for (const q of quests) {
    if (ledger.has(q.questId)) skipped++
    else {
      ledger.set(q.questId, q)
      added++
    }
  }
  return { added, skipped }
}
