/**
 * One test replays the Workshop fixture through the Garden and Lantern adapters and asserts both surfaces see the same
 * applicable moves and the same outcome (shared-bar-cultivation T008).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

// A stand-in database: it answers the quests below and keeps every write, so a test can see what was spent.
const store = vi.hoisted(() => ({ quests: {} as Record<string, Record<string, unknown>>, writes: [] as { on: string; data: Record<string, unknown> }[] }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => ({ id: 'p1', vibulons: [] }) }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/db', () => {
  const table = (on: string) => new Proxy({}, {
    get: (_t, op: string) => async (a: { where?: { id?: string }; data?: Record<string, unknown> }) => {
      if (op.startsWith('find')) return op === 'findMany' ? [] : store.quests[a.where?.id ?? ''] ?? null
      store.writes.push({ on: `${on}.${op}`, data: a.data ?? {} })
      return { id: 'new', ...a.data }
    },
  })
  const db: Record<string, unknown> = new Proxy({}, {
    get: (_t, k: string) => (k === '$transaction' ? (f: (tx: unknown) => unknown) => f(db) : table(k)),
  })
  return { db }
})
import { replay, applicableMoves, publicView, elementOfFeeling } from '../index'
import { WORKSHOP_BAR_ID, WORKSHOP_TENDING, workshopRefinement } from '../fixtures'
import { plantTriadFromSession, elementsFromStored } from '../../../garden/cultivation-adapter'
import { elementsFromRead, lanternSentence } from '../../../lantern/cultivation-adapter'
import { unpackRead, FEEL_NOW, FEEL_WANT } from '../../../lantern/unpack-read'
import { EA_SEP } from '../../../garden/plant'
import { createSubQuest, appendExistingQuest } from '@/actions/quest-nesting'
import { BASIC_MOVE_CHOICES, FREE_NESTED_EFFECTS, baseReward, quoteNesting } from '../../../quest-grammar/nesting-quote'

const run = (outcome: 'shift_confirmed' | 'no_shift') => {
  const step = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, ...workshopRefinement(outcome)])
  if (!step.ok) throw new Error(step.refusal)
  return step.session
}
const ids = (ms: { id: string }[]) => ms.map((m) => m.id).sort()

describe('Garden adapter', () => {
  it('turns the Workshop session into planting input with the contract\'s element names', () => {
    const t = plantTriadFromSession(run('shift_confirmed'))
    expect(t).toEqual({
      experienceIntent: 'A workshop where people make something they are proud of.',
      dissatisfaction: ['Anxiety', 'Despair', 'Frustration'],
      satisfaction: ['Triumph', 'Bliss'],
    })
  })
  it('gives nothing before there is an intent and both feeling picks', () => {
    const s = replay(WORKSHOP_BAR_ID, WORKSHOP_TENDING.slice(0, 3))
    expect(s.ok && plantTriadFromSession(s.session)).toBeNull()
  })
})

describe('Lantern hands read from the contract', () => {
  it('puts "blissful" under Wood with Bliss, not Water (audit drift 1)', () => {
    expect(FEEL_WANT.wood).toContain('blissful')
    expect(FEEL_WANT.water).toEqual(['poignant'])
    expect(elementOfFeeling('blissful', 'satisfied')).toBe('wood')
    expect(unpackRead('I want to feel blissful').feel_want).toEqual(['blissful'])
  })
  it('keeps every feeling word on the element the contract names', () => {
    for (const [c, ws] of Object.entries(FEEL_NOW)) for (const w of ws) expect(elementOfFeeling(w, 'dissatisfied')).toBe(c)
    for (const [c, ws] of Object.entries(FEEL_WANT)) for (const w of ws) expect(elementOfFeeling(w, 'satisfied')).toBe(c)
  })
})

describe('the same cultivation on both surfaces', () => {
  const session = run('shift_confirmed')

  it('Garden and Lantern each find the moves the contract found, and the session\'s outcome stands', () => {
    // Garden: write the triad as a planted BAR stores it, read it back as elements.
    const triad = plantTriadFromSession(session)!
    const stored = {
      dissatisfaction: triad.dissatisfaction.join(EA_SEP),
      satisfaction: triad.satisfaction.join(EA_SEP),
    }
    const garden = {
      current: elementsFromStored(stored.dissatisfaction, 'dissatisfied'),
      desired: elementsFromStored(stored.satisfaction, 'satisfied'),
    }
    // Lantern: say the feelings in its words, let the table hear them.
    const lantern = elementsFromRead(unpackRead(lanternSentence(session)))

    const contract = session.derived.applicable
    expect(contract.length).toBeGreaterThan(0)
    expect(ids(applicableMoves(garden))).toEqual([...contract].sort())
    expect(ids(applicableMoves(lantern))).toEqual([...contract].sort())

    // The outcome is the player's own answer, the same wherever it is read.
    const view = publicView(session)
    expect(view.outcome).toBe('shift_confirmed')
    expect(view.chosenMove).toBe('water_wood')
    expect(view.measuredChange).toBeNull()
  })

  it('no-shift is still a finished cultivation', () => {
    const v = publicView(run('no_shift'))
    expect(v.outcome).toBe('no_shift')
    expect(v.measuredChange).toBeNull()
    expect(v.phase).toBe('refined')
  })
})

describe('putting a quest under another', () => {
  beforeEach(() => {
    store.writes = []
    store.quests = {
      parent: { id: 'parent', rootId: null, title: 'Parent' },
      aligned: { id: 'aligned', parentId: null, claimedById: 'p1', moveType: 'cleanUp', reward: 4 },
      other: { id: 'other', parentId: null, claimedById: 'p1', moveType: null, reward: 4 },
    }
  })
  const quest = { title: 'Call the venue', description: 'Ask about the date.' }

  it.each(BASIC_MOVE_CHOICES.map((m) => m.id))('makes a %s sub-quest free for a player with no vibeulons', async (moveType) => {
    expect(await createSubQuest('parent', { ...quest, moveType })).toMatchObject({ success: true })
    expect(store.writes.map((w) => w.on)).toEqual(['customBar.create', 'playerQuest.create'])
    expect(store.writes[0].data).toMatchObject({ reward: 0, moveType, completionEffects: FREE_NESTED_EFFECTS })
    expect(baseReward(store.writes[0].data)).toBe(0)
  })
  it.each([undefined, '', 'tidyUp'])('refuses a sub-quest whose move is %s, with no price named and nothing written', async (moveType) => {
    expect(quoteNesting(moveType)).toMatchObject({ known: false, price: null })
    expect(await createSubQuest('parent', { ...quest, moveType })).toMatchObject({ error: expect.stringContaining('Nothing was spent') })
    expect(store.writes).toEqual([])
  })
  it('appends a quest with a basic move free and leaves its reward alone, and refuses one without', async () => {
    expect(await appendExistingQuest('parent', 'aligned')).toEqual({ success: true })
    expect(store.writes).toEqual([{ on: 'customBar.update', data: { parentId: 'parent', rootId: 'parent' } }])
    store.writes = []
    expect(await appendExistingQuest('parent', 'other')).toMatchObject({ error: expect.stringContaining('Nothing was spent') })
    expect(store.writes).toEqual([])
  })
  it('keeps the old reward reading for every quest made before', () => {
    expect(baseReward({ reward: 0, completionEffects: null })).toBe(1)
    expect(baseReward({ reward: 3, completionEffects: 'not json' })).toBe(3)
    expect(baseReward({ reward: 0, completionEffects: '{"questSource":"campaign"}' })).toBe(1)
  })
})
