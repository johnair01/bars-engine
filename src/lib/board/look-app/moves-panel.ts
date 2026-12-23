/**
 * The buttons of a card, drawn once for both pages that show one: the card in Claude (card-html.ts) and the phone page
 * (link.ts). It draws whatever moves the view holds (card-moves.ts), so a new move needs no code here.
 *
 * window.cardMoves.mount(el, view, send) draws the panel into `el`. `send(input)` gets what he pressed and answers
 * {ok, line}. window.cardMoves.body(view, input) is the document a press saves, for the phone page, which posts it
 * itself; the tests hold it equal to answerBody in view.ts.
 *
 * Aesthetic contract rule 8 (three wax seals) is changed here by his answer B on card-logic-seals-q-1. Each button is
 * still a wax seal in the card's colour, stamped with the glyph of its basic move.
 */
export const MOVES_PANEL_CSS = String.raw`
.cm{margin-top:20px;font:400 16px/1.4 "Atkinson Hyperlegible",system-ui,sans-serif;color:#f6ecdc}
.cm *{box-sizing:border-box}
.cm button,.cm select,.cm input,.cm textarea{font:inherit;color:inherit}
.cm-h{margin:0 0 8px;font:400 18px/1.2 Marcellus,Georgia,serif}
.cm-ways,.cm-tags{display:flex;flex-direction:column;gap:8px;margin:0 0 16px}
.cm-tags{flex-flow:row wrap}
.cm-way,.cm-tag{min-height:44px;padding:9px 12px;border:1px solid #7d654a;border-radius:10px;background:#241912;text-align:left;cursor:pointer}
.cm-way small{display:block;margin-top:2px;font-size:14px;color:#c9b49a}
.cm-way em{font-style:normal;color:#e6c98a}
.cm-way[aria-pressed=true],.cm-tag[aria-pressed=true]{border-color:#e6c98a;background:#4a3420;box-shadow:inset 0 0 0 1px #e6c98a}
.cm-list{display:flex;flex-direction:column;gap:4px}
.cm-mv{display:grid;grid-template-columns:48px 1fr;gap:12px;align-items:center;width:100%;min-height:56px;padding:5px 8px 5px 2px;border:0;border-radius:30px;background:none;text-align:left;cursor:pointer}
.cm-mv i{display:grid;place-items:center;width:44px;height:44px;justify-self:center;border-radius:50%;color:#fff8ea;
  background:radial-gradient(circle at 36% 30%,color-mix(in oklab,var(--fc) 70%,#fff),color-mix(in oklab,var(--fc) 82%,#000) 38%,color-mix(in oklab,var(--fc) 45%,#000));
  box-shadow:0 2px 3px rgba(0,0,0,.5),inset 0 -3px 5px rgba(0,0,0,.35),0 0 0 2px color-mix(in oklab,var(--fc) 55%,#000)}
.cm-mv svg{width:22px;height:22px}
.cm-mv b{display:block;font-weight:700;line-height:1.2}
.cm-mv small{display:block;margin-top:2px;font-size:14px;line-height:1.3;color:#c9b49a}
.cm-mv:hover,.cm-mv[aria-expanded=true]{background:#2b1e16}
.cm-tray{margin:4px 0 12px;padding:14px;border-radius:12px;background:#2b1e16}
.cm-tray label{display:block;font-weight:700}
.cm-tray textarea{display:block;width:100%;min-height:76px;margin:8px 0 12px;padding:9px 11px;border:1px solid #7d654a;border-radius:10px;background:#140e0b;font:400 21px/1.25 Caveat,"Segoe Print",cursive}
.cm-tray textarea::placeholder{font:400 15px/1.4 "Atkinson Hyperlegible",system-ui,sans-serif;color:#a8937a}
.cm-slots{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:14px}
.cm-slots label{font-size:14px;font-weight:400;color:#c9b49a}
.cm-slots select,.cm-slots input{display:block;width:100%;min-height:44px;margin-top:4px;padding:8px 10px;border:1px solid #7d654a;border-radius:10px;background:#140e0b;color:#f6ecdc;font-size:16px}
.cm-go{width:100%;min-height:48px;border:0;border-radius:24px;background:#e6c98a;cursor:pointer;font-weight:700}
.cm .cm-go{color:#140e0b}
.cm-link{min-height:44px;padding:0 4px;border:0;background:none;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.cm-exits{display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:14px;padding-top:10px;border-top:1px solid #5e4520}
.cm-exits .cm-link,.cm-note{color:#c9b49a}
.cm-g{margin:14px 0 4px;font-size:14px;color:#e6c98a}
.cm-say{min-height:22px;margin:8px 0 0;font-weight:700}
.cm-say.bad{color:#ffb38a}
.cm :focus-visible{outline:3px solid #ffd76a;outline-offset:2px}
.cm :disabled{opacity:.6;cursor:progress}
`

export const MOVES_PANEL_JS = String.raw`
window.cardMoves = (() => {
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const svg = p => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
const BASIC = {
  wakeUp: ['Wake Up', svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')],
  openUp: ['Open Up', svg('<path d="M4 7c3-2 5-2 8 0 3-2 5-2 8 0v12c-3-2-5-2-8 0-3-2-5-2-8 0z"/><path d="M12 7v12"/>')],
  cleanUp: ['Clean Up', svg('<path d="M12 3c3 4 6 7 6 11a6 6 0 0 1-12 0c0-4 3-7 6-11z"/>')],
  growUp: ['Grow Up', svg('<path d="M12 21V10"/><path d="M12 13c-4 0-6-3-6-6 4 0 6 3 6 6z"/><path d="M12 10c0-4 3-6 6-6 0 4-3 6-6 6z"/>')],
  showUp: ['Show Up', svg('<path d="M6 21V4"/><path d="M6 4h11l-2 4 2 4H6"/>')],
};
const all = v => v.front.concat(v.more, v.exits);

function body(v, a){
  const m = all(v).find(x => x.id === a.move), note = (a.note || '').trim(), out = {choice: '', steer: '', cardMove: a.move};
  if (a.move === 'not-now') out.deferred = true;
  else if (a.move === 'compost') {
    out.choice = v.compost;
    const keep = v.keep.filter(k => (a.keep || []).includes(k.v)).map(k => k.label);
    out.steer = 'Compost. Stalled: ' + (v.stalls.find(s => s.v === a.stall) || {}).label + '.' + (keep.length ? ' Keep: ' + keep.join(', ').toLowerCase() + '.' : '') + (note ? ' Note: ' + note : '');
  } else {
    if (a.choices && a.choices.length) out.choices = a.choices;
    out.choice = a.choice || (a.choices || [])[0] || '';
    out.steer = !m ? note : note ? m.label + ': ' + note : m.takesWay ? '' : m.label + '.';
  }
  if (note) out.note = note;
  if (a.lane) out.lane = a.lane;
  if ((a.campaign || '').trim()) out.campaign = a.campaign.replace(/\s+/g, ' ').trim();
  return out;
}

function mount(el, v, send){
  // On a card that asks him to choose or judge, the recommended way is picked for him to see and change. "Yes" on a
  // card that asks for an act only he can do picks nothing, since the recommended way there says he did it.
  const start = m => m && m.takesWay && (m.id !== 'yes' || v.cardKind === 'judge' || v.cardKind === 'decide') && v.recommended ? [v.recommended] : [];
  let open = '', ways = [], note = '', lane = '', campaign = v.campaign, stall = '', keep = [], more = false, busy = false, say = '', bad = false, sent = '';
  const wayRow = () => v.options.map(o => '<button type="button" class="cm-way" data-way="' + esc(o.v) + '" aria-pressed="' + ways.includes(o.v) + '">' + esc(o.label) + (o.recommended ? ' <em>(recommended)</em>' : '') + (o.detail ? '<small>' + esc(o.detail) + '</small>' : '') + '</button>').join('');
  const status = () => '<p class="cm-say' + (bad ? ' bad' : '') + '" role="status" aria-live="polite">' + esc(say) + '</p>';
  function tray(m){
    const leaving = v.exits.includes(m);
    let h = '<div class="cm-tray" data-tray>';
    if (m.takesWay && v.options.length) h += '<p class="cm-h">' + (v.max > 1 ? 'Which ways? Up to ' + v.max : 'Your answer') + '</p><div class="cm-ways">' + wayRow() + '</div>';
    if (m.id === 'compost') h += '<p class="cm-h">Why did it stall?</p><div class="cm-tags">' + v.stalls.map(s => '<button type="button" class="cm-tag" data-stall="' + s.v + '" aria-pressed="' + (stall === s.v) + '">' + esc(s.label) + '</button>').join('') + '</div><p class="cm-h">What is worth keeping?</p><div class="cm-tags">' + v.keep.map(k => '<button type="button" class="cm-tag" data-keep="' + k.v + '" aria-pressed="' + keep.includes(k.v) + '">' + esc(k.label) + '</button>').join('') + '</div>';
    const ask = m.id === 'compost' || m.id === 'yes' ? 'Anything to add?' : m.ask;
    h += '<label>' + esc(ask) + '<textarea data-note maxlength="2000" placeholder="' + (m.needsNote ? 'In your words' : 'In your words (optional)') + '">' + esc(note) + '</textarea></label>';
    if (!leaving) h += '<div class="cm-slots"><label>Goes to<select data-lane><option value="">Usual lane</option>' + v.lanes.map(l => '<option value="' + l.v + '"' + (lane === l.v ? ' selected' : '') + '>' + esc(l.label) + '</option>').join('') + '</select></label><label>Campaign<input data-campaign maxlength="80" placeholder="None" value="' + esc(campaign) + '"></label></div>';
    return h + '<button type="button" class="cm-go" data-send' + (busy ? ' disabled' : '') + '>' + (busy ? 'Saving…' : m.id === 'unmatched' ? 'Send the note' : 'Send: ' + esc(m.label)) + '</button>' + status() + '</div>';
  }
  const LOOSE = {id: 'unmatched', ask: 'Your note', needsNote: true};
  const btn = m => '<button type="button" class="cm-mv" data-mv="' + m.id + '" aria-expanded="' + (open === m.id) + '"><i aria-hidden="true">' + BASIC[m.move][1] + '</i><span><b>' + esc(m.label) + '</b><small>' + BASIC[m.move][0] + ': ' + esc(m.object) + '</small></span></button>' + (open === m.id ? tray(m) : '');
  function draw(){
    if (sent) { el.innerHTML = '<div class="cm"><p class="cm-say" role="status">' + esc(sent) + '</p></div>'; return; }
    const exit = v.exits.find(m => m.id === open);
    let h = '<div class="cm">';
    if (v.cardKind === 'decide' && v.options.length && !open) h += '<p class="cm-h">Pick one</p><div class="cm-ways">' + wayRow() + '</div><p class="cm-h">Or</p>';
    h += '<div class="cm-list">' + v.front.map(btn).join('') + '</div>';
    h += '<button type="button" class="cm-link" data-more aria-expanded="' + more + '">' + (more ? 'Fewer moves' : 'More moves (' + v.more.length + ')') + '</button>';
    if (more) h += Object.keys(BASIC).map(k => { const g = v.more.filter(m => m.move === k); return g.length ? '<p class="cm-g">' + BASIC[k][0] + '</p><div class="cm-list">' + g.map(btn).join('') + '</div>' : ''; }).join('');
    h += '<div class="cm-exits"><button type="button" class="cm-link" data-mv="unmatched" aria-expanded="' + (open === 'unmatched') + '">Just write a note</button>' + v.exits.map(m => '<button type="button" class="cm-link" data-mv="' + m.id + '" aria-expanded="' + (open === m.id) + '">' + esc(m.label) + '</button>').join('') + '</div>';
    if (open === 'unmatched') h += tray(LOOSE); else if (exit) h += tray(exit);
    el.innerHTML = h + '</div>';
  }
  const fail = t => { bad = true; say = t; draw(); };
  el.onclick = async e => {
    const t = e.target.closest('button'); if (!t || busy) return;
    const d = t.dataset; bad = false; say = '';
    if (d.mv) { open = open === d.mv ? '' : d.mv; ways = start(all(v).find(m => m.id === open)); }
    else if (d.way) {
      const inTray = !!t.closest('[data-tray]');
      if (!inTray) { open = 'yes'; ways = [d.way]; if (!v.front.some(m => m.id === 'yes')) more = true; }
      else if (v.max > 1) ways = ways.includes(d.way) ? ways.filter(w => w !== d.way) : ways.concat(d.way).slice(0, v.max);
      else ways = ways.includes(d.way) ? [] : [d.way];
    }
    else if (d.stall) stall = d.stall;
    else if (d.keep) keep = d.keep === 'nothing' ? (keep.includes('nothing') ? [] : ['nothing']) : keep.includes(d.keep) ? keep.filter(k => k !== d.keep) : keep.filter(k => k !== 'nothing').concat(d.keep);
    else if (d.more !== undefined) more = !more;
    else if (d.send !== undefined) {
      const m = open === 'unmatched' ? LOOSE : all(v).find(x => x.id === open);
      if (m.needsNote && !note.trim()) return fail('Write a few words first.');
      if (m.takesWay && v.options.length && !ways.length) return fail('Pick your answer first.');
      if (m.id === 'compost' && !stall) return fail('Tap why it stalled first.');
      const leaving = v.exits.includes(m), a = {move: m.id};
      if (note.trim()) a.note = note.trim();
      if (m.takesWay && ways.length) { if (v.max > 1) a.choices = ways; else a.choice = ways[0]; }
      if (m.id === 'compost') { a.stall = stall; a.keep = keep; }
      if (!leaving && lane) a.lane = lane;
      if (!leaving && campaign.trim()) a.campaign = campaign.trim();
      busy = true; draw();
      let r; try { r = await send(a); } catch (x) { r = {ok: false, line: (x && x.message) || 'No answer came back.'}; }
      busy = false;
      if (!r.ok) return fail('Not saved. ' + r.line);
      sent = r.line;
    }
    draw();
  };
  el.oninput = e => { const x = e.target; if (x.matches('[data-note]')) note = x.value; else if (x.matches('[data-lane]')) lane = x.value; else if (x.matches('[data-campaign]')) campaign = x.value; };
  draw();
  return {close: () => { const was = open; open = ''; say = ''; draw(); return !!was; }};
}
return {mount, body};
})();
`
