import { createHash } from 'node:crypto'

const QUEST = 'commons-first-forging'
const SCHEMA = 'commons-first-adventure-seed-1'

type SeedRow = {
  id: string
  creatorId: string
  title: string
  description: string
  questSource: string | null
  agentMetadata: string | null
}

export type CommonsSeedStore = {
  customBar: {
    findUnique(args: { where: { id: string } }): Promise<SeedRow | null>
    create(args: { data: {
      id: string; creatorId: string; title: string; description: string; type: string
      status: string; visibility: string; reward: number; inputs: string; rootId: string
      questSource: string; agentMetadata: string
    } }): Promise<SeedRow>
  }
}

const fail = (status: number, error: string) => ({ ok: false as const, status, error })
const seedId = (actor: string) => `commons-seed-${createHash('sha256').update(`${actor}:${QUEST}`).digest('hex').slice(0, 32)}`

function project(row: SeedRow) {
  return { id: row.id, title: row.title, description: row.description, quest: QUEST, source: 'Seed Keeper', status: 'seed' as const }
}

export async function readCommonsSeed(store: CommonsSeedStore, actor: string) {
  const row = await store.customBar.findUnique({ where: { id: seedId(actor) } })
  if (!row || row.creatorId !== actor || row.questSource !== QUEST) return fail(404, 'Quest seed not found')
  return { ok: true as const, seed: project(row) }
}

/** The NPC awards one private BAR seed after the player's first quest response. */
export async function awardCommonsSeed(store: CommonsSeedStore, actor: string, intention: string) {
  const answer = intention.trim()
  if (answer.length < 3 || answer.length > 140) return fail(422, 'Name what you want to cultivate')
  const id = seedId(actor)
  let row = await store.customBar.findUnique({ where: { id } })
  if (!row) {
    try {
      row = await store.customBar.create({ data: {
        id, creatorId: actor, title: `Seed Keeper: ${answer}`.slice(0, 80), description: answer,
        type: 'bar_seed', status: 'active', visibility: 'private', reward: 0,
        inputs: '[]', rootId: id, questSource: QUEST,
        agentMetadata: JSON.stringify({ schema: SCHEMA, npc: 'Seed Keeper', answer, quest: QUEST }),
      } })
    } catch (error) {
      row = await store.customBar.findUnique({ where: { id } })
      if (!row) throw error
    }
  }
  if (row.creatorId !== actor || row.questSource !== QUEST) return fail(409, 'Quest seed identity conflict')
  return { ok: true as const, seed: project(row) }
}
