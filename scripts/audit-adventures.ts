/**
 * Read-only audit of what the adventure type has to absorb (task T1, records/adventure-type-spec-001).
 * It counts adventures and quest threads, checks which campaignRef values resolve, and lists adventures whose quest
 * lists disagree. It writes nothing.
 *
 * Run: npx tsx scripts/with-env.ts "npx tsx scripts/audit-adventures.ts"
 */
import './require-db-env'
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const set = (ids: (string | null | undefined)[]) => new Set(ids.filter((x): x is string => !!x))
const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x))
const tally = (values: (string | null)[]) =>
  values.reduce<Record<string, number>>((out, v) => ({ ...out, [v ?? '(none)']: (out[v ?? '(none)'] ?? 0) + 1 }), {})

async function main() {
  const [adventures, threads, campaigns, instances] = await Promise.all([
    db.adventure.findMany({
      select: {
        id: true, slug: true, status: true, adventureType: true, campaignRef: true,
        passages: { select: { linkedQuestId: true } },
        questAdventureLinks: { select: { questId: true } },
        questThread: { select: { quests: { select: { questId: true } } } },
      },
    }),
    db.questThread.findMany({ select: { adventureId: true, threadType: true, _count: { select: { quests: true } } } }),
    db.campaign.findMany({ select: { id: true, slug: true } }),
    db.instance.findMany({ select: { campaignRef: true, slug: true } }),
  ])

  // A ref resolves to a Campaign (by slug or id) or, failing that, to an Instance that carries it.
  const campaignKeys = set(campaigns.flatMap((c) => [c.slug, c.id]))
  const instanceKeys = set(instances.flatMap((i) => [i.campaignRef, i.slug]))
  const refs = tally(adventures.map((a) => a.campaignRef))
  delete refs['(none)']

  const disagree = adventures.flatMap((a) => {
    const lists = Object.entries({
      thread: set(a.questThread?.quests.map((q) => q.questId) ?? []),
      links: set(a.questAdventureLinks.map((l) => l.questId)),
      passages: set(a.passages.map((p) => p.linkedQuestId)),
    }).filter(([, ids]) => ids.size > 0)
    const agree = lists.every(([, ids]) => same(ids, lists[0][1]))
    return agree ? [] : [{ slug: a.slug, ...Object.fromEntries(lists.map(([name, ids]) => [name, ids.size])) }]
  })

  console.log(JSON.stringify({
    adventures: {
      total: adventures.length,
      byStatus: tally(adventures.map((a) => a.status)),
      byType: tally(adventures.map((a) => a.adventureType)),
      withStory: adventures.filter((a) => a.passages.length > 0).length,
      withoutCampaignRef: adventures.filter((a) => !a.campaignRef).length,
      withThread: adventures.filter((a) => a.questThread).length,
      withNoQuests: adventures.filter((a) =>
        !a.questThread?.quests.length && !a.questAdventureLinks.length && !a.passages.some((p) => p.linkedQuestId)).length,
    },
    threads: {
      total: threads.length,
      withoutAdventure: threads.filter((t) => !t.adventureId).length,
      empty: threads.filter((t) => t._count.quests === 0).length,
      byType: tally(threads.map((t) => t.threadType)),
    },
    campaignRefs: Object.entries(refs).map(([ref, count]) => ({
      ref, adventures: count,
      resolves: campaignKeys.has(ref) ? 'campaign' : instanceKeys.has(ref) ? 'instance' : 'nothing',
    })),
    disagreeingQuestLists: disagree,
  }, null, 2))
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => db.$disconnect())
