// node .specify/specs/village-inhabitants-001/proof/check.mjs — the proof's rules, without a browser.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as S from './state.js';

const V = JSON.parse(readFileSync(new URL('./residents.json', import.meta.url)));
const frozen = JSON.stringify(V);

// the authored village is whole: every anchor, edge end, quest giver and step target exists
for (const r of V.residents) for (const t of V.clock) assert.ok(V.anchors[r.day[t].at], `${r.id} ${t}`);
for (const e of V.edges) assert.ok(S.resident(V, e.from) && S.resident(V, e.to), e.id);
for (const q of V.quests) {
  assert.ok(S.resident(V, q.from), q.id);
  assert.ok(q.because.edge ? V.edges.some(e => e.id === q.because.edge) : q.because.circumstance, `${q.id} has a because`);
  for (const k of ['q1', 'q2', 'q3', 'q4', 'q5', 'q6']) assert.ok(q.unpacking[k], `${q.id} ${k}`);
  assert.ok(q.complete, `${q.id} names its completion`);
}
assert.equal(V.residents.length, 6);
// the asks chain: each new ask waits on the one before and sends the player to the next resident
const chain = ['q-bed', 'q-bell', 'q-count', 'q-leaves'];
for (let i = 1; i < chain.length; i++) assert.ok(S.quest(V, chain[i]).requires.includes(chain[i - 1]), `${chain[i]} waits on ${chain[i - 1]}`);
for (const q of V.quests) for (const r of q.requires) assert.ok(S.quest(V, r), `${q.id} requires a real ask`);
for (const r of V.residents) assert.ok(V.edges.some(e => e.from === r.id || e.to === r.id), `${r.id} has a tie`);

// two players, one village: what A does is not in B's state
const A = S.fresh('A'), B = S.fresh('B');
assert.deepEqual(S.offers(V, A, 'res-01', 'midday'), [], 'no offer before meeting');
S.talk(V, A, 'res-01');
assert.deepEqual(S.offers(V, A, 'res-01', 'morning'), [], 'her quest waits for midday');
assert.deepEqual(S.offers(V, A, 'res-01', 'midday').map(q => q.id), ['q-thanks']);
S.accept(V, A, 'q-thanks');
assert.equal(A.carrying?.quest, 'q-thanks');
const said = S.talk(V, A, 'res-02');
assert.equal(A.quests['q-thanks'].status, 'done');
assert.ok(said.some(l => /easy part/.test(l)));
assert.equal(A.carrying, null);

// the far-bed quest waits on the beam
S.talk(V, A, 'res-03');
assert.deepEqual(S.offers(V, A, 'res-03', 'morning'), []);
S.accept(V, A, 'q-beam'); S.layBeam(V, A, 'the bench stays dry', 1);
assert.equal(A.quests['q-beam'].status, 'done');
assert.deepEqual(S.offers(V, A, 'res-03', 'morning').map(q => q.id), ['q-bed']);
S.accept(V, A, 'q-bed');
S.talk(V, A, 'res-03'); assert.equal(A.quests['q-bed'].step, 0, 'answer before asking does not count');
S.talk(V, A, 'res-02'); S.talk(V, A, 'res-03');
assert.equal(A.quests['q-bed'].status, 'done');

assert.deepEqual(B, S.fresh('B'), "B's state is untouched");
assert.equal(JSON.stringify(V), frozen, 'play never writes the authored village');

// the graph has no rank: the player's edge to a resident is the deeds, as they are
const g = S.graph(V, A);
assert.equal(g.authored.length, 7);
assert.ok(g.yours.every(e => Array.isArray(e.deeds) && !('rank' in e) && !('score' in e)));

// the chain plays through: lamp keeper, gate keeper, road walker, and back to the tea keeper
assert.deepEqual(S.offers(V, A, 'res-04', 'midday'), [], 'the lamp keeper waits for meeting');
S.talk(V, A, 'res-04'); S.talk(V, A, 'res-05'); S.talk(V, A, 'res-06');
assert.deepEqual(S.offers(V, A, 'res-04', 'morning'), [], 'his ask waits for midday');
assert.deepEqual(S.offers(V, A, 'res-04', 'midday').map(q => q.id), ['q-bell']);
S.accept(V, A, 'q-bell');
S.talk(V, A, 'res-04'); assert.equal(A.quests['q-bell'].step, 0, 'telling before asking does not count');
const gateSaid = S.talk(V, A, 'res-05'); assert.ok(gateSaid.some(l => /I'll wait/.test(l)));
assert.equal(A.quests['q-bell'].step, 1);
S.talk(V, A, 'res-04'); assert.equal(A.quests['q-bell'].step, 1, 'the lamp comes before the telling');
assert.ok(S.hangLamp(V, A, 'the way back in'));
assert.equal(A.quests['q-bell'].step, 2);
assert.equal(A.lamps.length, 1);
S.talk(V, A, 'res-04'); assert.equal(A.quests['q-bell'].status, 'done');
assert.deepEqual(S.offers(V, B, 'res-05', 'morning'), [], "B has met no one");
assert.deepEqual(S.offers(V, A, 'res-05', 'morning').map(q => q.id), ['q-count']);
S.accept(V, A, 'q-count'); assert.equal(A.carrying.what, "the gate keeper's question");
S.talk(V, A, 'res-06'); assert.equal(A.quests['q-count'].step, 2);
S.talk(V, A, 'res-05'); assert.equal(A.quests['q-count'].status, 'done');
assert.deepEqual(S.offers(V, A, 'res-06', 'evening').map(q => q.id), ['q-leaves']);
S.accept(V, A, 'q-leaves'); S.talk(V, A, 'res-01');
assert.equal(A.quests['q-leaves'].status, 'done');
assert.equal(A.carrying, null);
assert.equal(Object.values(A.quests).filter(q => q.status === 'done').length, V.quests.length, 'every ask is done');
assert.deepEqual(B, S.fresh('B'), "B's state is still untouched");
assert.equal(JSON.stringify(V), frozen, 'play still never writes the authored village');
// a lamp composts on its own
const lid = A.lamps[0].id; S.compost(A, lid); assert.equal(A.lamps.length, 0);

// a beam composts on its own
const id = A.blocks[0].id; S.compost(A, id); assert.equal(A.blocks.length, 0);

console.log('village-inhabitants-001: all checks pass');
