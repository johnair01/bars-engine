/**
 * Regression tests for the core loop's numbers. Run: npx tsx src/lib/economy/core-loop/__tests__/core-loop.test.ts
 * Rerun whenever a weapon, a move, a monster or a parameter changes. A failing line names the finding that came back.
 */
import assert from 'node:assert/strict'
import { BASE, buildConfig, configTable } from '../config'
import { CHANNELS, controllerOf, dial, fight, harvest, newLoop, plant, sellAll, takeSeed, tend } from '../rules'
import { detect, monteCarlo, runCharacter, search } from '../sim'
import { newState, yieldCoins } from '../../transduction'

let passed = 0
const test = (name: string, fn: () => void) => { fn(); passed++; console.log('ok  ' + name) }
const flags = (cfg: ReturnType<typeof buildConfig>) => detect(cfg, { n: 60, days: 30 }).filter((f) => f.flagged).map((f) => f.id).sort()

test('every number says whose it is and where it came from', () => {
  for (const p of configTable(buildConfig('ruled'))) {
    assert.ok(['wendell', 'contract', 'council-proposal', 'demo-value'].includes(p.whose), p.key)
    assert.ok(p.source.length > 10, p.key)
  }
})

test('an override names a known parameter with the right kind of value', () => {
  assert.throws(() => buildConfig('ruled', { 'weapon.acessPrice': 4 }))
  assert.throws(() => buildConfig('ruled', { 'weapon.accessPrice': true }))
  assert.throws(() => buildConfig('ruled', { 'weapon.accessPrice': NaN }))
  assert.throws(() => buildConfig('nope'))
  assert.equal(buildConfig('ruled', { 'weapon.accessPrice': 4 }).n('weapon.accessPrice'), 4)
  assert.equal(BASE['weapon.accessPrice'].value, 3)
})

test('the same seed plays the same game', () => {
  const cfg = buildConfig('ruled'), c = { seed: 7, capacity: 2, tend: 'honest@1' as const, forest: 'controller@1' as const, shiftRate: 0.6 }
  assert.deepEqual(runCharacter(cfg, c, 30), runCharacter(cfg, c, 30))
  assert.notDeepEqual(runCharacter(cfg, c, 30), runCharacter(cfg, { ...c, seed: 8 }, 30))
})

test('Challenger test 1: a character who plays no move ends with no vibeulon (ruled profile)', () => {
  const runs = monteCarlo(buildConfig('ruled'), { capacity: 4, tend: 'no-move@1', forest: 'stay-home@1', shiftRate: 1 }, 100, 30)
  assert.equal(runs.reduce((a, r) => a + r.minted + r.vestedEnd + r.unvestedEnd, 0), 0)
})

test('the demo page fails that test: no move played, vibeulons minted', () => {
  const runs = monteCarlo(buildConfig('demo'), { capacity: 4, tend: 'no-move@1', forest: 'stay-home@1', shiftRate: 1 }, 20, 1)
  assert.equal(runs[0].minted, 18) // six plots, 3 each: the Wake Up's finding 2
})

test('Challenger test 2: the controlling weapon calms the forest sooner than bare hands (paired seeds)', () => {
  for (const profile of ['demo', 'ruled']) {
    const f = detect(buildConfig(profile), { n: 60, days: 30 }).find((x) => x.id === 'weapon-does-not-help')!
    assert.equal(f.flagged, false, profile + ': ' + f.says)
  }
})

test('one fight follows from what the player brought: 10, 5 and 2 strikes; 3, 2 and 1 bites', () => {
  const cfg = buildConfig('demo')
  const meet = (weapon: 'none' | 'plain' | 'controlling') => {
    const s = newLoop(cfg, 1); const m = 'anger' as const
    const w = weapon === 'none' ? null : weapon === 'controlling' ? controllerOf(m) : m
    if (w) s.weapons.push(w)
    return fight(cfg, s, m, w)
  }
  assert.deepEqual([meet('none').bites, meet('plain').bites, meet('controlling').bites], [3, 2, 1])
  assert.equal(meet('none').seconds.toFixed(2), '4.05')
})

test('a shift mints through transduction.ts and the sale vests it', () => {
  const cfg = buildConfig('ruled'), s = newLoop(cfg, 3)
  takeSeed(cfg, s, 'sadness', 0, 'story'); plant(s, 1)
  assert.equal(tend(cfg, s, 0, 'transcend', { feltShift: false, initialCharge: 5, satisfiedIntensity: 5 }).coins, 0)
  assert.equal(tend(cfg, s, 0, 'transcend', { feltShift: true, initialCharge: 4, satisfiedIntensity: 2 }).coins, 2)
  assert.equal(tend(cfg, s, 0, 'transcend', { feltShift: true, initialCharge: null, satisfiedIntensity: null }).coins, 1)
  assert.deepEqual([s.vested, s.unvested], [0, 3])
  assert.equal(tend(cfg, s, 0, 'transcend', { feltShift: true, initialCharge: 5, satisfiedIntensity: 5 }).ok, false) // satisfied: transcend not offered
  harvest(s, 0); sellAll(cfg, s)
  assert.deepEqual([s.vested, s.unvested], [3, 0])
})

test('the day never pays more than three events, each capped by capacity', () => {
  for (const capacity of [1, 2, 3, 4]) {
    const cap = [0, 1, 2, 3, 3][capacity]
    for (const r of monteCarlo(buildConfig('ruled'), { capacity, tend: 'inflator@1', forest: 'stay-home@1', shiftRate: 1 }, 20, 10))
      assert.ok(r.minted <= 10 * 3 * cap, `capacity ${capacity} minted ${r.minted}`)
  }
})

test('boundaries: odd dials and odd capacities never mint a broken number', () => {
  assert.deepEqual([dial(2.5), dial(-3), dial(99), dial(NaN), dial(null)], [3, 0, 5, null, null])
  const cfg = buildConfig('ruled')
  for (const capacity of [0, 5, -1, 2.5, NaN]) {
    const s = newLoop(cfg, capacity)
    takeSeed(cfg, s, 'joy', 0, 'self'); plant(s, 1)
    const coins = tend(cfg, s, 0, 'transcend', { feltShift: true, initialCharge: 2.5, satisfiedIntensity: 7 }).coins!
    assert.ok(Number.isInteger(coins) && coins >= 0 && coins <= 3, `capacity ${capacity} paid ${coins}`)
  }
})

test('known gap in transduction.ts, kept visible: a fractional dial sent straight to yieldCoins pays NaN', () => {
  const r = yieldCoins({ key: 'k', day: 'd', initialCharge: 2.5, satisfiedIntensity: 2.5, feltShift: true, capacity: 3 }, newState())
  assert.ok(Number.isNaN(r.coins), 'if this now passes a number, delete this test: the gap is closed')
})

test('the demo page raises five flags', () => {
  assert.deepEqual(flags(buildConfig('demo')), ['control-move-never-worth-it', 'income-without-a-move', 'losing-costs-nothing', 'nothing-left-to-buy', 'weapon-not-needed'])
})

test('the ruled profile clears the first flag; the other four are open and named', () => {
  assert.deepEqual(flags(buildConfig('ruled')), ['control-move-never-worth-it', 'losing-costs-nothing', 'nothing-left-to-buy', 'weapon-not-needed'])
})

test('search: the monster health at which bare hands stop being enough', () => {
  const rows = search('ruled', 'forest.monsterHealth', [10, 16, 22, 23, 24], { n: 20, days: 30 })
  const first = rows.find((r) => !r.findings.find((f) => f.id === 'weapon-not-needed')!.flagged)
  assert.equal(first?.value, 23)
  assert.equal(first!.findings.find((f) => f.id === 'weapon-does-not-help')!.flagged, false)
})

test('all five channels have exactly one controlling weapon', () => {
  assert.equal(new Set(CHANNELS.map(controllerOf)).size, 5)
})

console.log(`\n${passed} tests passed`)
