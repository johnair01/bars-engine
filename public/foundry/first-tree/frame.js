// First Tree camera: a reusable room-framing capability (record first-tree-wake-up-001, "Camera separate reusable capability").
// Pure. Room bounds and clearance pick a framing distance; the heading is never touched; a manual distance overrides;
// stepFrame() eases toward the target so entering and leaving a hall is smooth. The existing rig (public/sect/heaven/move.js
// cameraRig) keeps its own collision/roof/ground pass; this module only chooses the framing it is handed.

export const KINDS = Object.freeze({
  small:  { min: 2.2, max: 3.2 },
  medium: { min: 3.2, max: 5.0 },
  large:  { min: 5.0, max: 8.0 },
  open:   { min: 7.0, max: 12.0 }, // pavilion: no walls, no roof
})

/** Classify a room by its footprint (metres). Open means no walls. */
export function classify({ w, d, walled = true }) {
  if (!walled) return 'open'
  const a = w * d
  return a < 20 ? 'small' : a < 60 ? 'medium' : 'large'
}

/**
 * Framing for the avatar inside a room. Returns distance behind the avatar, camera height, and the camera/target points.
 * `heading` is radians, copied through unchanged. `manual` (a distance) wins when given, still held inside the room.
 * The camera never leaves the room's walls (margin kept) and never sits closer than the avatar's own radius.
 */
export function frameRoom({ room, avatar, heading, manual = null, avatarRadius = 0.5, margin = 0.3 }) {
  const kind = classify(room)
  const k = KINDS[kind]
  const diag = Math.hypot(room.w, room.d)
  let dist = manual != null ? manual : Math.min(k.max, Math.max(k.min, diag * 0.45))
  // pull in until the camera point sits inside the walls (open rooms have none)
  const back = (dd) => ({ x: avatar.x - Math.sin(heading) * dd, z: avatar.z - Math.cos(heading) * dd })
  const inside = (p) => room.walled === false ? true : (Math.abs(p.x - room.cx) <= room.w / 2 - margin && Math.abs(p.z - room.cz) <= room.d / 2 - margin)
  let p = back(dist)
  let guard = 0
  while (!inside(p) && dist > avatarRadius + 0.2 && guard++ < 200) { dist -= 0.05; p = back(dist) }
  const height = kind === 'open' ? dist * 0.55 : Math.min(room.h - 0.3, 1.2 + dist * 0.35)
  return { kind, dist, height, heading, pos: { x: p.x, y: height, z: p.z }, target: { x: avatar.x, y: 1.2, z: avatar.z } }
}

/** Ease the camera's distance and height toward a framing. rate is 0..1 per call; the heading is passed through. */
export function stepFrame(current, goal, rate = 0.15) {
  const e = (a, b) => a + (b - a) * rate
  return { ...goal, dist: e(current.dist, goal.dist), height: e(current.height, goal.height), pos: { x: e(current.pos.x, goal.pos.x), y: e(current.pos.y, goal.pos.y), z: e(current.pos.z, goal.pos.z) } }
}

/** Obstruction check: is the avatar's centre visible from the camera, i.e. no wall segment between them? Walls are axis-aligned room edges. */
export function avatarVisible(frame, room) {
  if (room.walled === false) return true
  const inRoom = (p) => Math.abs(p.x - room.cx) <= room.w / 2 && Math.abs(p.z - room.cz) <= room.d / 2
  return inRoom(frame.pos) && inRoom(frame.target)
}
