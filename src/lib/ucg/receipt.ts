import { type AtlasRow, type Deck, UCG_VERSION, atlasDigest, sha256 } from './core'
export function receiptText(o: { rows: AtlasRow[]; deckSha: string; deckVersion: string; checks: { name: string; ok: boolean; detail?: string }[]; unresolved: string[] }) {
  const failed = o.checks.filter((c) => !c.ok)
  return [
    `UCG Foundry 001 qualification receipt (${UCG_VERSION})`,
    `Deck: allyship-deck v${o.deckVersion} sha256 ${o.deckSha}`,
    `Atlas: ${o.rows.length}/120 cards, digest ${atlasDigest(o.rows)}`,
    `Result: ${failed.length ? 'FAIL' : 'PASS'} (${o.checks.length - failed.length}/${o.checks.length} checks)`,
    ...o.checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.detail ? ': ' + c.detail : ''}`),
    `Unresolved for the author (${o.unresolved.length}): ${o.unresolved.join(' | ')}`,
    'No player data, no minting, original deck unchanged.',
  ].join('\n')
}
export const deckSha = (raw: string) => sha256(raw)
export type { Deck }
