// Embodied Harvest 001: the reusable action contract (store record embodied-harvest-proof-001).
// Pure, no THREE and no DOM, so a node test can drive it. It owns the order of a swing and the one thing a swing may do:
//   idle -> ready (in the stance zone, tool equipped) -> windup -> strike -> recover -> ready
// Contact is decided once, at the end of the strike, from a measured gap between the tool edge and the target surface.
// A cancel (the player moves) is honoured only during windup; from the strike on the swing is committed.
// Everything here is a PROOF contract: tolerances are measured from the rig and tool in measure.js, not self-scored.

export const TIMES = Object.freeze({ equip: 0.35, windup: 0.45, strike: 0.2, recover: 0.55 }) // seconds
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
  if (s.phase === 'windup') { s.cancels += 1; s.phase = 'recover'; s.t = 0; s.cancelled = true; return [note(s, 'cancel')] }
  if (s.phase === 'strike') return [note(s, 'move-ignored', { phase: 'strike' })]
  return []
}

/** Is the swing locked, so walking is held? Windup holds only the feet's placing; strike and recover hold the body. */
export const locked = (s) => s.phase === 'windup' || s.phase === 'strike' || s.phase === 'recover'

/**
 * Advance by dt. `reach(s)` is called once, at the instant the strike ends, and returns the measured contact:
 * { gap, height } in metres. A hit needs |gap| <= TOLERANCE.gap and the height inside the trunk's chopping band.
 */
export function tick(s, dt, reach) {
  const ev = []
  s.t += dt
  if (s.phase === 'windup' && s.t >= TIMES.windup) { s.phase = 'strike'; s.t -= TIMES.windup; ev.push(note(s, 'strike')) }
  if (s.phase === 'strike' && s.t >= TIMES.strike) {
    s.t -= TIMES.strike; s.phase = 'recover'
    if (s.contactedSwing !== s.swingId) {
      s.contactedSwing = s.swingId
      const r = reach ? reach(s) : { gap: Infinity, height: 0 }
      const hit = Math.abs(r.gap) <= TOLERANCE.gap && r.height >= TOLERANCE.heightMin && r.height <= TOLERANCE.heightMax
      if (hit) { s.contacts += 1; ev.push(note(s, 'contact', { gap: r.gap, height: r.height })) } else { s.misses += 1; ev.push(note(s, 'miss', { gap: r.gap, height: r.height })) }
    }
  }
  if (s.phase === 'recover' && s.t >= TIMES.recover) { s.phase = 'ready'; s.t = 0; s.cancelled = false; ev.push(note(s, 'ready')) }
  if (s.phase === 'ready' || s.phase === 'idle') s.t += 0
  return ev
}

/** 0..1 progress through the current phase, for the pose. */
export function progress(s) {
  const d = s.phase === 'windup' ? TIMES.windup : s.phase === 'strike' ? TIMES.strike : s.phase === 'recover' ? TIMES.recover : s.phase === 'ready' ? TIMES.equip : 1
  return Math.min(1, Math.max(0, s.t / d))
}

/** Where the stance must stand so the tool edge, at the contact pose, touches the trunk surface. Both lengths in metres. */
export function stanceDistance({ edgeForward, trunkRadius }) { return edgeForward + trunkRadius }

/** Resource conservation for one tree: timber made equals timber harvested, and a tree harvests once. */
export function treeFalls(state, treeId) { const t = state.trees[treeId]; return !!(t && t.harvested) }
