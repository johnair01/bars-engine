// T2.2 page: the harness with the T2.1 Gate approach. This file is the whole of what an experiment writes.
import { startHarness } from '/foundry/harness/harness.js';
import { makeEnv } from './env.js';
const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search);
const P = await (await fetch('/foundry/harness/t2/assembly.json')).json();
try {
  const h = await startHarness({ env: makeEnv(P), mount: $('stage'), ui: { base: $('stickBase'), knob: $('stickKnob'), jump: $('jump'), camMode: $('camMode'), hud: $('where') }, character: Q.get('char') || 'tripo-warrior' });
  const c = h.provenance.character; $('who').textContent = `${c.label} · ${c.file} · sha256 ${c.sha256.slice(0, 10)}…`;
} catch (e) { $('where').textContent = 'Could not start: ' + e.message; document.body.dataset.ready = 'error'; console.error(e); }
