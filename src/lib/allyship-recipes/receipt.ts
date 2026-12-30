import { createHash } from 'node:crypto'
import { compileRecipe } from './compile'
import type { Recipe } from './types'

export interface ReplayReceipt {
  deckVersion: string
  deckSha256: string
  recipes: number
  sourceCovered: number
  sourceTotal: number
  questCount: number
  questIdDigest: string
  builder: string
}

/** Copyable, deterministic: the digest changes only if a recipe, id or edge changes. */
export function replayReceipt(recipes: Recipe[], expectedCardIds: string[]): ReplayReceipt {
  const ids = recipes.flatMap((r) => compileRecipe(r).map((q) => q.questId + ':' + q.dependsOn.map((d) => d.questId + (d.required ? 'r' : 'o')).join(',')))
  const covered = new Set(recipes.filter((r) => !r.provenance.synthetic).map((r) => r.originMoveId))
  return {
    deckVersion: recipes[0].provenance.deckVersion,
    deckSha256: recipes[0].provenance.deckSha256,
    recipes: recipes.length,
    sourceCovered: expectedCardIds.filter((id) => covered.has(id)).length,
    sourceTotal: expectedCardIds.length,
    questCount: ids.length,
    questIdDigest: createHash('sha256').update(ids.join('\n')).digest('hex').slice(0, 24),
    builder: recipes[0].provenance.builder,
  }
}

export function receiptText(r: ReplayReceipt): string {
  return [
    `allyship-recipe-atlas replay receipt`,
    `deck ${r.deckVersion} sha256 ${r.deckSha256.slice(0, 16)}`,
    `source coverage ${r.sourceCovered}/${r.sourceTotal}`,
    `recipes ${r.recipes}, quests ${r.questCount}`,
    `digest ${r.questIdDigest}`,
    `builder ${r.builder}`,
  ].join('\n')
}
