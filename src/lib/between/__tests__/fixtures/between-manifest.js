/* Between Space proof 2: Manifestation (Wendell's B on bs1-plan-look-1, 2026-12-03: "Manifestation first").
   Plan: store record between-space-001-inheritance-audit, section "2. Manifestation".

   What two people build together makes their land, and every step can be replayed. Plain module, no three.js and no
   imports of its own: the page hands in the First Hearth (hearth.js: HALL_RECIPE, raise, layout) and the First Tree
   (ledger.js: newWorld, setIntention, cultivate, harvest), so node tests and the browser run the same rules.

   One append-only event list is the only state. replay(events, n) folds the first n events from nothing into a world:
   plots, structures, land, lots. The same events always give the same world. Land is worked out from installed
   structures, never from time or any score: no structure, no new land. Removing a structure is an event; history keeps it.

   Twining (the 'twine' act): a real quest object, a live yes from each, and 'withdraw' before the raise. The first test run still uses the stand-in quest ('quest-proposed'), marked as such. Stand-ins, marked as such: the shared quest in that run, the two seed BARs (ids and titles only, his real
   two are not in any repo), the two test players. Nothing here mints, spends, scores or counts the players. */

export const SCHEMA = 1;
export const TILE = 2;                       // metres per land tile
export const CLEARING = 3;                   // the blank place the two start in: tiles out from the centre (a disc)
export const MARGIN = 2;                     // tiles of land a standing structure brings round its own footprint
export const BILL = 6;                       // timber one hall takes (the First Tree's fixture bill, marked not canon there)

/** The test pair. Never real people; partner identity is never in a record (audit, "Consent and privacy"). */
export const PLAYERS = Object.freeze({
  a: { id: 'test-player-a', name: 'Mira', who: 'f', tree: ['a-oak', 'a-ash'] },
  b: { id: 'test-player-b', name: 'Teo', who: 'm', tree: ['b-oak', 'b-ash'] },
});
export const PAIR = 'between:test-pair';

/** The two seed BARs: stand-ins holding only an id and a title, never a body (audit, "The seed BARs"). */
export const SEED_BARS = Object.freeze([
  { id: 'bar:stand-in:math-of-making', title: 'The Math of Making things', standIn: true },
  { id: 'bar:stand-in:quality-from-style', title: 'Anyone can rotate shapes, but quality comes from style', standIn: true },
]);

/** Plots, in the order new work claims them: the first just north of the clearing, then out to either side. */
export const PLOTS = Object.freeze([
  { id: 'plot-1', x: 0, z: -11, half: 5, door: 's' },
  { id: 'plot-2', x: 11, z: -4, half: 5, door: 'w' },
  { id: 'plot-3', x: -11, z: -4, half: 5, door: 'e' },
  { id: 'plot-4', x: 0, z: -22, half: 5, door: 's' },
]);
const SIZES_BY_PLOT = ['middle', 'small', 'small', 'middle'];

/** A private note each test player keeps. It exists only to prove it never reaches the history, the chain or the land. */
export const PRIVATE_FIXTURE = Object.freeze({
  a: 'PRIVATE-A: what I am afraid to say about making things',
  b: 'PRIVATE-B: the part of this I have not offered yet',
});

const clone = v => JSON.parse(JSON.stringify(v));

// ---- the event list -----------------------------------------------------------------------------------------------------

/** A new history: one event, the empty place. */
export function begin() { return [{ seq: 0, kind: 'begin', pair: PAIR, players: [PLAYERS.a.id, PLAYERS.b.id] }]; }

const KINDS = ['begin', 'quest-proposed', 'twined', 'quest-yes', 'quest-withdrawn', 'harvested', 'laid', 'raised', 'removed'];

/**
 * Try one act. Returns { ok, events } with the act appended, or { ok: false, why, line } and the events untouched.
 * The rules read the replayed world, so an act is legal exactly when the history says it is.
 */
export function act(deps, events, a) {
  const w = replay(deps, events), next = e => ({ ok: true, events: [...events, { seq: events.length, ...e }] });
  const me = a.by && Object.values(PLAYERS).find(p => p.id === a.by);
  if (a.kind !== 'quest-proposed' && a.kind !== 'remove' && !me) return no('not-a-player', 'Only the two of you can act here.');
  switch (a.kind) {
    case 'quest-proposed': {
      if (!me) return no('not-a-player', 'Only the two of you can act here.');
      if (w.open) return no('one-at-a-time', 'You already have a hall under way.');
      const plot = PLOTS.find(p => !w.plots[p.id]);
      if (!plot) return no('no-plot', 'There is no more room in this proof.');
      const n = PLOTS.indexOf(plot);
      return next({ kind: 'quest-proposed', by: me.id, plotId: plot.id,
        quest: { id: 'quest:stand-in:hall-' + (n + 1), title: n ? 'Raise another hall together' : 'Raise our first hall together', standIn: true,
          twining: null, seedBarIds: SEED_BARS.map(b => b.id), recipeId: deps.hearth.HALL_RECIPE.id,
          params: { size: SIZES_BY_PLOT[n], door: plot.door } } });
    }
    case 'twine': {
      // Twining: the proposer shapes a real quest object. Nobody's yes is implied; each of the two says it live, afterwards.
      if (w.open) return no('one-at-a-time', 'You already have a hall under way.');
      const plot = PLOTS.find(p => !w.plots[p.id]);
      if (!plot) return no('no-plot', 'There is no more room in this proof.');
      const n = PLOTS.indexOf(plot), qid = 'quest:twined:' + events.length;
      return next({ kind: 'twined', by: me.id, plotId: plot.id,
        quest: { id: qid, title: n ? 'Raise another hall together' : 'Raise our first hall together', standIn: false,
          twining: { id: 'twining:' + events.length, proposedBy: me.id, needs: 'a live yes from each', openedAt: events.length },
          seedBarIds: SEED_BARS.map(b => b.id), recipeId: deps.hearth.HALL_RECIPE.id,
          params: { size: SIZES_BY_PLOT[n], door: plot.door } } });
    }
    case 'withdraw': {
      // Either of the two can withdraw the plan any time before the hall is raised. Laid timber goes back to its owner's pile.
      const q = w.open;
      if (!q) return no('no-quest', 'There is no plan to withdraw.');
      return next({ kind: 'quest-withdrawn', by: me.id, questId: q.quest.id });
    }
    case 'quest-yes': {
      const q = w.open;
      if (!q) return no('no-quest', 'There is no plan waiting for a yes.');
      if (q.yes.includes(me.id)) return no('already-yes', 'You have said yes. It waits for the other.');
      return next({ kind: 'quest-yes', by: me.id, questId: q.quest.id });
    }
    case 'harvested': {
      const key = me === PLAYERS.a ? 'a' : 'b', treeId = a.treeId;
      if (!me.tree.includes(treeId)) return no('not-your-tree', 'That tree is the other one’s.');
      if (w.harvested[treeId]) return no('harvested', 'That tree is already cut.');
      // the First Tree's own rules make the lot: an aligned act names evidence by id, the axe serves once per tree
      const L = deps.ledger;
      let s = L.newWorld({ ownerId: me.id, trees: [treeId], questId: 'stand-in', recipeId: deps.hearth.HALL_RECIPE.id });
      s = L.setIntention(s, me.id, 'a hall we both can sit in', 'i').state;
      const evidence = { moveId: 'move:stand-in:' + key + ':' + treeId };
      const c = L.cultivate(s, me.id, treeId, evidence, 'c'); if (!c.ok) return no('tree', c.why);
      const h = L.harvest(c.state, me.id, treeId, 'h'); if (!h.ok) return no('tree', h.why);
      const lot = { ...h.lot, id: 'lot:' + treeId };
      return next({ kind: 'harvested', by: me.id, lot: { id: lot.id, treeId, ownerId: me.id, quantity: lot.quantity, evidenceIds: lot.evidenceIds } });
    }
    case 'laid': {
      const q = w.open;
      if (!q || !q.accepted) return no('no-quest', 'Lay timber once you have both said yes to a plan.');
      const lot = w.lots[a.lotId];
      if (!lot) return no('no-lot', 'There is no such timber.');
      if (lot.ownerId !== me.id) return no('not-yours', 'That timber is the other one’s to lay.');
      const qty = a.quantity | 0;
      if (qty < 1) return no('nothing', 'Lay at least one beam.');
      if (qty > lot.remaining) return no('too-much', 'That pile does not hold so much.');
      if (qty > BILL - q.laid) return no('over', 'The hall needs less than that.');
      const ev = { kind: 'laid', by: me.id, questId: q.quest.id, plotId: q.plotId, lotId: lot.id, quantity: qty };
      let out = next(ev);
      if (q.laid + qty === BILL) {                     // the last beam raises the hall through the First Hearth's own raise()
        const r = raiseHall(deps, q);
        if (!r.ok) return no('raise', r.why);
        out = { ok: true, events: [...out.events, { seq: out.events.length, kind: 'raised', questId: q.quest.id, plotId: q.plotId, creation: r.creation }] };
      }
      return out;
    }
    case 'remove': {
      const s = w.structures[a.creationId];
      if (!s || s.removed) return no('none', 'There is nothing standing there.');
      if (!me) return no('not-a-player', 'Only the two of you can act here.');
      return next({ kind: 'removed', by: me.id, creationId: a.creationId });
    }
    default: return no('unknown', 'Nothing happens.');
  }
}
const no = (why, line) => ({ ok: false, why, line });

/** The First Hearth raises the hall: its id is a hash of owner, plot, plan and values, so the same quest gives the same id. */
function raiseHall(deps, q) {
  const H = deps.hearth, store = H.emptyStore(PAIR), plot = PLOTS.find(p => p.id === q.plotId);
  const quest = { id: q.quest.id, kind: 'quest', owner: PAIR, scope: 'shared', recipeId: H.HALL_RECIPE.id, parentIds: [...q.quest.seedBarIds, H.HALL_RECIPE.id] };
  const r = H.raise(store, { owner: PAIR, plot, quest, recipe: H.HALL_RECIPE, params: q.quest.params, at: 0 });
  if (!r.ok) return r;
  const c = r.creation;
  return { ok: true, creation: { id: c.id, plotId: c.plotId, params: c.params, placement: c.placement, constructor: c.constructor, sources: c.sources } };
}

// ---- replay -------------------------------------------------------------------------------------------------------------

/** Fold the first n events (all when n is left out) into the world they make. Pure: the same events, the same world. */
export function replay(deps, events, n = events.length) {
  const w = { seq: -1, plots: {}, structures: {}, lots: {}, harvested: {}, open: null, quests: {}, land: [], log: [] };
  for (const e of events.slice(0, n)) {
    if (!KINDS.includes(e.kind)) throw new Error('unknown event ' + e.kind);
    w.seq = e.seq;
    if (e.kind === 'quest-proposed') {
      const q = { quest: clone(e.quest), plotId: e.plotId, yes: [e.by], accepted: false, laid: 0, deposits: [], creationId: null, withdrawn: false };
      w.quests[e.quest.id] = q; w.open = q; w.plots[e.plotId] = { questId: e.quest.id, creationId: null };
    } else if (e.kind === 'twined') {
      const q = { quest: clone(e.quest), plotId: e.plotId, yes: [], accepted: false, laid: 0, deposits: [], creationId: null, withdrawn: false };
      w.quests[e.quest.id] = q; w.open = q; w.plots[e.plotId] = { questId: e.quest.id, creationId: null };
    } else if (e.kind === 'quest-withdrawn') {
      const q = w.quests[e.questId];
      for (const d of q.deposits) w.lots[d.lotId].remaining += d.quantity;
      q.deposits = []; q.laid = 0; q.accepted = false; q.withdrawn = true; q.withdrawnBy = e.by; q.withdrawnAt = e.seq;
      w.open = null; delete w.plots[q.plotId];
    } else if (e.kind === 'quest-yes') {
      const q = w.quests[e.questId]; q.yes.push(e.by); q.accepted = q.yes.length === 2;
    } else if (e.kind === 'harvested') {
      w.lots[e.lot.id] = { ...clone(e.lot), remaining: e.lot.quantity }; w.harvested[e.lot.treeId] = true;
    } else if (e.kind === 'laid') {
      const q = w.quests[e.questId], lot = w.lots[e.lotId];
      lot.remaining -= e.quantity; q.laid += e.quantity;
      q.deposits.push({ lotId: e.lotId, by: e.by, quantity: e.quantity, treeId: lot.treeId, evidenceIds: [...lot.evidenceIds] });
    } else if (e.kind === 'raised') {
      const q = w.quests[e.questId]; q.creationId = e.creation.id; w.open = null;
      w.plots[e.plotId].creationId = e.creation.id;
      w.structures[e.creation.id] = { ...clone(e.creation), questId: e.questId, raisedAt: e.seq, removed: false };
    } else if (e.kind === 'removed') {
      w.structures[e.creationId].removed = true; w.structures[e.creationId].removedAt = e.seq;
    }
    w.log.push(line(w, e));
  }
  w.land = landOf(w);
  return w;
}

/** The stage a plot shows: stakes until a beam is laid, then the First Hearth's own stages as the timber comes in. */
export function stageOf(q) {
  if (!q) return 'none';
  if (q.creationId) return 'full';
  if (!q.accepted || q.laid === 0) return 'stakes';
  const f = q.laid / BILL;
  return f < 0.34 ? 'plinth' : f < 0.67 ? 'frame' : 'half';
}

// ---- the land -----------------------------------------------------------------------------------------------------------

/** Land tiles, as sorted "i,j" keys: the clearing, plus a margin round every standing structure. Never time, never a score. */
export function landOf(w) {
  const out = new Set();
  for (let i = -CLEARING; i <= CLEARING; i++) for (let j = -CLEARING; j <= CLEARING; j++) if (i * i + j * j <= CLEARING * CLEARING + 1) out.add(i + ',' + j);
  for (const s of Object.values(w.structures)) {
    if (s.removed) continue;
    const plot = PLOTS.find(p => p.id === s.plotId), r = Math.ceil(plot.half / TILE) + MARGIN;
    const ci = Math.round(plot.x / TILE), cj = Math.round(plot.z / TILE);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (i * i + j * j <= r * r + 1) out.add((ci + i) + ',' + (cj + j));
    // a path back to the clearing, so the land is one place
    const steps = Math.max(Math.abs(ci), Math.abs(cj));
    for (let k = 0; k <= steps; k++) { const i = Math.round(ci * k / steps), j = Math.round(cj * k / steps); out.add(i + ',' + j); out.add((i + 1) + ',' + j); }
  }
  return [...out].sort();
}

// ---- where it came from -------------------------------------------------------------------------------------------------

/** A structure's chain: quest, twining, seed BARs, the hall's plan, every beam and the act behind it. Ids and titles only. */
export function chainOf(w, creationId) {
  const s = w.structures[creationId]; if (!s) return null;
  const q = w.quests[s.questId], name = id => (Object.values(PLAYERS).find(p => p.id === id) || {}).name || 'someone';
  return {
    creationId, plotId: s.plotId, raisedAt: s.raisedAt, removedAt: s.removed ? s.removedAt : null,
    quest: { id: q.quest.id, title: q.quest.title, standIn: !!q.quest.standIn, acceptedBy: q.yes.map(name) },
    twining: q.quest.twining ? { built: true, id: q.quest.twining.id, line: 'Twined by ' + name(q.quest.twining.proposedBy) + ', then a live yes from each of you.' }
      : { built: false, line: 'Twining is not built yet, so this quest is a stand-in.' },
    seedBars: SEED_BARS.filter(b => q.quest.seedBarIds.includes(b.id)).map(b => ({ id: b.id, title: b.title, standIn: true })),
    plan: { id: s.sources.recipeId, constructor: s.constructor.id + '@' + s.constructor.version, size: s.params.size, door: s.params.door },
    timber: q.deposits.map(d => ({ lotId: d.lotId, by: name(d.by), tree: d.treeId, beams: d.quantity, evidenceIds: d.evidenceIds })),
  };
}

/** One plain line per event, for the history strip. Names the act and who did it; never private words. */
function line(w, e) {
  const nm = id => (Object.values(PLAYERS).find(p => p.id === id) || {}).name || 'someone';
  switch (e.kind) {
    case 'begin': return 'An empty place. Two of you stand in it.';
    case 'quest-proposed': return nm(e.by) + ' proposes: ' + e.quest.title.toLowerCase() + '.';
    case 'twined': return nm(e.by) + ' opens a Twining: ' + e.quest.title.toLowerCase() + '. It needs a yes from each of you.';
    case 'quest-withdrawn': return nm(e.by) + ' withdraws the plan before the hall rises. Any beams laid go back to their piles.';
    case 'quest-yes': return nm(e.by) + ' says yes. ' + (w.quests[e.questId].accepted ? 'The plan is yours together.' : '');
    case 'harvested': return nm(e.by) + ' cuts a tree: ' + e.lot.quantity + ' beams.';
    case 'laid': return nm(e.by) + ' lays ' + e.quantity + (e.quantity === 1 ? ' beam.' : ' beams.');
    case 'raised': return 'The hall stands. The land grows round it.';
    case 'removed': return nm(e.by) + ' takes a hall down. The history keeps it.';
    default: return '';
  }
}

/** The test run the look shows: two halls raised by both, beam by beam. */
export function testRun(deps) {
  const A = PLAYERS.a.id, B = PLAYERS.b.id;
  const acts = [
    { kind: 'quest-proposed', by: A }, { kind: 'quest-yes', by: B },
    { kind: 'harvested', by: A, treeId: 'a-oak' }, { kind: 'harvested', by: B, treeId: 'b-oak' },
    { kind: 'laid', by: A, lotId: 'lot:a-oak', quantity: 2 }, { kind: 'laid', by: B, lotId: 'lot:b-oak', quantity: 2 },
    { kind: 'laid', by: A, lotId: 'lot:a-oak', quantity: 1 }, { kind: 'laid', by: B, lotId: 'lot:b-oak', quantity: 1 },
    { kind: 'quest-proposed', by: B }, { kind: 'quest-yes', by: A },
    { kind: 'harvested', by: A, treeId: 'a-ash' },
    { kind: 'laid', by: A, lotId: 'lot:a-oak', quantity: 1 }, { kind: 'laid', by: B, lotId: 'lot:b-oak', quantity: 1 },
    { kind: 'laid', by: A, lotId: 'lot:a-ash', quantity: 4 },
  ];
  let ev = begin();
  for (const a of acts) { const r = act(deps, ev, a); if (!r.ok) throw new Error(a.kind + ': ' + r.why); ev = r.events; }
  return ev;
}

/** The Twining run: a real quest, a withdrawal before the raise, a second Twining both say yes to, and a raised hall. */
export function twineRun(deps) {
  const A = PLAYERS.a.id, B = PLAYERS.b.id;
  const acts = [
    { kind: 'twine', by: A }, { kind: 'quest-yes', by: A }, { kind: 'harvested', by: A, treeId: 'a-oak' },
    { kind: 'withdraw', by: B },
    { kind: 'twine', by: B }, { kind: 'quest-yes', by: A }, { kind: 'quest-yes', by: B },
    { kind: 'harvested', by: B, treeId: 'b-oak' },
    { kind: 'laid', by: A, lotId: 'lot:a-oak', quantity: 3 }, { kind: 'laid', by: B, lotId: 'lot:b-oak', quantity: 3 },
  ];
  let ev = begin();
  for (const a of acts) { const r = act(deps, ev, a); if (!r.ok) throw new Error(a.kind + ': ' + r.why); ev = r.events; }
  return ev;
}
