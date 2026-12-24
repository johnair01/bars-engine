// @ts-nocheck -- tests a plain JS module (hearth.js) whose results are unions; tsc cannot narrow them
import { describe, expect, it } from 'vitest'
// The First Hearth (public/foundry/first-hearth/hearth.js): Assembly, Manifestation, Inscription, Inheritance as rules.
// Pass first-hearth-build-1_2026-12-01 (six-faces-council) set these falsifiers; each test names the face that asked.
import {
  CONSTRUCTOR, DOORS, HALL_RECIPE, SIZE_ORDER, canon, coinEvents, compose, emptyStore, fitsPlot, fixtureEarned, fixtureHand,
  furnish, hash, inscribe, layout, load, markEntered, placed, questFromRecipe, raise, save, view,
  CANONICAL, ELEMENTS, ELEMENT_ORDER, HALL_RECIPE_2, MOVES, OPENING_ORDER, SCALE, cleanOptions, kindOf, rest, walkMoves,
} from '../../../../public/foundry/first-hearth/hearth.js'
import { ALL_CANONICAL_MOVES } from '../../quest-grammar/move-engine'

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

// ---- hall@2: the five Basic Moves (pass first-hearth-moves-1_2026-12-01, six-faces-council) ---------------------------------
const CHANNEL_WORDS = ['Fear', 'Sadness', 'Joy', 'Anger', 'Neutrality']
const ANSWERS = { wakeUp: 'water', openUp: 'through', cleanUp: 'water_transcend', growUp: 'two', showUp: 'e' }

/** Compose the read-and-reflect wish on hall@2, walk the five moves, raise on plot A. */
function fiveMoveHall(answers = ANSWERS, store = emptyStore(ME), plot = PLOT_A) {
  const [wish] = fixtureHand(ME)
  const c = compose(wish, HALL_RECIPE_2, ME); if (!c.ok) throw new Error(c.why)
  const w = walkMoves({ owner: ME, quest: c.quest, answers, at: 1 }); if (!w.ok) throw new Error(w.why)
  const r = raise(store, { owner: ME, plot, quest: c.quest, recipe: HALL_RECIPE_2, params: w.params, moves: w.bars, at: 2 })
  return { store, quest: c.quest, walk: w, r }
}

/** Every bounded hall@2 value set (door s only; the door turns the same layout, tested by fitsPlot below). */
function everyHall() {
  const out = []
  for (const element of [...ELEMENT_ORDER, 'bare']) for (const h of cleanOptions(element)) for (const opening of OPENING_ORDER) for (const size of SIZE_ORDER)
    out.push({ element, opening, heart: h.id, size, door: 's' })
  return out
}

/** Walkable-cell search with the page's own step rule: not solid at the walker's height, and no step up over 0.3 m. */
function reachable(P, from, step = 0.15, span = 9) {
  const key = (i, j) => i + ',' + j, toXZ = (i, j) => [i * step, j * step], seen = new Set(), q = []
  const i0 = Math.round(from[0] / step), j0 = Math.round(from[1] / step); seen.add(key(i0, j0)); q.push([i0, j0])
  const yAt = (x, z) => P.groundAt(x, z) ?? 0, lim = Math.round(span / step)
  while (q.length) {
    const [i, j] = q.pop(), [x, z] = toXZ(i, j), y = yAt(x, z)
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj; if (Math.abs(ni) > lim || Math.abs(nj) > lim || seen.has(key(ni, nj))) continue
      const [nx, nz] = toXZ(ni, nj)
      if (P.solid(nx, nz, y, 0.28) || yAt(nx, nz) - y > 0.3) continue
      seen.add(key(ni, nj)); q.push([ni, nj])
    }
  }
  return (x, z) => seen.has(key(Math.round(x / step), Math.round(z / step)))
}

describe('hall@2: the record it copies', () => {
  it('copies the fifteen canonical moves by id, name and element from move-engine.ts (Regent)', () => {
    expect(CANONICAL.map(m => m.id).sort()).toEqual(ALL_CANONICAL_MOVES.map(m => m.id).sort())
    for (const m of ALL_CANONICAL_MOVES) {
      const c = CANONICAL.find(x => x.id === m.id)!
      expect(c.name).toBe(m.name)
      expect(c.from).toBe(m.element ?? m.fromElement)
      expect(c.to).toBe(m.element ?? m.toElement)
    }
  })
  it('offers exactly three Clean Up answers per stone, Transcend first, and one for an unnamed stone (Sage (a), (b))', () => {
    for (const el of ELEMENT_ORDER) {
      const o = cleanOptions(el)
      expect(o.length).toBe(3)
      expect(o[0].id).toBe(el + '_transcend')
      expect(o.every(m => m.from === el)).toBe(true)
    }
    expect(cleanOptions('bare').map(m => m.id)).toEqual(['open-heart'])
  })
  it('names the five moves in order, each setting one value (Architect)', () => {
    expect(MOVES.map(m => m.name)).toEqual(['Wake Up', 'Open Up', 'Clean Up', 'Grow Up', 'Show Up'])
    expect(MOVES.map(m => m.sets)).toEqual(['element', 'opening', 'heart', 'size', 'door'])
  })
  it('lights nothing on Wake Up: hall@2 has no default stone or heart (Sage (b))', () => {
    expect(HALL_RECIPE_2.defaults).not.toHaveProperty('element')
    expect(HALL_RECIPE_2.defaults).not.toHaveProperty('heart')
    expect(HALL_RECIPE_2.parentRecipeId).toBe(HALL_RECIPE.id)
  })
})

describe('hall@2: every kind can be walked into (Architect contract)', () => {
  const halls = everyHall()
  it('covers sixteen stone-and-heart pairs in three openings and three sizes', () => {
    expect(halls.length).toBe(16 * 3 * 3)
  })
  it('keeps the plinth and every stair inside reach, with one stair per opening side', () => {
    for (const p of halls) {
      const L = layout(p), r = L.reach
      expect(L.stairs.length).toBe(3 * L.sides.length)
      expect(L.sides.length).toBe(p.opening === 'open' ? 4 : p.opening === 'through' ? 2 : 1)
      for (const b of [L.plinth, ...L.stairs]) expect(b.x0 >= r.x0 && b.x1 <= r.x1 && b.z0 >= r.z0 && b.z1 <= r.z1).toBe(true)
    }
  })
  it('lets a walker climb every stair onto the floor, with no wall across an opening', () => {
    for (const p of halls) {
      const L = layout(p), P = placed({ id: 't', x: 0, z: 0, half: 9 }, L), far = 0.5
      for (const side of L.sides) {
        const t = L.stairs.find(s => s.side === side && s.k === 2)!
        const from = side === 's' ? [(t.x0 + t.x1) / 2, t.z1 + far] : side === 'n' ? [(t.x0 + t.x1) / 2, t.z0 - far] : side === 'e' ? [t.x1 + far, (t.z0 + t.z1) / 2] : [t.x0 - far, (t.z0 + t.z1) / 2]
        const can = reachable(P, from)
        const into = side === 's' ? [0, L.inside.z1 - 0.3] : side === 'n' ? [0, L.inside.z0 + 0.3] : side === 'e' ? [L.inside.x1 - 0.3, 0] : [L.inside.x0 + 0.3, 0]
        expect(can(into[0], into[1]), `${kindOf(p)}: in from the ${side} stair`).toBe(true)
      }
    }
  }, 30000)
  it('lets a walker go right through a gate hall, front stair to back stair, round the heart', () => {
    for (const p of halls.filter(h => h.opening === 'through')) {
      const L = layout(p), P = placed({ id: 't', x: 0, z: 0, half: 9 }, L)
      const can = reachable(P, [0, L.reach.z1 + 0.5])
      expect(can(0, L.reach.z0 - 0.5), kindOf(p)).toBe(true)
    }
  })
  it('keeps every spot inside the hall and clear of anything solid, the heart included', () => {
    for (const p of halls) {
      const L = layout(p)
      for (const sp of L.spots) {
        const [x, y, z] = sp.at
        expect(x > L.inside.x0 && x < L.inside.x1 && z > L.inside.z0 && z < L.inside.z1, sp.id).toBe(true)
        const hit = L.walls.some(b => y >= b.y0 && y <= b.y1 && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1)
        expect(hit, `${kindOf(p)}: ${sp.id}`).toBe(false)
      }
    }
  })
  it('fits every hall that fits plot A at any door turn, and the door only turns it', () => {
    for (const p of halls) for (const door of DOORS) {
      const q = { ...p, door }
      expect(canon(layout(q).walls)).toBe(canon(layout(p).walls))
      if (p.size !== 'large' || p.opening === 'door') expect(fitsPlot(PLOT_A, q), `${kindOf(q)} ${door}`).toBe(true)
    }
  })
})

describe('hall@2: the five moves raise one hall and write five BARs', () => {
  it('writes five private move BARs chained by parentIds; only Wake Up holds the channel word (Architect, Sage (e))', () => {
    const { store, quest, walk, r } = fiveMoveHall()
    expect(r.ok && r.fresh).toBe(true)
    expect(walk.bars.length).toBe(5)
    walk.bars.forEach((b, i) => {
      expect(b.kind).toBe('move'); expect(b.scope).toBe('private'); expect(b.questId).toBe(quest.id)
      expect(b.parentIds[0]).toBe(quest.id)
      if (i) expect(b.parentIds[1]).toBe(walk.bars[i - 1].id)
      const words = CHANNEL_WORDS.filter(w => canon(b).includes(w))
      expect(words, b.move).toEqual(i === 0 ? ['Sadness'] : [])
    })
    expect(walk.bars[2].canonicalMoveId).toBe('water_transcend')
    const c = r.creation!
    expect(c.sources.moveIds).toEqual(walk.bars.map(b => b.id))
    expect(store.bars[walk.bars[4].id].creationId).toBe(c.id)
    expect(store.bars[quest.id].completedAt).toBe(2)
    expect(c.params).toEqual({ element: 'water', opening: 'through', heart: 'water_transcend', size: 'middle', door: 'e' })
  })
  it('gives a different kind and creation for one answer changed at each of the first four moves (falsifier, Sage (f))', () => {
    const base = fiveMoveHall()
    const swaps = { wakeUp: { wakeUp: 'metal', cleanUp: 'metal_transcend' }, openUp: { openUp: 'open' }, cleanUp: { cleanUp: 'water_fire' }, growUp: { growUp: 'me' } }
    const kinds = new Set([kindOf(base.r.creation!.params)]), ids = new Set([base.r.creation!.id])
    for (const [k, swap] of Object.entries(swaps)) {
      const o = fiveMoveHall({ ...ANSWERS, ...swap })
      expect(o.r.ok, k).toBe(true)
      kinds.add(kindOf(o.r.creation!.params)); ids.add(o.r.creation!.id)
    }
    expect(kinds.size).toBe(5); expect(ids.size).toBe(5)
    const turned = fiveMoveHall({ ...ANSWERS, showUp: 'w' })
    expect(turned.r.creation!.id).not.toBe(base.r.creation!.id)
  })
  it('names the kind from form and material, never from the feeling (Shaman)', () => {
    for (const p of everyHall()) expect(CHANNEL_WORDS.some(w => kindOf(p).includes(w))).toBe(false)
  })
  it('orphans, never rewrites: changing Wake Up changes every later move BAR id', () => {
    const a = fiveMoveHall().walk.bars, b = fiveMoveHall({ ...ANSWERS, wakeUp: 'metal', cleanUp: 'metal_transcend' }).walk.bars
    a.forEach((x, i) => expect(x.id).not.toBe(b[i].id))
  })
  it('records a ghosted answer as suggested, still answered by a tap (Sage (b))', () => {
    const [wish] = fixtureHand(ME), q = compose(wish, HALL_RECIPE_2, ME).quest!
    const w = walkMoves({ owner: ME, quest: q, answers: ANSWERS, suggested: { openUp: true, growUp: true } })
    expect(w.bars.map(b => b.suggested)).toEqual([false, true, false, true, false])
  })
  it('refuses a raise without its five moves, or with moves that disagree with the values (Regent)', () => {
    const { quest, walk } = fiveMoveHall()
    const store = emptyStore(ME)
    expect(raise(store, { owner: ME, plot: PLOT_A, quest, recipe: HALL_RECIPE_2, params: walk.params }).why).toBe('moves-missing')
    expect(raise(store, { owner: ME, plot: PLOT_A, quest, recipe: HALL_RECIPE_2, params: { ...walk.params, size: 'large' }, moves: walk.bars }).why).toBe('moves-disagree')
    expect(raise(store, { owner: ME, plot: PLOT_A, quest, recipe: HALL_RECIPE_2, params: walk.params, moves: walk.bars.slice(0, 4) }).why).toBe('moves-missing')
  })
  it('refuses a heart that is not one of the stone’s three, and an answer the plan does not hold', () => {
    const [wish] = fixtureHand(ME), q = compose(wish, HALL_RECIPE_2, ME).quest!
    expect(walkMoves({ owner: ME, quest: q, answers: { ...ANSWERS, cleanUp: 'fire_transcend' } }).why).toBe('heart-out-of-bounds')
    expect(walkMoves({ owner: ME, quest: q, answers: { wakeUp: 'gold' } }).why).toBe('element-out-of-bounds')
    expect(walkMoves({ owner: ME, quest: q, answers: { ...ANSWERS, wakeUp: 'bare', cleanUp: 'open-heart' } }).ok).toBe(true)
  })
  it('is idempotent: a second press with the same moves returns the same hall', () => {
    const { store, quest, walk, r } = fiveMoveHall()
    const again = raise(store, { owner: ME, plot: PLOT_A, quest, recipe: HALL_RECIPE_2, params: walk.params, moves: walk.bars })
    expect(again.ok && !again.fresh && again.creation.id === r.creation!.id).toBe(true)
  })
  it('still refuses hall@1 values on a hall@2 plan (bound keys must match the version)', () => {
    const store = emptyStore(ME), bad = { ...HALL_RECIPE_2, id: 'bar:recipe:y', bounds: HALL_RECIPE.bounds }
    expect(raise(store, { owner: ME, plot: PLOT_A, quest: questFromRecipe(bad, ME).quest!, recipe: bad, params: { size: 'small', door: 's' } }).why).toBe('constructor-version')
  })
})

describe('hall@2: Rest here, the plan, the second plot', () => {
  it('keeps the stage reached and writes no hall; raising later on the plot clears the rest (Shaman)', () => {
    const [wish] = fixtureHand(ME), q = compose(wish, HALL_RECIPE_2, ME).quest!, store = emptyStore(ME)
    const w = walkMoves({ owner: ME, quest: q, answers: { wakeUp: 'wood', openUp: 'open', cleanUp: 'wood_fire' } })
    const r = rest(store, { owner: ME, plot: PLOT_A, quest: q, moves: w.bars, at: 3 })
    expect(r.ok).toBe(true)
    expect(r.rest.stage).toBe('frame')
    expect(Object.keys(store.creations)).toEqual([])
    expect(canon(r.rest)).not.toMatch(/unfinished/i)
    const all = walkMoves({ owner: ME, quest: q, answers: { wakeUp: 'wood', openUp: 'open', cleanUp: 'wood_fire', growUp: 'many', showUp: 's' } })
    expect(all.bars.slice(0, 3).map(b => b.id)).toEqual(w.bars.map(b => b.id))
    const up = raise(store, { owner: ME, plot: PLOT_A, quest: q, recipe: HALL_RECIPE_2, params: all.params, moves: all.bars, at: 4 })
    expect(up.ok).toBe(true)
    expect(store.rests[PLOT_A.id]).toBeUndefined()
  })
  it('writes a plan with construction values only: no channel word, no wish words, no stone carried forward (Challenger)', () => {
    const { store, r } = fiveMoveHall()
    const id = r.creation!.id
    markEntered(store, id, ME, 3)
    const plan = inscribe(store, id, ME, 4).recipe!
    const text = canon(plan)
    for (const w of CHANNEL_WORDS) expect(text).not.toContain(w)
    expect(text).not.toContain('read and reflect')
    expect(plan.defaults).not.toHaveProperty('element'); expect(plan.defaults).not.toHaveProperty('heart')
    expect(plan.parentRecipeId).toBe(HALL_RECIPE_2.id)
    expect(plan.constructor.version).toBe(2)
    expect(canon(store.creations[id])).not.toMatch(/Fear|Sadness|Joy|Anger|Neutrality/)
  })
  it('asks Wake Up again on the second plot and refuses a copy of the first hall', () => {
    const { store, r } = fiveMoveHall()
    markEntered(store, r.creation!.id, ME, 3)
    const plan = inscribe(store, r.creation!.id, ME, 4).recipe!
    const q = questFromRecipe(plan, ME).quest!
    expect(q.starts).not.toHaveProperty('element')
    const same = walkMoves({ owner: ME, quest: q, answers: ANSWERS })
    expect(raise(store, { owner: ME, plot: PLOT_B, quest: q, recipe: plan, params: same.params, moves: same.bars }).why).toBe('same-as-source')
    const other = walkMoves({ owner: ME, quest: q, answers: { ...ANSWERS, wakeUp: 'earth', cleanUp: 'earth_metal', growUp: 'me' } })
    const r2 = raise(store, { owner: ME, plot: PLOT_B, quest: q, recipe: plan, params: other.params, moves: other.bars, at: 5 })
    expect(r2.ok && r2.fresh).toBe(true)
    expect(r2.creation.sources.parentRecipeId).toBe(HALL_RECIPE_2.id)
    expect(coinEvents(store)).toEqual([])
  })
  it('lays hall@1 exactly as before (hall@1 records stay readable)', () => {
    const L = layout({ size: 'middle', door: 's' })
    expect(L.element).toBe('fire'); expect(L.opening).toBe('door'); expect(L.heart).toBeNull()
    expect(L.stairs.length).toBe(3)
  })
})
