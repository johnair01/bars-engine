// Village inhabitants 001: one player's standing in the authored village. The authored village (residents.json) is
// shared by every player and never written here; this module only reads it. A player's state holds what that player
// has done: who they have met, which offers they took and where each stands, what they are carrying, the beams they
// laid, and the deeds they share with each resident. There is no rank or score: the relationship a player has with a
// resident is the list of things they did together, shown as it is (village-inhabitants-inheritance-001).
// No DOM here, so node can test it (check.mjs).

export function fresh(playerId) {
  return { v: 1, playerId, met: {}, quests: {}, carrying: null, blocks: [], lamps: [], deeds: {} };
}

const byId = (list, id) => list.find(x => x.id === id);
export const resident = (V, id) => byId(V.residents, id);
export const quest = (V, id) => byId(V.quests, id);

// where a resident is and what they are doing at this time of day
export function whereNow(V, resId, time) {
  const r = resident(V, resId), d = r.day[time];
  return { anchor: d.at, at: V.anchors[d.at].at, label: V.anchors[d.at].label, doing: d.doing, act: d.act };
}

// the offers a resident makes to this player now: their own quests not yet taken, whose time has come and whose
// requirements this player has met. A quest only shows once the player has met its giver.
export function offers(V, S, resId, time) {
  if (!S.met[resId]) return [];
  return V.quests.filter(q => q.from === resId && !S.quests[q.id] && q.when.includes(time) &&
    q.requires.every(id => S.quests[id]?.status === 'done'));
}

export function accept(V, S, qid) {
  const q = quest(V, qid); if (!q || S.quests[qid]) return S;
  S.quests[qid] = { status: 'open', step: 0 };
  // a quest whose first step is talking to its giver: taking it is that talk (her word is in your hands)
  if (q.steps[0].do === 'talk' && q.steps[0].to === q.from) advance(V, S, qid);
  return S;
}

function deed(S, resId, text) { (S.deeds[resId] ||= []).push(text); }

function advance(V, S, qid) {
  const q = quest(V, qid), st = S.quests[qid], step = q.steps[st.step];
  if (step.carry) S.carrying = { quest: qid, what: step.carry };
  st.step++;
  if (st.step >= q.steps.length) {
    st.status = 'done';
    if (S.carrying?.quest === qid) S.carrying = null;
    deed(S, q.from, `did "${q.title}"`);
    for (const s of q.steps) if (s.to && s.to !== q.from) deed(S, s.to, `was part of "${q.title}"`);
  }
}

// the player talks to a resident: meeting them, and any open step that waits on that talk. Answers the lines the
// resident says back, in order.
export function talk(V, S, resId) {
  const said = [];
  if (!S.met[resId]) { S.met[resId] = true; said.push(resident(V, resId).greeting); }
  for (const [qid, st] of Object.entries(S.quests)) {
    if (st.status !== 'open') continue;
    const q = quest(V, qid), step = q.steps[st.step];
    if (step.do === 'talk' && step.to === resId) {
      advance(V, S, qid);
      const line = q.reply?.[resId]; if (line) said.push(line);
    }
  }
  return said;
}

// laying a beam on the roof frame: one block, carrying the line the player wrote. A beam is the player's own; it can
// be composted (taken away) without touching the authored frame.
export function layBeam(V, S, line, now = Date.now()) {
  const slots = V.places['roof-slots'];
  if (S.blocks.length >= slots.length) return null;
  const used = new Set(S.blocks.map(b => b.slot)), slot = slots.findIndex((_, i) => !used.has(i));
  const b = { id: `beam-${now}`, slot, line: String(line || '').slice(0, 120), at: now };
  S.blocks.push(b);
  const st = S.quests['q-beam'];
  if (st?.status === 'open') advance(V, S, 'q-beam');
  return b;
}

// hanging a lamp on the gate post: the same kind of act as a beam, on the gate's own slots. It counts only while the
// lamp step of an open ask is the next one.
export function hangLamp(V, S, line, now = Date.now()) {
  S.lamps ||= [];
  const slots = V.places['lamp-slots'];
  if (S.lamps.length >= slots.length) return null;
  const used = new Set(S.lamps.map(b => b.slot)), slot = slots.findIndex((_, i) => !used.has(i));
  const b = { id: `lamp-${now}`, slot, line: String(line || '').slice(0, 120), at: now };
  S.lamps.push(b);
  for (const [qid, st] of Object.entries(S.quests)) {
    if (st.status !== 'open') continue;
    const step = quest(V, qid).steps[st.step];
    if (step.do === 'build' && step.at === 'lamps') advance(V, S, qid);
  }
  return b;
}

export function compost(S, blockId) { S.blocks = S.blocks.filter(b => b.id !== blockId); S.lamps = (S.lamps || []).filter(b => b.id !== blockId); return S; }

// the graph a page draws: the authored edges between residents, and this player's edges, one per resident they have
// met, carrying the deeds as they are
export function graph(V, S) {
  return {
    nodes: [...V.residents.map(r => ({ id: r.id, role: r.role })), { id: 'you', role: 'you' }],
    authored: V.edges.map(e => ({ ...e })),
    yours: Object.keys(S.met).map(id => ({ from: 'you', to: id, deeds: S.deeds[id] || [] })),
  };
}

// saving: one key per player, so two players on one device keep separate standings
export const key = playerId => `village-inhabitants-001:${playerId}`;
