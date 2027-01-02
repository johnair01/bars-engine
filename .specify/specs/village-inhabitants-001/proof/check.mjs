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
assert.equal(V.residents.length, 3);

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
assert.equal(g.authored.length, 3);
assert.ok(g.yours.every(e => Array.isArray(e.deeds) && !('rank' in e) && !('score' in e)));

// a beam composts on its own
const id = A.blocks[0].id; S.compost(A, id); assert.equal(A.blocks.length, 0);

console.log('village-inhabitants-001: all checks pass');
