/**
 * A campaign can share its instance with others. Looking its ref up on `instance` alone finds nothing, and falling back to
 * the active instance reads or writes another campaign's. New code asks `resolveCampaignInstanceForRef` (its hub row) or
 * `resolveInstanceForCampaign` (its place). The lists are what was here on 2026-12-29: lower a number when you fix one, never
 * raise it. This reads source text, so a lookup written another way gets past it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const BY_REF_ON_INSTANCE: Record<string, number> = {
  'src/actions/admin-campaign-deck.ts': 3,
  'src/actions/ally-campaign.ts': 2,
  'src/actions/allyship-intake.ts': 1,
  'src/actions/campaign-attach.ts': 1,
  'src/actions/campaign-deck.ts': 1,
  'src/actions/campaign-portals.ts': 2,
  'src/actions/campaign-spoke-states.ts': 1,
  'src/actions/create-bar-from-move-choice.ts': 1,
  'src/actions/cyoa-intake.ts': 1,
  'src/actions/emit-bar-from-passage.ts': 1,
  'src/actions/npc-move-selection.ts': 1,
  'src/actions/offer-bar-from-dsw.ts': 1,
  'src/actions/plant-seed-from-cyoa.ts': 1,
  'src/actions/plant-seed-from-spoke.ts': 1,
  'src/actions/quest-engine.ts': 1,
  'src/actions/spoke-move-seeds.ts': 2,
  'src/actions/the-crossing-support.ts': 2,
  'src/app/admin/campaign/[ref]/community-character/page.tsx': 1,
  'src/app/adventure/[id]/play/page.tsx': 1,
  'src/app/api/adventures/[slug]/[nodeId]/route.ts': 1,
  'src/app/campaign/[ref]/begin/BeginPage.tsx': 1,
  'src/app/campaign/[ref]/fundraising/page.tsx': 1,
  'src/app/campaign/hub/page.tsx': 1,
  'src/app/campaign/page.tsx': 1,
  'src/app/campaign/spoke/[index]/page.tsx': 1,
  'src/lib/bar-quest-generation/campaign-phase.ts': 1,
  'src/lib/campaign-instance-resolve.ts': 1,
  'src/lib/campaign-leads/auth.ts': 1,
  'src/lib/campaign-map.ts': 2,
  'src/lib/campaign/instance-for-campaign.ts': 1,
  'src/lib/cultivation/chat/native-bar.ts': 1,
  'src/lib/cultivation/chat/store.ts': 1,
}

const ACTIVE_INSTANCE_NEAR_A_REF: Record<string, number> = {
  'src/actions/agent-game-loop.ts': 1,
  'src/actions/campaign-milestone-guidance.ts': 1,
  'src/actions/campaign-portals.ts': 1,
  'src/actions/library.ts': 1,
  'src/actions/quest-generation.ts': 1,
  'src/actions/quest-placement.ts': 1,
  'src/app/admin/adventures/[id]/passages/[passageId]/edit/actions.ts': 1,
  'src/app/admin/adventures/[id]/passages/[passageId]/edit/page.tsx': 1,
  'src/app/admin/templates/page.tsx': 1,
  'src/app/api/adventures/[slug]/[nodeId]/route.ts': 5,
  'src/app/campaign/page.tsx': 1,
  'src/app/event/page.tsx': 1,
  'src/app/map/page.tsx': 1,
  'src/lib/campaign-instance-resolve.ts': 1,
  'src/lib/donation-instance.ts': 1,
}

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = join(d, f)
  if (f === 'node_modules' || f === '__tests__') return []
  return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []
})
const byRef = (s: string) => [...s.matchAll(/OR:\s*\[\s*\{\s*(campaignRef|slug)\b[^}]*\},\s*\{\s*(slug|campaignRef)\b/g)].length
const active = (s: string) => (/\bcampaignRef\b/.test(s) ? [...s.matchAll(/(?<!function )\bgetActiveInstance\(\)/g)].length : 0)
const files = walk(join(process.cwd(), 'src')).map((f) => ({ name: relative(process.cwd(), f).split('\\').join('/'), text: readFileSync(f, 'utf8') }))
const over = (count: (s: string) => number, known: Record<string, number>) =>
  files.filter((f) => count(f.text) > (known[f.name] ?? 0)).map((f) => `${f.name}: ${count(f.text)}, was ${known[f.name] ?? 0}`)

describe('campaign lookups go through the resolver', () => {
  it('catches both patterns', () => {
    expect(byRef('db.instance.findFirst({ where: { OR: [{ campaignRef }, { slug: campaignRef }] } })')).toBe(1)
    expect(active('const x = campaignRef; await getActiveInstance()')).toBe(1)
  })
  it('no new lookup of a campaign ref on instances alone', () => { expect(over(byRef, BY_REF_ON_INSTANCE)).toEqual([]) })
  it('no new use of the active instance beside a campaign ref', () => { expect(over(active, ACTIVE_INSTANCE_NEAR_A_REF)).toEqual([]) })
})
