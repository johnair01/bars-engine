/* The First Hearth (store record first-hearth-wake-up-v0-1; pass first-hearth-build-1_2026-12-01): a player raises a small
   farmhouse from BARs, walks in, hangs an earned lantern, writes down the plan, and raises a second shelter from that plan.

   Plain module, no three.js, so vitest runs every rule here (src/lib/between/__tests__/first-hearth.test.ts). The page
   (page.js) and the builder (build.js) read only what this file returns:

     Assembly       compose(inspiration, recipe)      the quest BAR exists only once a place-wish lies on a plan that raises places
     Manifestation  raise(store, ...)                 one creation per (owner, plot, recipe, version, params); a second press returns it
     Inscription    inscribe(store, creationId, me)   a new recipe BAR: constructor, version, bounds, values, evidence; never the wish's words
     Inheritance    raise(store, ..., inscribed)      the same constructor, new values, a new creation; the first record is not written

   layout(params) is the one source the mesh, the colliders, the stair, the ground and the spots all read (pass: Architect,
   required change 1). Nothing here mints, spends or stakes: the store has no coin events (pass: every face, economy accept). */
import { placeOn, ITEMS, earnedEvents, earnedItems } from '../../calrunia/room-kit.js';

export const SCHEMA = 1;

// ---- a stable hash: FNV-1a 32 over a canonical string (sorted keys), the same in the browser and in node -------------
export function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export function hash(v) {
  const s = typeof v === 'string' ? v : canon(v); let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// ---- the constructor: hall@1 is kit.js hall() at stage 'full' with an open door bay, plus what this file derives ----------
export const CONSTRUCTOR = { id: 'hall', version: 1, source: 'public/sect/heaven/kit.js hall()' };
export const DOORS = ['s', 'e', 'n', 'w'];                       // the side the door faces; s is the hall's own front (+z)
export const DOOR_YAW = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };
export const DOOR_WORD = { s: 'south', e: 'east', n: 'north', w: 'west' };
export const SIZES = {                                           // bounded: three sizes, metres of floor inside the columns
  small: { w: 4.4, d: 3.6, ph: 2.7 },
  middle: { w: 6, d: 5, ph: 3.0 },
  large: { w: 7.2, d: 5.8, ph: 3.2 },
};
export const SIZE_ORDER = ['small', 'middle', 'large'];
export const BASE = 0.7, TREAD = 0.28, RISERS = 3;               // kit.js plinth height; Bible v1.0 tread (his ruling, 0.28 m)

// ---- hall@2: the five Basic Moves (pass first-hearth-moves-1_2026-12-01) ------------------------------------------------
// Each move asks one question, writes one private move BAR and raises one stage. The record's names and questions are
// bars-engine src/lib/allyship-deck/move-library.ts; the channels are src/lib/quest-grammar/elements.ts; the Clean Up
// answers are the fifteen canonical moves of src/lib/quest-grammar/move-engine.ts, copied by id and name (the vitest file
// checks the copy against the source). The plain lines (ask, gloss) are the council's words; his look judges them.
export const CONSTRUCTOR_2 = { id: 'hall', version: 2, source: 'public/sect/heaven/kit.js hall() + public/foundry/first-hearth/build.js' };
export const BOUND_KEYS = { 1: ['size', 'door'], 2: ['element', 'opening', 'heart', 'size', 'door'] };
export const MOVES = [
  { key: 'wakeUp', name: 'Wake Up', question: 'What is happening?', output: 'awareness', sets: 'element', ask: 'When you hold this wish, what stirs?' },
  { key: 'openUp', name: 'Open Up', question: 'What energy is trying to get through?', output: 'experience', sets: 'opening', ask: 'How much of the world should come in?' },
  { key: 'cleanUp', name: 'Clean Up', question: 'What move is missing?', output: 'insight', sets: 'heart', ask: 'What could this feeling turn into?' },
  { key: 'growUp', name: 'Grow Up', question: 'Who must I become?', output: 'wisdom', sets: 'size', ask: 'Who is this place for?' },
  { key: 'showUp', name: 'Show Up', question: 'What shall I create?', output: 'artifact', sets: 'door', ask: 'Which way should the door face?' },
];
/** The five elements and their channels (elements.ts), each a stone the player can touch; 'bare' is "Leave it unnamed". */
export const ELEMENTS = {
  metal: { channel: 'Fear', gloss: 'On edge, alert', material: 'silver and bronze', stone: '#b9bcc0' },
  water: { channel: 'Sadness', gloss: 'Missing something', material: 'black lacquer', stone: '#3d4a5c' },
  wood: { channel: 'Joy', gloss: 'Alive, delighted', material: 'cedar', stone: '#6f8a4a' },
  fire: { channel: 'Anger', gloss: "Something's in the way", material: 'red lacquer', stone: '#9a3326' },
  earth: { channel: 'Neutrality', gloss: 'Steady, seeing the whole', material: 'rammed earth', stone: '#b08a52' },
  bare: { channel: null, gloss: 'Leave it unnamed', material: 'bare timber', stone: '#c9a77a' },
};
export const ELEMENT_ORDER = ['metal', 'water', 'wood', 'fire', 'earth'];
/** The canonical moves, by id and name exactly as move-engine.ts spells them; `to` is the element the charge becomes. */
export const CANONICAL = [
  { id: 'metal_transcend', name: 'Step Through (Wonder-Excitement)', from: 'metal', to: 'metal' },
  { id: 'water_transcend', name: 'Reclaim Meaning', from: 'water', to: 'water' },
  { id: 'wood_transcend', name: 'Commit to Growth', from: 'wood', to: 'wood' },
  { id: 'fire_transcend', name: 'Achieve Breakthrough (Triumph)', from: 'fire', to: 'fire' },
  { id: 'earth_transcend', name: 'Stabilize Coherence', from: 'earth', to: 'earth' },
  { id: 'wood_fire', name: 'Declare Intention', from: 'wood', to: 'fire' },
  { id: 'fire_earth', name: 'Integrate Gains', from: 'fire', to: 'earth' },
  { id: 'earth_metal', name: 'Reveal Stakes', from: 'earth', to: 'metal' },
  { id: 'metal_water', name: 'Deepen Value', from: 'metal', to: 'water' },
  { id: 'water_wood', name: 'Renew Vitality', from: 'water', to: 'wood' },
  { id: 'wood_earth', name: 'Consolidate Energy', from: 'wood', to: 'earth' },
  { id: 'fire_metal', name: 'Temper Action', from: 'fire', to: 'metal' },
  { id: 'earth_water', name: 'Reopen Sensitivity', from: 'earth', to: 'water' },
  { id: 'metal_wood', name: 'Activate Hope', from: 'metal', to: 'wood' },
  { id: 'water_fire', name: 'Mobilize Grief', from: 'water', to: 'fire' },
];
/** The thing at the hall's heart (and its small twin on the ridge), by the element the charge becomes. */
export const HEARTS = { fire: 'a brazier', water: 'a basin', wood: 'a young tree', metal: 'a bell', earth: 'a standing stone', open: 'a lantern' };
export const OPEN_HEART = { id: 'open-heart', name: 'Keep the heart open', from: 'bare', to: 'open' };
/** Clean Up's three answers for an element (Transcend first, then the two that move it), or the one for an unnamed stone. */
export const cleanOptions = el => el === 'bare' ? [OPEN_HEART] : CANONICAL.filter(m => m.from === el);
export const heartOf = id => (id === OPEN_HEART.id ? OPEN_HEART : CANONICAL.find(m => m.id === id)) || null;
export const OPENINGS = { door: 'hall', through: 'gate hall', open: 'pavilion' };
export const OPENING_ORDER = ['door', 'through', 'open'];
export const OPENING_WORD = { door: 'A door', through: 'Walk right through', open: 'Open on every side' };
export const SCALE = { me: 'small', two: 'middle', many: 'large' };
export const SCALE_WORD = { me: 'Me', two: 'Me and one other', many: 'A gathering' };
const SIZE_WORDS = { small: 'small', middle: 'middling', large: 'large' };
/** The hall's kind, named from its form and material alone, never from the feeling (Shaman). */
export function kindOf(p) {
  const h = heartOf(p.heart), e = ELEMENTS[p.element || 'fire'];
  return `a ${SIZE_WORDS[p.size]} ${e.material} ${OPENINGS[p.opening || 'door']}` + (h ? ` with ${HEARTS[h.to]} at its heart` : '');
}

/** Refuses anything outside the bounds: { ok, params } or { ok: false, why }. */
export function checkParams(recipe, p) {
  const b = recipe && recipe.bounds;
  if (!b) return { ok: false, why: 'no-recipe' };
  const keys = BOUND_KEYS[recipe.constructor && recipe.constructor.version] || BOUND_KEYS[1], out = {};
  for (const k of keys) { if (!p || !b[k] || !b[k].includes(p[k])) return { ok: false, why: k + '-out-of-bounds' }; out[k] = p[k]; }
  if (keys.includes('heart') && !cleanOptions(out.element).some(m => m.id === out.heart)) return { ok: false, why: 'heart-out-of-bounds' };
  return { ok: true, params: out };
}

/**
 * Everything the hall is, from its parameters, in its own frame (front +z, floor of the ground at y = 0):
 *   hall      the arguments kit.js hall() is called with
 *   plinth    the raised floor {x0, x1, z0, z1, y}
 *   stair     treads in front of the open bay [{x0, x1, z0, z1, y}]
 *   walls     solid boxes the walker and the camera meet: back, sides, closed front bays, columns
 *   roof      one box over the hall the camera arm stops under
 *   inside    the floor area that counts as being inside
 *   spots     the hearth shell's spots for room-kit (hook on the beam, the reading sill, the floor)
 *   reach     the footprint including the stair (what must fit the plot)
 */
export function layout(params) {
  const S = SIZES[params.size], { w, d, ph } = S, FL = BASE, opening = params.opening || 'door';
  const bays = Math.max(3, Math.round(w / 2.2)), xs = [];
  for (let i = 0; i <= bays; i++) xs.push(-w / 2 + 0.2 + i * (w - 0.4) / bays);
  const pw = w + 1.0, pd = d + 1.0, plinth = { x0: -pw / 2, x1: pw / 2, z0: -pd / 2, z1: pd / 2, y: FL + 0.02 };
  // the open bays: kit.js openFront leaves every front bay but the two end ones without a door plane
  const open = []; for (let i = 1; i < bays - 1; i++) open.push([xs[i], xs[i + 1]]);
  const gx0 = open[0][0] + 0.17, gx1 = open[open.length - 1][1] - 0.17;
  // the openings: a door hall opens at the front, a gate hall front and back, a pavilion on every side (one stair each)
  const sides = opening === 'open' ? ['s', 'n', 'e', 'w'] : opening === 'through' ? ['s', 'n'] : ['s'];
  const gz0 = -d / 2 + 0.7, gz1 = d / 2 - 0.7, stairs = [], mouths = [];
  // tread heights: the top tread sits one riser below the floor (0.525, 0.35, 0.175 above the ground)
  const ty = k => +(FL * (RISERS - k) / (RISERS + 1)).toFixed(3);
  for (const s of sides) for (let k = 0; k < RISERS; k++) {
    const a = k * TREAD, b = (k + 1) * TREAD;
    const r = s === 's' ? { x0: gx0 - 0.1, x1: gx1 + 0.1, z0: pd / 2 + a, z1: pd / 2 + b } : s === 'n' ? { x0: gx0 - 0.1, x1: gx1 + 0.1, z0: -pd / 2 - b, z1: -pd / 2 - a }
      : s === 'e' ? { x0: pw / 2 + a, x1: pw / 2 + b, z0: gz0, z1: gz1 } : { x0: -pw / 2 - b, x1: -pw / 2 - a, z0: gz0, z1: gz1 };
    stairs.push({ ...r, y: ty(k), side: s, k });
  }
  // a mouth: the strip just outside the plinth's edge where a stair meets it, so the edge there is a step, not a wall
  for (const s of sides) mouths.push(s === 's' ? { x0: gx0, x1: gx1, z0: pd / 2 - 0.01, z1: pd / 2 + 0.4 } : s === 'n' ? { x0: gx0, x1: gx1, z0: -pd / 2 - 0.4, z1: -pd / 2 + 0.01 }
    : s === 'e' ? { x0: pw / 2 - 0.01, x1: pw / 2 + 0.4, z0: gz0 + 0.1, z1: gz1 - 0.1 } : { x0: -pw / 2 - 0.4, x1: -pw / 2 + 0.01, z0: gz0 + 0.1, z1: gz1 - 0.1 });
  const stair = stairs.filter(t => t.side === 's');
  const H = FL + ph, walls = [];
  const wall = (x0, x1, z0, z1, y0 = FL, y1 = H) => walls.push({ x0, x1, z0, z1, y0, y1 });
  if (opening !== 'open') {
    if (opening === 'through') { const a = xs[2] + 0.17; wall(a, w / 2, -d / 2 + 0.1, -d / 2 + 0.3); wall(-w / 2, -a, -d / 2 + 0.1, -d / 2 + 0.3); } // the back wall, split at the middle bay (kit.js through)
    else wall(-w / 2, w / 2, -d / 2 + 0.1, -d / 2 + 0.3);                           // back wall
    for (const sx of [-1, 1]) wall(sx > 0 ? w / 2 - 0.3 : -w / 2 + 0.1, sx > 0 ? w / 2 - 0.1 : -w / 2 + 0.3, -d / 2, d / 2); // side walls
    wall(xs[0] - 0.1, xs[1] - 0.17, d / 2 - 0.3, d / 2 - 0.12);                   // the closed front bays (door planes, solid)
    wall(xs[bays - 1] + 0.17, xs[bays] + 0.1, d / 2 - 0.3, d / 2 - 0.12);
  }
  for (const x of xs) for (const z of [-d / 2 + 0.2, d / 2 - 0.2]) wall(x - 0.18, x + 0.18, z - 0.18, z + 0.18); // columns
  // the heart stands at the centre, so a gate hall is walked round it and a pavilion shows it from every side (Architect (4))
  const heartAt = [0, FL, 0], heartObj = heartOf(params.heart);
  if (heartObj) wall(-0.38, 0.38, -0.38, 0.38, FL, FL + 1.8);                      // the thing at the heart is solid
  const roof = { x0: -w / 2 - 0.9, x1: w / 2 + 0.9, z0: -d / 2 - 0.9, z1: d / 2 + 0.9, y0: H + 0.2, y1: H + 3 };
  const inside = { x0: -w / 2 + 0.3, x1: w / 2 - 0.3, z0: -d / 2 + 0.3, z1: d / 2 - 0.3 };
  const spots = [
    { id: 'beam-hook', takes: 'hang', at: [0, H - 0.75, heartObj ? d / 5 : -d / 6], face: 0, name: 'the hook on the beam' }, // over the threshold when the heart holds the centre
    { id: 'reading-sill', takes: 'small', at: [w / 2 - 0.75, FL + 0.82, -d / 2 + 0.55], face: 0, name: 'the reading sill' },
    { id: 'floor', takes: 'floor', at: [-w / 4, FL, -d / 6], face: 0, name: 'the floor' },
  ];
  const all = [plinth, ...stairs], reach = { x0: Math.min(...all.map(r => r.x0)), x1: Math.max(...all.map(r => r.x1)), z0: Math.min(...all.map(r => r.z0)), z1: Math.max(...all.map(r => r.z1)) };
  const hallArgs = { w, d, ph, stage: opening === 'open' ? 'open' : 'full', openFront: opening === 'door', through: opening === 'through', seed: 1 + SIZE_ORDER.indexOf(params.size), lite: true };
  const RY = FL + ph + 0.22, rise = Math.min(2.4, 0.3 * (w + d) / 2 + 0.6);
  return { params: { ...params }, size: S, hall: hallArgs, kind: kindOf(params), element: params.element || 'fire', opening,
    floorY: FL + 0.02, plinth, stair, stairs, mouths, sides, gate: [gx0, gx1], walls, roof, inside, spots, reach,
    heart: heartObj ? { at: heartAt, id: heartObj.id, becomes: heartObj.to, finial: [0, RY + rise + 0.05, 0] } : null,
    entry: [(gx0 + gx1) / 2, stair[stair.length - 1].z1 + 0.8] };
}

// ---- the hall placed on a plot: local <-> world, the ground, what is solid ---------------------------------------------
// three.js rotation.y = yaw: world = (lx c + lz s, -lx s + lz c); local = (dx c - dz s, dx s + dz c) (move.js's convention)
export function frame(plot, door) { const yaw = DOOR_YAW[door], c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: plot.x, z: plot.z, yaw, c, s,
    toWorld: (lx, lz) => [plot.x + lx * c + lz * s, plot.z - lx * s + lz * c],
    toLocal: (x, z) => { const dx = x - plot.x, dz = z - plot.z; return [dx * c - dz * s, dx * s + dz * c]; } }; }
const inRect = (r, x, z, pad = 0) => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;

/** Does the hall with these parameters stand inside the plot (stair included)? */
export function fitsPlot(plot, params) {
  const L = layout(params), F = frame(plot, params.door), r = L.reach;
  return [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]].every(([lx, lz]) => { const [x, z] = F.toWorld(lx, lz);
    return x >= plot.x - plot.half && x <= plot.x + plot.half && z >= plot.z - plot.half && z <= plot.z + plot.half; });
}

/** The world a creation stands in: groundAt, solid(x, z, y, r), camera boxes in move.js's shape, the inside test. */
export function placed(plot, L) {
  const F = frame(plot, L.params.door);
  const groundAt = (x, z) => { const [lx, lz] = F.toLocal(x, z);
    if (inRect(L.plinth, lx, lz)) return L.floorY;
    for (const t of L.stairs || L.stair) if (inRect(t, lx, lz)) return t.y;
    return null; };
  const solid = (x, z, y, r = 0.28) => { const [lx, lz] = F.toLocal(x, z);
    for (const b of L.walls) if (y + 0.2 > b.y0 && y + 0.2 < b.y1 && inRect(b, lx, lz, r)) return true;
    // the plinth's edge is a step too high except where the stair meets it
    if (inRect(L.plinth, lx, lz, r) && !inRect(L.plinth, lx, lz) && y < L.floorY - 0.3) {
      const atStair = (L.stairs || L.stair).some(t => inRect(t, lx, lz, 0.02)) || (L.mouths || []).some(m => inRect(m, lx, lz));
      if (!atStair) return true; }
    return false; };
  const box = b => { const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, [x, z] = F.toWorld(cx, cz);
    return { x, z, hw: (b.x1 - b.x0) / 2, hd: (b.z1 - b.z0) / 2, c: F.c, s: F.s, y0: b.y0, y1: b.y1 }; };
  return { F, groundAt, solid, camBoxes: L.walls.map(box), roofBox: box(L.roof),
    isInside: (x, z) => { const [lx, lz] = F.toLocal(x, z); return inRect(L.inside, lx, lz); },
    spotWorld: sp => { const [x, z] = F.toWorld(sp.at[0], sp.at[2]); return [x, sp.at[1], z]; },
    entryWorld: () => F.toWorld(L.entry[0], L.entry[1]), centreWorld: () => F.toWorld(0, 0) };
}

// ---- the BARs ---------------------------------------------------------------------------------------------------------
/** The base plan, a recipe BAR that references the versioned code constructor (no DSL: record first-hearth-wake-up-v0-1). */
export const HALL_RECIPE = {
  id: 'bar:recipe:hearth-hall@1', kind: 'recipe', title: 'A hall with an open door', raises: 'place',
  constructor: { ...CONSTRUCTOR }, bounds: { size: [...SIZE_ORDER], door: [...DOORS] },
  defaults: { size: 'middle', door: 's' }, scope: 'commons', parentRecipeId: null,
  // how a place-wish's words steer the plan's starting values: the wish changes where the hall begins, the player still chooses
  inspires: { reflect: { door: 'e', why: 'a door to the morning' }, read: { spot: 'reading-sill', why: 'a sill to read at' }, gather: { size: 'large', why: 'room for others' }, small: { size: 'small', why: 'small and close' } },
};

/**
 * hall@2: the plan the five Basic Moves fill (pass first-hearth-moves-1_2026-12-01, Sage (e)). Its parent is hall@1, which stays
 * readable and untouched. Defaults hold only what may be suggested (opening, size, door): nothing is lit on Wake Up, and the
 * heart follows the stone, so neither has a default (Sage (b)).
 */
export const HALL_RECIPE_2 = {
  id: 'bar:recipe:hearth-hall@2', kind: 'recipe', title: 'A hall the five moves raise', raises: 'place',
  constructor: { ...CONSTRUCTOR_2 },
  bounds: { element: [...ELEMENT_ORDER, 'bare'], opening: [...OPENING_ORDER], heart: [...CANONICAL.map(m => m.id), OPEN_HEART.id], size: [...SIZE_ORDER], door: [...DOORS] },
  defaults: { opening: 'door', size: 'middle', door: 's' }, scope: 'commons', parentRecipeId: HALL_RECIPE.id,
  inspires: { ...HALL_RECIPE.inspires },
};

/** The stage a hall shows after n moves are answered (Architect, stage per move): plinth, frame, frame with its heart, half, full. */
export const STAGE_AFTER = ['none', 'plinth', 'frame', 'frame', 'half', 'full'];
/** The values a preview stands on after some moves: the answers so far over the quest's starting values (ghosts, not answers). */
export function previewParams(answers, starts = {}) {
  const p = { element: 'bare', opening: 'door', size: 'middle', door: 's', ...starts, ...answers };
  if (!answers.heart) delete p.heart;
  return p;
}
/** The answer a move gives, as a value of the hall: Grow Up answers me/two/many and sets the size. */
const valueOf = (key, answer) => key === 'growUp' ? SCALE[answer] : answer;

/**
 * One move BAR (Architect's schema): private, chained to the quest and the move before it. Its id hashes the owner, the quest,
 * the move, the answer and the previous id, so changing an earlier answer orphans the later BARs and never rewrites them.
 * Only the Wake Up BAR carries the channel word; Clean Up carries the canonical move id.
 */
export function moveBar({ owner, quest, key, answer, prevId = null, suggested = false, at = 0 }) {
  const m = MOVES.find(x => x.key === key); if (!m) return null;
  const id = 'bar:move:' + hash({ owner, q: quest.id, key, answer, prevId });
  const bar = { id, kind: 'move', move: m.name, key, output: m.output, owner, scope: 'private', questId: quest.id,
    parentIds: prevId ? [quest.id, prevId] : [quest.id], question: m.ask, answer, sets: m.sets, value: valueOf(key, answer), suggested: !!suggested, at };
  if (key === 'wakeUp') { bar.element = answer; bar.channel = (ELEMENTS[answer] || {}).channel || null; }
  if (key === 'cleanUp') bar.canonicalMoveId = answer === OPEN_HEART.id ? null : answer;
  return bar;
}

/**
 * Walk a quest through the moves answered so far, in order. answers: { wakeUp, openUp, cleanUp, growUp, showUp } (any prefix).
 * { ok, bars, params, stage } or { ok: false, why, move }: an answer the plan does not hold is refused, never replaced.
 */
export function walkMoves({ owner, quest, answers, suggested = {}, at = 0 }) {
  const bars = [], vals = {}; let prev = null;
  for (const m of MOVES) {
    const a = answers[m.key]; if (a == null) break;
    const v = valueOf(m.key, a);
    const ok = m.key === 'wakeUp' ? !!ELEMENTS[a] : m.key === 'openUp' ? OPENING_ORDER.includes(a) : m.key === 'cleanUp' ? cleanOptions(vals.element).some(o => o.id === a)
      : m.key === 'growUp' ? !!SCALE[a] : DOORS.includes(a);
    if (!ok) return { ok: false, why: m.sets + '-out-of-bounds', move: m.key };
    vals[m.sets] = v;
    const b = moveBar({ owner, quest, key: m.key, answer: a, prevId: prev, suggested: suggested[m.key], at }); bars.push(b); prev = b.id;
  }
  return { ok: true, bars, params: previewParams(vals, quest.starts), answered: vals, stage: STAGE_AFTER[bars.length] };
}

/** The fixture hand: two wishes of the player's (fixtures, not live BARs), so the plan can take one and refuse the other. */
export function fixtureHand(owner) {
  return [
    { id: 'bar:fixture:inspiration-read-reflect', kind: 'inspiration', owner, scope: 'private', asks: 'place', tags: ['read', 'reflect'],
      text: 'I want a place to read and reflect', source: 'store record first-hearth-wake-up-v0-1 (fixture line)' },
    { id: 'bar:fixture:inspiration-call-sister', kind: 'inspiration', owner, scope: 'private', asks: 'act', tags: [],
      text: 'Call my sister this week', source: 'fixture for the refusal test' },
  ];
}

/**
 * Lay a wish on a plan. { ok, quest } or { ok: false, why, line }. The quest BAR names both parents, carries the starting
 * values the wish steered, and never copies the wish's words (it keeps the wish's id, private to the owner).
 */
export function compose(inspiration, recipe, owner) {
  if (!inspiration || inspiration.kind !== 'inspiration') return { ok: false, why: 'not-a-wish', line: 'Only a wish can lie on a plan.' };
  if (inspiration.owner !== owner) return { ok: false, why: 'not-yours', line: 'That wish is someone else’s.' };
  if (!recipe || recipe.kind !== 'recipe') return { ok: false, why: 'no-recipe', line: 'There is no plan here.' };
  if (inspiration.asks !== recipe.raises) return { ok: false, why: 'does-not-fit',
    line: 'This plan raises a place. That wish asks for something to do, so it stays in your hand.' };
  const starts = { ...recipe.defaults }, steered = [];
  for (const t of inspiration.tags || []) { const s = (recipe.inspires || {})[t]; if (!s) continue;
    if (s.size) starts.size = s.size; if (s.door) starts.door = s.door; steered.push({ tag: t, ...s }); }
  const quest = { id: 'bar:quest:' + hash({ owner, i: inspiration.id, r: recipe.id }), kind: 'quest', owner, scope: 'private',
    title: 'Raise the place your wish asks for', parentIds: [inspiration.id, recipe.id], recipeId: recipe.id, starts, steered };
  return { ok: true, quest };
}

/** A quest from a plan alone (the second plot: the plan you wrote down is the source). */
export function questFromRecipe(recipe, owner) {
  if (!recipe || recipe.kind !== 'recipe') return { ok: false, why: 'no-recipe' };
  const starts = { ...recipe.defaults };
  return { ok: true, quest: { id: 'bar:quest:' + hash({ owner, r: recipe.id }), kind: 'quest', owner, scope: 'private',
    title: 'Raise a shelter from your plan', parentIds: [recipe.id], recipeId: recipe.id, starts, steered: [] } };
}

// ---- the store: one player's creations, BARs and evidence; JSON in, JSON out ------------------------------------------
export function emptyStore(owner) { return { schema: SCHEMA, owner, creations: {}, bars: {}, plots: {}, rests: {}, events: [] }; }
export const load = (raw, owner) => { try { const s = JSON.parse(raw); if (s && s.schema === SCHEMA && s.owner === owner) return s; } catch (_) { /* a bad write starts fresh */ } return emptyStore(owner); };
export const save = s => JSON.stringify(s);
const ev = (s, e) => { s.events.push(e); };

/**
 * Raise a hall on a plot from a quest and a recipe. Idempotent: the id is a hash of owner, plot, recipe id, constructor
 * version and the parameters, so a second press with the same values returns the same creation ({ fresh: false }).
 */
const CONSTRUCTORS = { 1: CONSTRUCTOR, 2: CONSTRUCTOR_2 };
/** A recipe raises only with a constructor this file holds, and with exactly the bound keys of that version (Regent: hall@1 stays hall@1). */
export function constructorOk(recipe) {
  const c = recipe && recipe.constructor, k = c && CONSTRUCTORS[c.version];
  if (!k || c.id !== k.id || !recipe.bounds) return false;
  return canon(Object.keys(recipe.bounds).sort()) === canon([...BOUND_KEYS[c.version]].sort());
}
export function raise(store, { owner, plot, quest, recipe, params, moves = null, at = 0 }) {
  if (owner !== store.owner) return { ok: false, why: 'not-yours' };
  if (!quest || quest.owner !== owner || quest.recipeId !== recipe.id) return { ok: false, why: 'no-quest' };
  if (!constructorOk(recipe)) return { ok: false, why: 'constructor-version' };
  const chk = checkParams(recipe, params); if (!chk.ok) return chk;
  // hall@2 is raised by its five moves: the move BARs must be this quest's, chained, and agree with the values raised
  if (recipe.constructor.version === 2) {
    if (!moves || moves.length !== MOVES.length) return { ok: false, why: 'moves-missing' };
    for (let i = 0; i < moves.length; i++) { const b = moves[i], m = MOVES[i];
      if (!b || b.kind !== 'move' || b.key !== m.key || b.owner !== owner || b.questId !== quest.id || (i && b.parentIds[1] !== moves[i - 1].id) || b.value !== chk.params[m.sets])
        return { ok: false, why: 'moves-disagree', move: m.key }; }
  }
  const p = chk.params, id = 'creation:' + hash({ owner, plot: plot.id, recipe: recipe.id, v: recipe.constructor.version, p });
  if (store.creations[id]) return { ok: true, fresh: false, creation: store.creations[id] };
  const held = store.plots[plot.id]; if (held) return { ok: false, why: 'occupied', by: held };
  if (!fitsPlot(plot, p)) return { ok: false, why: 'invalid' };
  if (recipe.parentRecipeId && recipe.used && canon(recipe.used) === canon(p)) return { ok: false, why: 'same-as-source' };
  const L = layout(p);
  const moveIds = moves ? moves.map(b => b.id) : [];
  const creation = { id, schema: SCHEMA, owner, scope: 'private', plotId: plot.id,
    sources: { questId: quest.id, barIds: [...quest.parentIds], recipeId: recipe.id, parentRecipeId: recipe.parentRecipeId || null, moveIds },
    constructor: { ...recipe.constructor }, params: p, hall: L.hall,
    placement: { x: plot.x, z: plot.z, yaw: DOOR_YAW[p.door] }, evidence: { raisedAt: at, enteredAt: null }, placed: {}, inscribedRecipeId: null };
  store.creations[id] = creation; store.plots[plot.id] = id;
  store.bars[quest.id] = { ...quest, completedAt: at, creationId: id }; if (!store.bars[recipe.id]) store.bars[recipe.id] = recipe;
  if (moves) moves.forEach((b, i) => { store.bars[b.id] = i === moves.length - 1 ? { ...b, creationId: id } : { ...b }; });
  if (store.rests && store.rests[plot.id]) delete store.rests[plot.id];
  ev(store, { kind: 'raised', creationId: id, at });
  return { ok: true, fresh: true, creation };
}

/**
 * Rest here (Shaman; Sage (c)): keep the hall at the stage the moves reached. The plot shows that stage as a whole place, the
 * move BARs so far are kept, and nothing is marked unfinished. Coming back walks on from the same quest. { ok, rest }.
 */
export function rest(store, { owner, plot, quest, moves = [], at = 0 }) {
  if (owner !== store.owner) return { ok: false, why: 'not-yours' };
  if (!quest || quest.owner !== owner) return { ok: false, why: 'no-quest' };
  if (store.plots[plot.id]) return { ok: false, why: 'occupied', by: store.plots[plot.id] };
  for (let i = 0; i < moves.length; i++) if (moves[i].questId !== quest.id || moves[i].key !== MOVES[i].key) return { ok: false, why: 'moves-disagree', move: MOVES[i].key };
  const answers = Object.fromEntries(moves.map(b => [b.key, b.answer])), vals = Object.fromEntries(moves.map(b => [b.sets, b.value]));
  const r = { plotId: plot.id, questId: quest.id, quest, moveIds: moves.map(b => b.id), answers, stage: STAGE_AFTER[moves.length], params: previewParams(vals, quest.starts), at };
  store.rests = store.rests || {}; store.rests[plot.id] = r; for (const b of moves) store.bars[b.id] = { ...b };
  ev(store, { kind: 'rested', plotId: plot.id, stage: r.stage, at });
  return { ok: true, rest: r };
}

/** The walker stood inside: evidence, once. */
export function markEntered(store, id, me, at = 0) {
  const c = store.creations[id]; if (!c || c.owner !== me) return false;
  if (c.evidence.enteredAt != null) return false;
  c.evidence.enteredAt = at; ev(store, { kind: 'entered', creationId: id, at }); return true;
}

/** The hearth's room-kit shell: the spots layout() derived, nothing pre-placed. */
export const shellOfCreation = c => ({ id: 'hearth:' + c.id, name: 'Your hall', spots: layout(c.params).spots, prePlaced: {} });

/** What the fixture player has earned, through room-kit's own reading of play (a kept agreement gives the lantern). */
export const fixtureEarned = () => earnedItems(earnedEvents({ rooms: [{ keptAgreement: true }] }));

/** Set an earned item down in your own hall: room-kit placeOn decides (not-earned, taken, does-not-fit, already-placed). */
export function furnish(store, id, spotId, itemId, me, earned, at = 0) {
  const c = store.creations[id]; if (!c) return { ok: false, why: 'no-creation' };
  if (c.owner !== me) return { ok: false, why: 'not-yours' };
  const r = placeOn(shellOfCreation(c), c.placed, spotId, itemId, me, at, earned);
  if (!r.ok) return { ...r, line: refusalLine(r.why, itemId) };
  c.placed = r.placed; ev(store, { kind: 'furnished', creationId: id, spotId, itemId, at });
  return r;
}
export function refusalLine(why, itemId) {
  const it = ITEMS[itemId];
  if (why === 'not-earned') return it ? `${it.name} comes later: ${it.line.replace(/^From /, 'from ').replace(/\.$/, '')}.` : 'Not yet.';
  if (why === 'taken') return 'Something already stands there.';
  if (why === 'does-not-fit') return 'That goes somewhere else in the hall.';
  if (why === 'already-placed') return 'It is already in this hall.';
  return 'Not here.';
}

/**
 * Write down how you built this: a new recipe BAR from a raised hall you have stood inside. It keeps the constructor and
 * its version, the bounds, the values used and the creation as evidence; the wish stays private as an id only. Idempotent.
 */
export function inscribe(store, id, me, at = 0) {
  const c = store.creations[id]; if (!c) return { ok: false, why: 'no-creation' };
  if (c.owner !== me) return { ok: false, why: 'not-yours' };
  if (c.evidence.enteredAt == null) return { ok: false, why: 'not-inside', line: 'Step inside first: the plan is written in the hall.' };
  if (c.inscribedRecipeId) return { ok: true, fresh: false, recipe: store.bars[c.inscribedRecipeId] };
  const v2 = c.constructor.version === 2, base = store.bars[c.sources.recipeId] || (v2 ? HALL_RECIPE_2 : HALL_RECIPE);
  // hall@2: the plan keeps construction values only. The stone and the heart it held are not carried forward as defaults: the
  // second plot asks Wake Up again, because a feeling copied forward becomes a trait (Challenger; Sage (e)).
  const defaults = { ...c.params }; if (v2) { delete defaults.element; delete defaults.heart; }
  const recipe = { id: 'bar:recipe:inscribed:' + hash({ c: c.id }), kind: 'recipe', owner: me, scope: 'private',
    title: 'The hall as I raised it', raises: base.raises, constructor: { ...c.constructor }, bounds: base.bounds,
    defaults, used: { ...c.params }, inspires: {}, parentRecipeId: base.id,
    evidence: { creationId: c.id, enteredAt: c.evidence.enteredAt, furnished: Object.values(c.placed).filter(Boolean).map(e => e.item) },
    privateRefs: [...c.sources.barIds.filter(b => b !== base.id), ...(c.sources.moveIds || [])], inscribedAt: at };
  store.bars[recipe.id] = recipe; c.inscribedRecipeId = recipe.id;
  ev(store, { kind: 'inscribed', creationId: c.id, recipeId: recipe.id, at });
  return { ok: true, fresh: true, recipe };
}

/** What another person may see of a creation: nothing (each creation is private to its owner in this proof). */
export const view = (store, id, viewer) => { const c = store.creations[id]; return c && c.owner === viewer ? c : null; };

/** Coin events in the store: the proof writes none (no price, mint, spend or stake). */
export const coinEvents = store => store.events.filter(e => /mint|spend|stake|burn|coin|price/i.test(e.kind));
