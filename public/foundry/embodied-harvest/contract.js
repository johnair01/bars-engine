// Embodied Harvest 001: the reusable action contract (store record embodied-harvest-proof-001).
// Pure, no THREE and no DOM, so a node test can drive it. It owns the order of a swing and the one thing a swing may do:
//   idle -> ready (in the stance zone, tool equipped) -> windup -> strike -> recover -> ready
// Contact is decided once, at the end of the strike, from a measured gap between the tool edge and the target surface.
// A cancel (the player moves) is honoured only during windup; from the strike on the swing is committed.
// Everything here is a PROOF contract: tolerances are measured from the rig and tool in measure.js, not self-scored.

export const TIMES = Object.freeze({ equip: 0.35, windup: 0.45, strike: 0.2, recover: 0.55, impact: 0.07, rebound: 0.2, follow: 0.4, miss: 0.22 }) // seconds; impact..miss are Embodied Harvest 002, tunable, not canon
export const TOLERANCE = Object.freeze({ gap: 0.04, heightMin: 0.5, heightMax: 1.6 })           // metres

/** A fresh action. `swingId` counts presses; `contactedSwing` is the swing that already struck, so one swing never harvests twice. */
export function createAction() {
  return { phase: 'idle', t: 0, swingId: 0, contactedSwing: 0, contacts: 0, misses: 0, cancels: 0, equipped: false, log: [] }
}

const note = (s, type, extra = {}) => { s.log.push({ type, swing: s.swingId, ...extra }); return { type, swing: s.swingId, ...extra } }

/** The player is (or is not) inside the stance zone. Entering equips; leaving between swings unequips. */
export function setStance(s, inZone) {
  const ev = []
  if (inZone && s.phase === 'idle') { s.phase = 'ready'; s.t = 0; s.equipped = true; ev.push(note(s, 'equip')) }
  if (!inZone && s.phase === 'ready') { s.phase = 'idle'; s.t = 0; s.equipped = false; ev.push(note(s, 'unequip')) }
  return ev
}

/** The swing button. Only a ready tool swings; a press while a swing runs does nothing (no queue, no double harvest). */
export function press(s) {
  if (s.phase !== 'ready' || s.t < TIMES.equip) return [note(s, 'press-ignored', { phase: s.phase })]
  s.swingId += 1; s.phase = 'windup'; s.t = 0
  return [note(s, 'windup')]
}

/** The player pushes the stick. Windup turns into recover; a committed swing (strike on) ignores it. */
export function moveIntent(s) {
  if (s.phase === 'windup') { s.cancels += 1; s.phase = 'recover'; s.t = 0; s.cancelled = true; s.outcome = 'cancel'; return [note(s, 'cancel')] }
  if (s.phase !== 'idle' && s.phase !== 'ready' && s.phase !== 'recover') return [note(s, 'move-ignored', { phase: s.phase })]
  return []
}

/** Is the swing locked, so walking is held? Windup holds only the feet's placing; strike and recover hold the body. */
export const locked = (s) => ['windup', 'strike', 'recover', 'impact', 'rebound', 'follow', 'miss'].includes(s.phase)

/**
 * Advance by dt. `reach(s)` is called once, at the instant the strike ends, and returns the measured contact:
 * { gap, height } in metres. A hit needs |gap| <= TOLERANCE.gap and the height inside the trunk's chopping band.
 */
//
// Embodied Harvest 002 adds `accept(hit)`. Given, a measured hit is offered to it once (it writes the ledger) and answers
// { ok, final }. The swing then branches, and `s.outcome` names the branch for the pose:
//   ok, not final -> impact (the edge held at the trunk surface) -> rebound (pushed back off the trunk) -> recover   'rebound'
//   ok, final     -> follow (the trunk breaks, the edge carries through) -> recover                                  'break'
//   not ok        -> impact -> rebound -> recover, with no hit feedback (the ledger refused it)                      'refused'
//   a miss        -> miss (the edge sweeps on through the air and slows) -> recover                                  'miss'
// Without accept the swing behaves as in 001 (strike -> recover), so the 001 page and tests are unchanged.
export function tick(s, dt, reach, accept) {
  const ev = []
  s.t += dt
  if (s.phase === 'windup' && s.t >= TIMES.windup) { s.phase = 'strike'; s.t -= TIMES.windup; ev.push(note(s, 'strike')) }
  if (s.phase === 'strike' && s.t >= TIMES.strike) {
    s.t -= TIMES.strike; s.phase = 'recover'
    if (s.contactedSwing !== s.swingId) {
      s.contactedSwing = s.swingId
      const r = reach ? reach(s) : { gap: Infinity, height: 0 }
      const hit = Math.abs(r.gap) <= TOLERANCE.gap && r.height >= TOLERANCE.heightMin && r.height <= TOLERANCE.heightMax
      if (hit) {
        s.contacts += 1; ev.push(note(s, 'contact', { gap: r.gap, height: r.height }))
        if (accept) {
          const a = accept({ gap: r.gap, height: r.height, swing: s.swingId }) || { ok: false }
          s.outcome = a.ok ? (a.final ? 'break' : 'rebound') : 'refused'
          s.phase = a.ok && a.final ? 'follow' : 'impact'
          ev.push(note(s, a.ok ? (a.final ? 'break' : 'hit') : 'refused', { hit: a.hit, why: a.why }))
        }
      } else {
        s.misses += 1; ev.push(note(s, 'miss', { gap: r.gap, height: r.height }))
        if (accept) { s.outcome = 'miss'; s.phase = 'miss' }
      }
    }
  }
  if (s.phase === 'impact' && s.t >= TIMES.impact) { s.t -= TIMES.impact; s.phase = 'rebound' }
  if (s.phase === 'rebound' && s.t >= TIMES.rebound) { s.t -= TIMES.rebound; s.phase = 'recover' }
  if (s.phase === 'follow' && s.t >= TIMES.follow) { s.t -= TIMES.follow; s.phase = 'recover' }
  if (s.phase === 'miss' && s.t >= TIMES.miss) { s.t -= TIMES.miss; s.phase = 'recover' }
  if (s.phase === 'recover' && s.t >= TIMES.recover) { s.phase = 'ready'; s.t = 0; s.cancelled = false; s.outcome = null; ev.push(note(s, 'ready')) }
  if (s.phase === 'ready' || s.phase === 'idle') s.t += 0
  return ev
}

/** 0..1 progress through the current phase, for the pose. */
export function progress(s) {
  const d = s.phase === 'ready' ? TIMES.equip : TIMES[s.phase] || 1
  return Math.min(1, Math.max(0, s.t / d))
}

/** Where the stance must stand so the tool edge, at the contact pose, touches the trunk surface. Both lengths in metres. */
export function stanceDistance({ edgeForward, trunkRadius }) { return edgeForward + trunkRadius }

/** Resource conservation for one tree: timber made equals timber harvested, and a tree harvests once. */
export function treeFalls(state, treeId) { const t = state.trees[treeId]; return !!(t && t.harvested) }

/**
 * Embodied Harvest 002: the damped shake of a rooted tree after an accepted contact, as a tilt angle (radians) about its base.
 * Deterministic: a decaying sine, so the same hit always draws the same shake. Amplitude, frequency and damping are tunable.
 */
export const SHAKE = Object.freeze({ amp: 0.045, hz: 3.2, damp: 3.4, dur: 1.4 })
export function shakeAngle(t, k = SHAKE) { if (t < 0 || t > k.dur) return 0; return k.amp * Math.exp(-k.damp * t) * Math.sin(2 * Math.PI * k.hz * t) }
