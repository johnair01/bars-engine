// duel.js: the cut to black between a world and a game of Go, for any page that holds #game (an iframe) and #black (a curtain with a <p>).
//   const m = await duel(who, kept, { from, hidden, back });   // who: { key, name }; kept: the unfinished game, or null
//   m.line is what they say about it afterwards, m.kept the game to go on with next time, m.ok whether it opened at all
// hidden() runs once the world is covered, to stop drawing it; back() runs before it shows again. from: a world's name for the way back.
// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (asking and playing are two steps, and you come back where you were)
const $ = id => document.getElementById(id), still = matchMedia('(prefers-reduced-motion: reduce)');
export const wait = ms => new Promise(r => setTimeout(r, ms)), cap = n => n[0].toUpperCase() + n.slice(1);
const black = (on, text = '') => { if (text) $('black').firstElementChild.textContent = text; $('black').classList.toggle('on', on); return wait(still.matches ? 30 : 480); };
let heard = null; addEventListener('message', e => { if (e.source === $('game')?.contentWindow && e.data?.go) heard?.(e.data); });
export async function duel(who, kept, { from = '', hidden = () => {}, back = () => {} } = {}) {
  await black(true, `${cap(who.name)} sits down to play.`); hidden(); const G = $('game'); let end = null;
  const opened = new Promise(ok => { heard = m => { if (m.ready) ok(true); if (m.failed) ok(false); if (m.leave) { ok(true); end(m); } }; setTimeout(() => ok(false), 60000); }), over = new Promise(ok => { end = ok; });
  G.src = `./play.html?met=${who.key}${from && '&from=' + encodeURIComponent(from)}#${encodeURIComponent(JSON.stringify(kept || null))}`; G.hidden = false; const ok = await opened;
  let m = { result: null, kept }; if (ok) { await black(false); G.focus(); m = await over; await black(true, ' '); }
  heard = null; G.hidden = true; G.src = 'about:blank'; back(); black(false);
  return { ok, kept: m.kept?.turns?.length ? m.kept : null, line: !ok ? 'The game stopped loading. Ask again to retry.' : m.result == null ? '' : m.result > 0 ? `You won by ${m.result} points.` : `You lost by ${-m.result} points.` };
}
