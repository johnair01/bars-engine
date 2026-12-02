// @ts-nocheck -- tests a plain JS module (hearth.js) whose results are unions; tsc cannot narrow them
import { describe, expect, it } from 'vitest'
// The First Hearth (public/foundry/first-hearth/hearth.js): Assembly, Manifestation, Inscription, Inheritance as rules.
// Pass first-hearth-build-1_2026-12-01 (six-faces-council) set these falsifiers; each test names the face that asked.
import {
  CONSTRUCTOR, DOORS, HALL_RECIPE, SIZE_ORDER, canon, coinEvents, compose, emptyStore, fitsPlot, fixtureEarned, fixtureHand,
  furnish, hash, inscribe, layout, load, markEntered, placed, questFromRecipe, raise, save, view,
} from '../../../../public/foundry/first-hearth/hearth.js'

const ME = 'fixture-player', OTHER = 'someone-else'
const PLOT_A = { id: 'plot-a', x: 0, z: 0, half: 6 }
const PLOT_B = { id: 'plot-b', x: 16, z: -2, half: 5 }

/** Play the whole quest on a fresh store: compose, raise, enter, hang the lantern, write the plan down. */
function firstHearth(store = emptyStore(ME)) {
  const [wish] = fixtureHand(ME)
  const c = compose(wish, HALL_RECIPE, ME); if (!c.ok) throw new Error(c.why)
  const r = raise(store, { owner: ME, plot: PLOT_A, quest: c.quest, recipe: HALL_RECIPE, params: c.quest.starts, at: 1 })
  if (!r.ok) throw new Error(r.why)
  markEntered(store, r.creation.id, ME, 2)
  const f = furnish(store, r.creation.id, 'beam-hook', 'lantern', ME, fixtureEarned(), 3)
  const ins = inscribe(store, r.creation.id, ME, 4)
  return { store, wish, quest: c.quest, farmhouse: r.creation, furnished: f, plan: ins.ok ? ins.recipe : null }
}

describe('Assembly: a wish laid on a plan', () => {
  it('derives a quest that names both parents and is steered by the wish (Challenger: the gesture must change something)', () => {
    const [wish] = fixtureHand(ME), c = compose(wish, HALL_RECIPE, ME)
    expect(c.ok).toBe(true)
    expect(c.quest.parentIds).toEqual([wish.id, HALL_RECIPE.id])
    expect(c.quest.starts).not.toEqual(HALL_RECIPE.defaults) // "reflect" turns the door to the morning
    expect(c.quest.starts.door).toBe('e')
  })
  it('refuses a wish that asks for an act, not a place (Regent: the gesture needs a real refusal)', () => {
    const [, act] = fixtureHand(ME), c = compose(act, HALL_RECIPE, ME)
    expect(c.ok).toBe(false); expect(c.why).toBe('does-not-fit')
  })
  it('refuses someone else’s wish', () => {
    const [wish] = fixtureHand(OTHER)
    expect(compose(wish, HALL_RECIPE, ME).why).toBe('not-yours')
  })
  it('never copies the wish’s words into the quest (Diplomat, Shaman)', () => {
    const [wish] = fixtureHand(ME), c = compose(wish, HALL_RECIPE, ME)
    expect(JSON.stringify(c.quest)).not.toContain(wish.text)
  })
})

describe('Manifestation: the constructor and what it derives', () => {
  it('changes walls, stair and spots with every parameter set (Challenger, Architect: not a prefab)', () => {
    const seen = new Set<string>()
    for (const size of SIZE_ORDER) for (const door of DOORS) {
      const L = layout({ size, door })
      seen.add(hash({ walls: L.walls, stair: L.stair, spots: L.spots, hall: L.hall }) + door)
    }
    expect(seen.size).toBe(SIZE_ORDER.length * DOORS.length)
    const sizes = SIZE_ORDER.map(size => hash(layout({ size, door: 's' }).walls))
    expect(new Set(sizes).size).toBe(3)
  })
  it('passes every hall() argument explicitly, so kit.js defaults never build a silent house (Skeptic)', () => {
    const L = layout({ size: 'middle', door: 's' })
    expect(L.hall).toMatchObject({ w: 6, d: 5, ph: 3, stage: 'full', openFront: true })
  })
  it('refuses a missing or out-of-bounds value instead of falling back (Skeptic)', () => {
    const store = emptyStore(ME), q = questFromRecipe(HALL_RECIPE, ME).quest
    expect(raise(store, { owner: ME, plot: PLOT_A, quest: q, recipe: HALL_RECIPE, params: { size: 'middle' } as never }).why).toBe('door-out-of-bounds')
    expect(raise(store, { owner: ME, plot: PLOT_A, quest: q, recipe: HALL_RECIPE, params: { size: 'huge', door: 's' } }).why).toBe('size-out-of-bounds')
  })
  it('refuses a recipe pinned to another constructor version (Regent: hall@1 stays hall@1)', () => {
    const store = emptyStore(ME), r2 = { ...HALL_RECIPE, id: 'bar:recipe:x', constructor: { ...CONSTRUCTOR, version: 2 } }
    const q = questFromRecipe(r2, ME).quest
    expect(raise(store, { owner: ME, plot: PLOT_A, quest: q, recipe: r2, params: { size: 'small', door: 's' } }).why).toBe('constructor-version')
  })
  it('is idempotent: a second press returns the same creation and writes nothing (Architect)', () => {
    const { store, quest, farmhouse } = firstHearth()
    const before = save(store)
    const again = raise(store, { owner: ME, plot: PLOT_A, quest, recipe: HALL_RECIPE, params: quest.starts, at: 99 })
    expect(again.ok && !again.fresh && again.creation.id === farmhouse.id).toBe(true)
    expect(save(store)).toBe(before)
  })
  it('refuses an occupied plot and a footprint that leaves the plot', () => {
    const { store } = firstHearth(), q = questFromRecipe(HALL_RECIPE, ME).quest
    expect(raise(store, { owner: ME, plot: PLOT_A, quest: q, recipe: HALL_RECIPE, params: { size: 'small', door: 'n' } }).why).toBe('occupied')
    const tiny = { id: 'plot-tiny', x: 40, z: 0, half: 3 }
    expect(fitsPlot(tiny, { size: 'large', door: 's' })).toBe(false)
    expect(raise(store, { owner: ME, plot: tiny, quest: q, recipe: HALL_RECIPE, params: { size: 'large', door: 's' } }).why).toBe('invalid')
  })
  it('has a way in and solid walls on all four door sides (Architect)', () => {
    for (const door of DOORS) {
      const L = layout({ size: 'middle', door }), W = placed(PLOT_A, L)
      const [ex, ez] = W.entryWorld(), [cx, cz] = W.centreWorld()
      // walk from the entry to the centre in small steps: ground rises by treads no higher than 0.3 m and nothing is solid
      let y = 0, blocked = false
      for (let i = 0; i <= 60; i++) { const t = i / 60, x = ex + (cx - ex) * t, z = ez + (cz - ez) * t
        const g = W.groundAt(x, z) ?? 0; if (g - y > 0.3) blocked = true; if (W.solid(x, z, Math.max(y, g))) blocked = true; y = Math.max(y, g) }
      expect(blocked, 'door ' + door).toBe(false)
      expect(W.isInside(cx, cz)).toBe(true)
      // straight through the back wall from inside: solid
      const [bx, bz] = W.F.toWorld(0, -L.size.d / 2 + 0.2)
      expect(W.solid(bx, bz, L.floorY), 'back wall ' + door).toBe(true)
      // the plinth edge away from the stair is too high to step onto
      const [sx, sz] = W.F.toWorld(L.plinth.x1 + 0.1, 0)
      expect(W.solid(sx, sz, 0), 'plinth side ' + door).toBe(true)
    }
  })
})

describe('Furnishing: the Nook contract, unchanged', () => {
  it('hangs the earned lantern on the beam hook through room-kit placeOn', () => {
    const { store, farmhouse, furnished } = firstHearth()
    expect(furnished.ok).toBe(true)
    expect(store.creations[farmhouse.id].placed['beam-hook']).toMatchObject({ item: 'lantern', owner: ME })
  })
  it('refuses the unearned hope mirror and says what is missing', () => {
    const { store, farmhouse } = firstHearth()
    const r = furnish(store, farmhouse.id, 'floor', 'mirror', ME, fixtureEarned())
    expect(r.ok).toBe(false); expect(r.why).toBe('not-earned'); expect(r.line).toMatch(/first minute/)
  })
  it('refuses another person furnishing your hall', () => {
    const { store, farmhouse } = firstHearth()
    expect(furnish(store, farmhouse.id, 'floor', 'cushion', OTHER, ['cushion']).why).toBe('not-yours')
  })
})

describe('Inscription: writing down how you built it', () => {
  it('is refused before the player has stood inside', () => {
    const store = emptyStore(ME), [wish] = fixtureHand(ME), q = compose(wish, HALL_RECIPE, ME).quest!
    const r = raise(store, { owner: ME, plot: PLOT_A, quest: q, recipe: HALL_RECIPE, params: q.starts })
    expect(inscribe(store, r.creation!.id, ME).why).toBe('not-inside')
  })
  it('does not need the lantern (Shaman: rest and an empty hall are full end states)', () => {
    const store = emptyStore(ME), [wish] = fixtureHand(ME), q = compose(wish, HALL_RECIPE, ME).quest!
    const r = raise(store, { owner: ME, plot: PLOT_A, quest: q, recipe: HALL_RECIPE, params: q.starts })
    markEntered(store, r.creation!.id, ME)
    expect(inscribe(store, r.creation!.id, ME).ok).toBe(true)
  })
  it('carries constructor, version, bounds, values, parent and evidence, and none of the wish’s words (Regent, Diplomat)', () => {
    const { plan, farmhouse, wish } = firstHearth()
    expect(plan).toMatchObject({ kind: 'recipe', constructor: { id: 'hall', version: 1 }, parentRecipeId: HALL_RECIPE.id,
      used: farmhouse.params, evidence: { creationId: farmhouse.id, furnished: ['lantern'] } })
    expect(plan!.privateRefs).toContain(wish.id)
    expect(JSON.stringify(plan)).not.toContain(wish.text)
    expect(JSON.stringify(plan)).not.toMatch(/read and reflect/)
  })
  it('is idempotent', () => {
    const { store, farmhouse, plan } = firstHearth()
    const again = inscribe(store, farmhouse.id, ME)
    expect(again.ok && !again.fresh && again.recipe.id === plan!.id).toBe(true)
  })
})

describe('Inheritance: a second shelter from the written-down plan', () => {
  it('raises a distinct creation with changed values and leaves the farmhouse record as it was (Challenger, Skeptic)', () => {
    const { store, farmhouse, plan } = firstHearth()
    const before = canon(store.creations[farmhouse.id])
    const q = questFromRecipe(plan, ME).quest!
    const same = raise(store, { owner: ME, plot: PLOT_B, quest: q, recipe: plan!, params: plan!.used })
    expect(same.why).toBe('same-as-source') // the plan must be changed, or it is a copy
    const r = raise(store, { owner: ME, plot: PLOT_B, quest: q, recipe: plan!, params: { size: 'small', door: 'n' }, at: 5 })
    expect(r.ok && r.fresh).toBe(true)
    const second = r.creation!
    expect(second.id).not.toBe(farmhouse.id)
    expect(second.sources.recipeId).toBe(plan!.id)
    expect(second.sources.parentRecipeId).toBe(HALL_RECIPE.id)
    expect(second.constructor).toEqual(farmhouse.constructor)
    expect(hash(layout(second.params).walls)).not.toBe(hash(layout(farmhouse.params).walls))
    expect(canon(store.creations[farmhouse.id])).toBe(before)
  })
  it('replays: the plan alone rebuilds the farmhouse’s layout exactly (Skeptic)', () => {
    const { farmhouse, plan } = firstHearth()
    expect(canon(layout(plan!.used))).toBe(canon(layout(farmhouse.params)))
  })
})

describe('Persistence, privacy, economy', () => {
  it('reloads the same creations from what was saved, and ignores another player’s save', () => {
    const { store } = firstHearth()
    const raw = save(store)
    expect(canon(load(raw, ME))).toBe(canon(store))
    expect(load(raw, OTHER).creations).toEqual({})
    expect(load('{broken', ME).creations).toEqual({})
  })
  it('shows a creation to its owner only', () => {
    const { store, farmhouse } = firstHearth()
    expect(view(store, farmhouse.id, ME)).not.toBeNull()
    expect(view(store, farmhouse.id, OTHER)).toBeNull()
  })
  it('writes no coin event through the whole quest (every face: economy does nothing)', () => {
    const { store, plan } = firstHearth()
    raise(store, { owner: ME, plot: PLOT_B, quest: questFromRecipe(plan, ME).quest!, recipe: plan!, params: { size: 'small', door: 'n' } })
    expect(coinEvents(store)).toEqual([])
    expect(store.events.map(e => e.kind)).toEqual(['raised', 'entered', 'furnished', 'inscribed', 'raised'])
  })
})
