import { LANE_CHOICES, PLAY_QUESTIONS } from './card-play'
import { CHARGE_CARD_CSS, CHARGE_CARD_JS } from './charge-card'
import { AESTHETIC_CARD_CSS, AESTHETIC_CARD_JS } from './aesthetic-card'

/**
 * One board card, drawn as a small stack of playing cards, for both pages that show one: the card in Claude
 * (card-html.ts) and the phone page (link.ts).
 *
 * Every card in the stack is 5:7 and never grows (council/aesthetic-contract.md rule 4; Wendell, 2026-12-24: "It can be
 * a stack of cards inside a card if we want all that information but they can't be played because they don't hold the
 * playing card dimensions"). The page measures what fits, and deals what does not onto the next card. Nothing is cut
 * off and nothing scrolls inside a card, apart from the box he types in.
 *
 * It draws whatever moves the view holds (card-moves.ts) and asks each one's questions as choices to tap, one question
 * to a card, read from the Pydantic models' JSON Schema (card-play.ts). So a new move needs no code here. His own words
 * are the last resort (Wendell, 2026-12-24): closed on the last card, and never needed to play it.
 *
 * window.cardMoves.mount(el, view, {send, open}) draws the stack into `el`. `send(play)` gets the typed play and answers
 * {ok, line}; `open(url)` opens a link where the page cannot. The server checks the play and writes the saved document.
 *
 * Aesthetic contract rule 8 (three wax seals) is changed here by his answer B on card-logic-seals-q-1. Each button is
 * still a wax seal in the card's colour, stamped with the glyph of its basic move.
 */
export const CARD_STACK_CSS = CHARGE_CARD_CSS + AESTHETIC_CARD_CSS + String.raw`
.cs{--w:min(360px,calc(100vw - 32px));width:var(--w);margin:0 auto;font:400 16px/1.4 "Atkinson Hyperlegible",system-ui,sans-serif;color:#f6ecdc}
.cs *{box-sizing:border-box}
.cs button,.cs select,.cs input,.cs textarea{font:inherit;color:inherit}
.cs-pile{position:relative;width:var(--w);height:calc(var(--w)*1.4);margin-bottom:16px}
.cs-edge,.cs-card{position:absolute;inset:0;width:100%;height:100%;border-radius:14px;background:radial-gradient(120% 70% at 50% 0%,#2a1d15 0%,#140e0b 62%),#140e0b;
  box-shadow:inset 0 0 0 3px var(--fc),inset 0 0 0 6px #140e0b,inset 0 0 0 7px #6b5230,0 8px 16px rgba(0,0,0,.45)}
.cs-edge:nth-child(1){transform:translate(3px,12px) rotate(1.1deg)}
.cs-edge:nth-child(2){transform:translate(-2px,7px) rotate(-.8deg)}
.cs-card{display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:8px;padding:16px 18px 12px;overflow:hidden;outline:0}
.cs-card.on{animation:csOn .28s cubic-bezier(.16,1,.3,1)}
.cs-card.back{animation-name:csBack}
@keyframes csOn{from{transform:translate(8px,6px) rotate(1deg)}}
@keyframes csBack{from{transform:translate(-8px,6px) rotate(-1deg)}}
.cs-top{display:flex;align-items:center;gap:10px;min-height:30px;font-size:14px;line-height:1.2;color:#c9b49a}
.cs-top .cs-idx{flex:none;display:grid;justify-items:center;gap:2px;font:400 17px/1 Marcellus,Georgia,serif;color:#e6c98a}
.cs-idx i{width:12px;height:12px;border-radius:50%;background:radial-gradient(circle at 36% 30%,color-mix(in oklab,var(--fc) 55%,#fff),var(--fc) 40%,color-mix(in oklab,var(--fc) 45%,#000))}
.cs-top h2{flex:1;margin:0;font:400 19px/1.15 Marcellus,Georgia,serif;color:#f6ecdc}
.cs-top p{flex:1;margin:0}
.cs-top span:last-child{flex:none;font-variant-numeric:tabular-nums}
.cs-body{min-height:0;overflow:hidden;display:flex;flex-direction:column}
.cs-body>*{flex:none}
.cs-body p{margin:0 0 10px;overflow-wrap:anywhere}
.cs-art{display:block;width:100%;height:calc(var(--w)*.58);margin:0 0 10px;padding:0;border:0;border-radius:8px;overflow:hidden;background:#0b0806;box-shadow:inset 0 0 0 1px #6b5230;cursor:zoom-in}
.cs-art img{display:block;width:100%;height:100%;object-fit:contain}
.cs-art.glyph{display:grid;place-items:center;cursor:default;height:calc(var(--w)*.4);color:#e6c98a;background:radial-gradient(circle at 50% 40%,color-mix(in oklab,var(--fc) 45%,#140e0b),#0b0806 75%)}
.cs-art.glyph svg{width:64px;height:64px;stroke-width:1.3}
.cs-body .cs-art.whole{flex:1;height:auto;min-height:0;margin:0;cursor:zoom-out}
.cs-body h1{margin:0 0 8px;font:400 22px/1.18 Marcellus,Georgia,serif;text-wrap:balance;overflow-wrap:anywhere}
.cs-foot{display:flex;gap:8px;align-items:center;justify-content:space-between;min-height:46px}
.cs-b{display:inline-flex;align-items:center;justify-content:center;min-height:44px;min-width:44px;padding:0 10px;border:0;border-radius:22px;background:none;color:#f6ecdc;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.cs .cs-b.go{padding:0 20px;background:#e6c98a;color:#140e0b;font-weight:700;text-decoration:none}
.cs .cs-b.go:hover{background:#f2dba6}
.cs-b.wide{flex:1}
.cs-way,.cs-tag{display:block;width:100%;min-height:44px;margin:0 0 8px;padding:9px 12px;border:1px solid #7d654a;border-radius:10px;background:#241912;text-align:left;line-height:1.3;cursor:pointer}
.cs-way small{display:block;margin-top:3px;font-size:14px;color:#c9b49a}
.cs-way em{font-style:normal;color:#e6c98a}
@media (hover:hover){.cs-way:hover,.cs-tag:hover{background:#33241a}}
.cs-way[aria-pressed=true],.cs-tag[aria-pressed=true]{border-color:#e6c98a;background:#4a3420;box-shadow:inset 0 0 0 1px #e6c98a}
.cs-tags{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 10px}
.cs-tags .cs-tag{margin:0;padding:6px 10px}
.cs-mv{display:grid;grid-template-columns:46px 1fr;gap:12px;align-items:center;width:100%;min-height:58px;margin:0 0 6px;padding:4px 8px 4px 0;border:0;border-radius:29px;background:none;text-align:left;cursor:pointer}
.cs-seal{display:grid;place-items:center;width:44px;height:44px;justify-self:center;border-radius:50%;color:#fff8ea;
  background:radial-gradient(circle at 36% 30%,color-mix(in oklab,var(--fc) 70%,#fff),color-mix(in oklab,var(--fc) 82%,#000) 38%,color-mix(in oklab,var(--fc) 45%,#000));
  box-shadow:0 2px 3px rgba(0,0,0,.5),inset 0 -3px 5px rgba(0,0,0,.35),0 0 0 2px color-mix(in oklab,var(--fc) 55%,#000)}
.cs-seal svg{width:22px;height:22px}
.cs-mv b{display:block;line-height:1.2}
.cs-mv small{display:block;margin-top:2px;font-size:14px;line-height:1.25;color:#c9b49a}
.cs-mv:hover{background:#2b1e16}
.cs-ans{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 6px;padding:2px 2px 2px 12px;border-radius:10px;background:#2b1e16;line-height:1.25}
.cs-ans span{min-width:0;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.cs-body .cs-say{flex:1 1 90px;min-height:70px;display:flex;flex-direction:column;font-weight:700}
.cs-say textarea{flex:1;min-height:0;width:100%;margin:6px 0 10px;padding:8px 11px;border:1px solid #7d654a;border-radius:10px;background:#0b0806;font:400 21px/1.25 Caveat,"Segoe Print",cursive;resize:none;caret-color:#e6c98a}
.cs-say textarea::placeholder{font:400 15px/1.4 "Atkinson Hyperlegible",system-ui,sans-serif;color:#a8937a}
.cs-body .cs-tags:has(+.cs-tags){margin-bottom:8px}
.cs-tag small{display:block;font-size:14px;color:#c9b49a}
.cs-day{width:100%;min-height:52px;padding:8px 12px;border:1px solid #7d654a;border-radius:10px;background:#0b0806;font-size:18px}
.cs-b.cs-last{align-self:flex-start;padding:0 4px;font-size:15px;color:#c9b49a}
.cs-slots{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px}
.cs-slots label{font-size:14px;color:#c9b49a}
.cs-slots select{display:block;width:100%;min-height:44px;margin-top:3px;padding:8px 10px;border:1px solid #7d654a;border-radius:10px;background:#0b0806;color:#f6ecdc;font-size:16px}
.cs-note{min-height:22px;margin:0 2px;font-weight:700}
.cs-note.bad{color:#ffb38a}
.cs-done{flex:1;display:grid;align-content:center;justify-items:center;gap:14px;text-align:center}
.cs-done .cs-seal{width:92px;height:92px}
.cs-done .cs-seal svg{width:46px;height:46px}
.cs-done p{margin:0}
.cs-ruler{visibility:hidden;pointer-events:none}
.cs :focus-visible{outline:3px solid #ffd76a;outline-offset:2px}
.cs-body :focus-visible{outline-offset:-3px}
.cs-card:focus-visible{outline:0}
.cs ::selection{background:#e6c98a;color:#140e0b}
.cs :disabled{opacity:.6;cursor:progress}
.cs-grid{display:grid;grid-template-columns:1.32fr 1fr 1.12fr;gap:6px;margin-bottom:8px}
.cs-grid:not(.head){min-height:44px}
.cs-grid.head{margin-bottom:4px;font-size:14px;color:#c9b49a;text-align:center}
.cs-cell{min-height:48px;padding:2px 0 4px;border:1px solid #7d654a;border-bottom:3px solid var(--el);border-radius:10px;background:#241912;cursor:pointer;font-size:15px;text-align:center}
.cs-cell[aria-pressed=true]{border-color:#e6c98a;background:#4a3420;box-shadow:inset 0 0 0 1px #e6c98a}
@media (hover:hover){.cs-cell:hover{background:#33241a}}
@media (max-width:360px){.cs-grid{grid-template-columns:97fr 64fr 83fr;gap:4px;margin-bottom:5px}.cs-grid.head,.cs-cell{font-size:14px}.cs-cell{min-height:44px}.cs-ans{margin-bottom:4px;padding-top:0;padding-bottom:0}.cs-slots select{margin-top:1px;padding:6px 8px}}
@media (prefers-reduced-motion:reduce){.cs-card.on{animation:none}}
`

export const CARD_STACK_JS = `const PLAY=${JSON.stringify(PLAY_QUESTIONS)},LANES=${JSON.stringify(LANE_CHOICES)};` + CHARGE_CARD_JS + AESTHETIC_CARD_JS + String.raw`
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
const EXIT = {
  compost: svg('<path d="M4 8h16"/><path d="M6 8l1 12h10l1-12"/><path d="M12 17v-5"/><path d="M12 13c-2 0-3-1-3-3 2 0 3 1 3 3z"/>'),
  'not-now': svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  fold: svg('<path d="M4 5h10v14H4z"/><path d="M14 8l6 2-3 10-5-1"/>'),
};
const FOLD = {id: 'fold', move: null, label: 'Fold into another look', object: 'keep that one, compost this extra'};
const all = v => v.front.concat(v.more, v.exits);

const CHECK = svg('<path d="M5 13l4 4L19 7"/>');

/**
 * Deal text onto cards. fits(text, n) says whether the text fits card n of the run. It breaks after a sentence, and
 * inside one only when that sentence is longer than a whole card. Every word lands on exactly one card, in order.
 */
function split(text, fits){
  const out = [], words = s => s.split(/\s+/).filter(Boolean);
  let left = words(text);
  while (left.length) {
    const n = out.length;
    let lo = 0, hi = left.length;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(left.slice(0, mid).join(' '), n)) lo = mid; else hi = mid - 1; }
    let cut = lo;
    if (lo < left.length) {
      while (cut > 0 && !/[.!?:]["')\]]?$/.test(left[cut - 1])) cut--;
      if (!cut && n) cut = Math.max(lo, 1);
    }
    out.push(left.slice(0, cut).join(' '));
    left = left.slice(cut);
  }
  return out;
}

function mount(el, v, host){
  if (v.aesthetic) return window.aestheticCard.mount(el, v, host);
  // A charge card has its own contract (charge.ts) and takes none of the card moves.
  if (v.charge) return window.chargeCard.mount(el, v, host);
  const send = host.send;
  let sheets = [], extra = [], down = [], into = [], foldTo = '', at = 0, busy = false, say = '', bad = false, sent = '', dir = '';
  // Where he is inside the pile: the step, the question asked and the page of it. past holds the way back.
  let here = {step: '', q: 0, page: 0}, past = [];
  let open = '', picks = {}, lane = '', campaign = v.campaign, words = '', editing = false;
  const glyph = (BASIC[v.basicMove] || BASIC.openUp)[1];

  // ── What a move asks: the questions come from the schema (card-play.ts), their values from it or from this card.
  const from = q => q.source ? v.held[q.source] : q.choices;
  const takesWay = id => PLAY[id].some(q => q.source === 'ways');
  const asks = () => PLAY[open].filter(q => (!q.source || from(q).length) && (!q.when || Object.keys(q.when).every(k => picks[k] === q.when[k])));
  const has = q => q.kind === 'many' ? !!(picks[q.name] || []).length : !!picks[q.name];
  const needed = q => q.when || !q.optional;
  const told = q => q.kind === 'day' ? picks[q.name] : (q.lead ? q.lead + ' ' : '') + [].concat(picks[q.name]).map(c => (from(q).find(o => o.v === c) || {}).label || c).map(t => q.lead ? t.toLowerCase() : t).join(', ');
  // What an earlier answer leaves open: a state the first one cannot lead to is not offered.
  const legal = (q, x) => Object.keys(q.legal || {}).every(k => !picks[k] || (q.legal[k][picks[k]] || []).includes(x));
  const top1 = q => q.source === 'ways' ? v.max : 99;
  // On a card that asks him to choose or judge, the recommended way is picked for him to see and change. "Yes" on a
  // card that asks for an act only he can do picks nothing, since the recommended way there says he did it.
  const start = m => m.id !== 'compost' && m.id !== 'not-now' && takesWay(m.id) && (m.id !== 'yes' || v.cardKind === 'judge' || v.cardKind === 'decide') && v.recommended ? {ways: [v.recommended]} : {};

  const top = (title, count) => '<div class="cs-top"><span class="cs-idx" aria-hidden="true">' + esc(v.faceName[0]) + '<i></i></span>' + (title ? '<h2>' + esc(title) + '</h2>' : '<p>' + esc(v.deck) + ', held by the ' + esc(v.faceName) + '</p>') + '<span>' + esc(count || '') + '</span></div>';
  const btn = (d, t, cls) => '<button type="button" class="cs-b' + (cls ? ' ' + cls : '') + '" ' + d + (busy ? ' disabled' : '') + '>' + t + '</button>';
  const seal = m => '<button type="button" class="cs-mv" data-mv="' + m.id + '"><i class="cs-seal" aria-hidden="true">' + (m.move ? BASIC[m.move][1] : EXIT[m.id]) + '</i><span><b>' + esc(m.label) + '</b><small>' + (m.move ? BASIC[m.move][0] + ': ' + esc(m.object) : esc(m.object[0].toUpperCase() + m.object.slice(1))) + '</small></span></button>';
  const way = o => '<button type="button" class="cs-way" data-way="' + esc(o.v) + '" aria-pressed="false">' + esc(o.label) + (o.recommended ? ' <em>(recommended)</em>' : '') + (o.detail ? '<small>' + esc(o.detail) + '</small>' : '') + '</button>';

  // The ruler is a card nobody sees, the same size as the ones he holds. What overflows it goes on the next card.
  let ruler;
  const fits = (html, title) => { ruler.innerHTML = '<div class="cs-pile"><div class="cs-card">' + top(title, '9 of 9') + '<div class="cs-body">' + html + '</div><div class="cs-foot"></div></div></div>'; const b = ruler.querySelector('.cs-body'); return b.scrollHeight <= b.clientHeight + 1; };
  function measured(f){ ruler = document.createElement('div'); ruler.className = 'cs-ruler'; ruler.setAttribute('aria-hidden', 'true'); ruler.style.cssText = 'position:absolute;left:0;top:0;height:0;overflow:hidden'; (el.querySelector('.cs') || el).appendChild(ruler); const r = f(); ruler.remove(); return r; }
  /** Deal a list of whole pieces (seals, ways, choices) onto as few cards as hold them. */
  function pack(title, list, lead){
    const out = []; let cur = [];
    for (const h of list) { if (cur.length && !fits((out.length ? '' : lead || '') + cur.concat(h).join(''), title)) { out.push(cur); cur = []; } cur.push(h); }
    if (cur.length) out.push(cur);
    return out.map((c, i) => ({title, html: (i ? '' : lead || '') + c.join('')}));
  }

  // A card that asks for an act only he can do offers no accept: the recommended way there says he did it.
  const answers = () => v.options.length > 0 && (v.cardKind === 'decide' || v.cardKind === 'judge');
  const accepts = () => answers() && v.options.some(o => o.v === v.recommended);
  const recommendedFirst = () => [...v.options].sort((a, b) => Number(b.recommended) - Number(a.recommended));

  function deal(){ measured(() => {
    const p = t => t ? '<p>' + esc(t) + '</p>' : '';
    const art = v.still ? '<button type="button" class="cs-art" data-pic aria-label="See the picture larger"><img src="' + esc(v.still) + '" alt="' + esc(v.title || 'The picture on this card') + '"></button>' : '<div class="cs-art glyph" aria-hidden="true">' + glyph + '</div>';
    const h1 = v.title ? '<h1>' + esc(v.title) + '</h1>' : '';
    const Q = 'The question', W = 'Why it needs you';
    const ask = split(v.ask, (t, n) => fits(n ? p(t) : art + h1 + p(t), n ? Q : ''));
    if (!ask.length) ask.push('');
    sheets = ask.map((t, i) => i ? {title: Q, html: p(t)} : {title: '', front: true, html: art + h1 + p(t)});
    // Two reasons are two paragraphs of one run.
    let run = '';
    for (const para of [v.why, v.whyYou].filter(Boolean)) {
      const parts = split(para, (t, n) => fits((n ? '' : run) + p(t), W));
      parts.forEach((t, i) => { if (i) { if (run) sheets.push({title: W, html: run}); run = ''; } run += p(t); });
    }
    if (run) sheets.push({title: W, html: run});
    if (!v.answered) {
      // His answers come before the moves on every card that has them, the recommended one first (Wendell, 2026-12-25:
      // "the accept the option was hidden too deep in show up").
      if (answers()) sheets.push(...pack(v.max > 1 ? 'Pick up to ' + v.max : 'Pick one', recommendedFirst().map(way)).map(s => ({...s, ways: true})));
      sheets.push(...pack('Play a move', v.front.map(seal)).map(s => ({...s, moves: true})));
      // The moves he seldom asks for, and the ways out, are stacks of their own, so the one he holds stays short.
      extra = []; for (const k of Object.keys(BASIC)) { const g = v.more.filter(m => m.move === k); if (g.length) extra.push(...pack(BASIC[k][0], g.map(seal))); }
      const folds = host.fold ? v.foldInto || [] : [];
      down = pack('Put it down', v.exits.concat(folds.length ? FOLD : []).map(seal));
      into = folds.length ? pack('Keep which look?', folds.map(c => '<button type="button" class="cs-way" data-into="' + esc(c.id) + '" aria-pressed="false">' + esc(c.title) + '</button>')) : [];
    } else sheets.push({title: 'Your answer', html: sentHtml('Already answered' + (v.answered.savedAt ? ' ' + v.answered.savedAt.slice(0, 10) : ''), [v.answered.label || v.answered.choice, v.answered.steer].filter(Boolean).join(' — ')), answer: true});
    at = Math.min(at, sheets.length - 1);
  }); }
  const clip = t => t.length > 420 ? t.slice(0, 420).replace(/\s+\S*$/, '') + '…' : t;
  const sentHtml = (h, line) => '<div class="cs-done"><i class="cs-seal" aria-hidden="true">' + CHECK + '</i><h1>' + esc(h) + '</h1><p>' + esc(clip(line)) + '</p></div>';

  /** The cards one question takes: a pair of short choices shares a row, a longer one has its own. */
  function askSheets(q){
    if (q.kind === 'day') return [{title: q.ask, html: '<input class="cs-day" type="date" data-day aria-label="' + esc(q.ask) + '" value="' + esc(picks[q.name] || '') + '">'}];
    const on = o => [].concat(picks[q.name] || []).includes(o.v), list = from(q);
    const one = (o, cls) => '<button type="button" class="' + cls + '" data-pick="' + esc(o.v) + '" aria-pressed="' + on(o) + '">' + esc(o.label) + '</button>';
    if (q.grid) {
      const n = q.grid.length, cell = o => legal(q, o.v) ? one(o, 'cs-cell').replace(' data-pick', ' style="--el:' + esc(o.tint || 'currentColor') + '" data-pick') : '<span></span>';
      const used = i => list.some((o, k) => k % n === i && legal(q, o.v)), rows = ['<div class="cs-grid head">' + q.grid.map((h, i) => '<span>' + (used(i) ? esc(h) : '') + '</span>').join('') + '</div>'];
      for (let i = 0; i < list.length; i += n) rows.push('<div class="cs-grid">' + list.slice(i, i + n).map(cell).join('') + '</div>');
      return [{title: q.ask, html: rows.join('')}];
    }
    const short = list.every(o => o.label.length <= 15), rows = [];
    if (short) for (let i = 0; i < list.length; i += 2) rows.push('<div class="cs-tags">' + list.slice(i, i + 2).map(o => one(o, 'cs-tag')).join('') + '</div>');
    else rows.push(...list.map(o => one(o, 'cs-way')));
    return measured(() => pack(q.ask, rows));
  }

  const moveOf = id => all(v).find(m => m.id === id);
  /** The card on top now: {title, count, body, foot, behind}. */
  function face(){
    if (sent) return {title: 'Played', body: sentHtml('Sent', sent), foot: '', behind: 0};
    const m = moveOf(open), back = btn('data-back', 'Back');
    if (here.step === 'pic') return {title: v.title || 'The picture', body: '<button type="button" class="cs-art whole" data-back aria-label="Back to the card"><img src="' + esc(v.still) + '" alt=""></button>', foot: back + (v.href ? link('Open it') : ''), behind: 2};
    if (here.step === 'ask') {
      const list = asks(), q = list[here.q], s = askSheets(q), p = s[here.page] || s[0], many = q.kind === 'many' && top1(q) > 1;
      return {title: p.title, count: s.length > 1 ? (here.page + 1) + ' of ' + s.length : '', body: p.html,
        foot: back + (here.page < s.length - 1 ? btn('data-page', 'More choices') : '')
          + (many || q.kind === 'day' ? btn('data-use', q.kind === 'day' ? 'Use this day' : 'Use these', 'go') : '') + (needed(q) || has(q) ? '' : btn('data-skip', 'Skip')),
        behind: 2};
    }
    if (here.step === 'words') return {title: 'Your own words', body: '<label class="cs-say">Only if the choices missed something<textarea data-words maxlength="2000">' + esc(words) + '</textarea></label>', foot: back + btn('data-kept', words.trim() ? 'Keep them' : 'Leave it empty', 'go'), behind: 2};
    if (here.step === 'play') {
      const row = (t, d, b, name) => '<div class="cs-ans"><span>' + esc(t) + '</span>' + btn(d + ' aria-label="' + esc(b + ': ' + name) + '"', b) + '</div>';
      let h = asks().map((q, i) => has(q) ? row(told(q), 'data-edit="' + i + '"', 'Change', q.ask) : needed(q) ? row(q.ask, 'data-edit="' + i + '"', 'Pick', q.ask) : '').join('');
      const sel = (name, k, cur, none, list) => '<label>' + name + '<select data-' + k + '><option value="">' + none + '</option>' + list.map(l => '<option value="' + esc(l.v) + '"' + (cur === l.v ? ' selected' : '') + '>' + esc(l.label) + '</option>').join('') + '</select></label>';
      if (m.move) {
        const lanes = PLAY[open].some(q => q.name === 'lane') ? '' : sel('Goes to', 'lane', lane, 'Usual lane', LANES), camps = v.campaign ? '<p>Campaign: ' + esc(v.campaign) + '</p>' : open === 'seed-campaign' ? '' : takesWay(open) ? '<p>No campaign found</p>' : btn('data-seed', 'No campaign found: seed one');
        if (lanes || camps) h += '<div class="cs-slots">' + lanes + camps + '</div>';
      }
      // His own words are the last resort: closed until he opens them, and never needed.
      h += words.trim() ? row('“' + words.trim() + '”', 'data-words-open', 'Change', 'your own words') : btn('data-words-open', 'Add my own words', 'cs-last');
      return {title: m.label, body: h, foot: back + btn('data-send', busy ? 'Saving…' : 'Play this card', 'go wide'), behind: 2};
    }
    if (here.step === 'fold') { const s = into[here.page]; return {title: s.title, count: into.length > 1 ? (here.page + 1) + ' of ' + into.length : '', body: s.html.replace('data-into="' + esc(foldTo) + '" aria-pressed="false"', () => 'data-into="' + esc(foldTo) + '" aria-pressed="true"'), foot: back + (here.page < into.length - 1 ? btn('data-page', 'Next') : '') + btn('data-fold', busy ? 'Saving…' : 'Fold into this', 'go'), behind: 2}; }
    if (here.step === 'more' || here.step === 'leave') { const l = here.step === 'more' ? extra : down, s = l[here.page]; return {title: s.title, count: l.length > 1 ? (here.page + 1) + ' of ' + l.length : '', body: s.html, foot: back + (here.page < l.length - 1 ? btn('data-page', 'Next') : ''), behind: Math.min(2, l.length - here.page)}; }
    const s = sheets[at], last = at === sheets.length - 1;
    const first = s.front ? (v.href ? link('Open it') : '<span></span>') : back;
    return {title: s.title, count: (at + 1) + ' of ' + sheets.length, body: s.html,
      foot: first + (last ? '' : btn('data-next', 'Next')) + (v.answered ? '' : s.front && accepts() ? btn('data-accept', 'Accept', 'go') : s.moves && last ? btn('data-side="more"', 'More moves') + btn('data-side="leave"', 'Put it down') : s.ways ? btn('data-moves', 'Other moves') : btn('data-play', 'Play it', 'go')),
      behind: Math.min(2, sheets.length - 1 - at)};
  }
  const link = t => '<a class="cs-b" data-open href="' + esc(v.href) + '" target="_blank" rel="noopener">' + t + '</a>';

  function draw(){
    const f = face();
    el.innerHTML = '<div class="cs"><div class="cs-pile">' + '<i class="cs-edge" aria-hidden="true"></i>'.repeat(f.behind)
      + '<article class="cs-card' + (dir ? ' on ' + dir : '') + '" tabindex="-1" aria-label="' + esc((f.title || v.title || v.ask) + (f.count ? ', card ' + f.count : '')) + '">' + top(f.title, f.count) + '<div class="cs-body">' + f.body + '</div><div class="cs-foot">' + f.foot + '</div></article></div>'
      + '<p class="cs-note' + (bad ? ' bad' : '') + '" role="status" aria-live="polite">' + esc(say) + '</p></div>';
    if (dir) el.querySelector('.cs-card').focus({preventScroll: true});
    dir = '';
  }
  const go = (step, q, page) => { past.push(here); here = {step, q: q || 0, page: page || 0}; dir = 'fwd'; };
  const undo = () => { here = past.pop(); editing = false; dir = 'back'; };
  const fail = t => { bad = true; say = t; draw(); };
  const turn = n => { const to = at + n; if (to < 0 || to >= sheets.length) return false; at = to; dir = n > 0 ? 'fwd' : 'back'; return true; };
  const pages = () => here.step === 'ask' ? askSheets(asks()[here.q]).length : here.step === 'more' ? extra.length : here.step === 'leave' ? down.length : here.step === 'fold' ? into.length : 1;
  const ahead = () => { if (!here.step) return turn(1); if (here.page >= pages() - 1) return false; go(here.step, here.q, here.page + 1); return true; };
  const back = () => { if (busy || sent) return false; if (past.length) { undo(); return true; } return turn(-1); };
  /** Open a move at its first question, or at its last card when the card has picked for him. */
  function begin(id, given){ open = id; picks = given; editing = false; next(-1); }
  /** The next question with no answer, else the card he plays. A changed answer goes straight back to that card. */
  function next(i){
    const list = asks(), left = list.findIndex((q, n) => !has(q) && (editing ? needed(q) : n > i));
    if (left >= 0) return go('ask', left);
    if (editing) { while (here.step !== 'play') undo(); dir = 'fwd'; } else go('play');
  }
  function pick(q, value){
    if (q.kind === 'many' && top1(q) > 1) {
      const was = picks[q.name] || [], alone = value === 'nothing';
      picks[q.name] = was.includes(value) ? was.filter(x => x !== value) : (alone ? [] : was.filter(x => x !== 'nothing')).concat(value).slice(-top1(q));
      return;
    }
    picks[q.name] = q.kind === 'many' ? [value] : value;
    for (const o of PLAY[open]) if (o.when && !Object.keys(o.when).every(k => picks[k] === o.when[k])) delete picks[o.name];
    for (const o of PLAY[open]) if (o.legal && picks[o.name] && !legal(o, picks[o.name])) delete picks[o.name];
    next(here.q);
  }
  el.onclick = async e => {
    const t = e.target.closest('button,a'); if (!t || busy) return;
    const d = t.dataset; bad = false; say = '';
    if (d.open !== undefined) { if (host.open) { e.preventDefault(); host.open(v.href); } return; }
    const q = here.step === 'ask' ? asks()[here.q] : null;
    if (d.back !== undefined) back();
    else if (d.next !== undefined) turn(1);
    else if (d.seed !== undefined) begin('seed-campaign', {});
    else if (d.accept !== undefined) begin('yes', {ways: [v.recommended]});
    else if (d.play !== undefined) { at = sheets.findIndex(s => answers() ? s.ways : s.moves); dir = 'fwd'; }
    else if (d.moves !== undefined) { at = sheets.findIndex(s => s.moves); dir = 'fwd'; }
    else if (d.side) go(d.side);
    else if (d.page !== undefined) go(here.step, here.q, here.page + 1);
    else if (d.pic !== undefined) go('pic');
    else if (d.mv === 'fold') go('fold');
    else if (d.into) foldTo = foldTo === d.into ? '' : d.into;
    else if (d.fold !== undefined) {
      if (!foldTo) return fail('Tap the look to keep first.');
      busy = true; draw();
      let r; try { r = await host.fold(foldTo); } catch (x) { r = {ok: false, line: (x && x.message) || 'No answer came back.'}; }
      busy = false;
      if (!r.ok) return fail('Not folded. ' + r.line);
      sent = r.line; dir = 'fwd';
    }
    else if (d.mv) begin(d.mv, start(moveOf(d.mv)));
    else if (d.way) begin('yes', {ways: [d.way]});
    else if (d.pick !== undefined) pick(q, d.pick);
    else if (d.skip !== undefined) next(here.q);
    else if (d.use !== undefined) { if (!has(q)) return fail(q.kind === 'day' ? 'Pick a day first.' : 'Pick at least one first.'); next(here.q); }
    else if (d.edit) { go('ask', Number(d.edit)); editing = true; }
    else if (d.wordsOpen !== undefined) go('words');
    else if (d.kept !== undefined) undo();
    else if (d.send !== undefined) {
      if (asks().some(x => needed(x) && !has(x))) return fail('Pick your answer first.');
      const play = {move: open, ...picks}, m = moveOf(open);
      if (m.move && lane && !play.lane) play.lane = lane;
      if (m.move && campaign) play.campaign = campaign;
      if (words.trim()) play.own_words = words.trim();
      busy = true; draw();
      let r; try { r = await send(play); } catch (x) { r = {ok: false, line: (x && x.message) || 'No answer came back.'}; }
      busy = false;
      if (!r.ok) return fail('Not saved. ' + r.line);
      sent = r.line; dir = 'fwd';
    }
    draw();
  };
  el.oninput = e => { const x = e.target;
    if (x.matches('[data-words]')) { words = x.value; el.querySelector('[data-kept]').textContent = words.trim() ? 'Keep them' : 'Leave it empty'; }
    else if (x.matches('[data-lane]')) lane = x.value; 
    else if (x.matches('[data-day]')) picks[asks()[here.q].name] = x.value; };
  // A swipe turns the card, as the buttons do.
  let x0 = null, y0 = 0;
  const typing = t => t.closest && t.closest('textarea,input,select');
  el.ontouchstart = e => { x0 = e.touches.length === 1 && !typing(e.target) ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; };
  el.ontouchend = e => {
    if (x0 === null || busy || sent) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
    if (Math.abs(dx) < 48 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    if (dx > 0 ? back() : ahead()) { say = ''; bad = false; draw(); }
  };
  el.onkeydown = e => { if (typing(e.target) || busy) return; if (e.key === 'ArrowRight' ? ahead() : e.key === 'ArrowLeft' && back()) { say = ''; draw(); } };
  const redeal = () => { if (!el.isConnected || busy) return; const a = document.activeElement; if (a && el.contains(a) && typing(a)) return; deal(); if (here.page >= pages()) here = {...here, page: 0}; draw(); };
  el.innerHTML = '<div class="cs"></div>';
  deal(); draw();
  // The reading face loads after the first deal and sets wider or narrower, so the cards are dealt again once it is in.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(redeal);
  let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; redeal(); } });
  return {close: () => { const was = !!here.step; if (was) { back(); draw(); } return was; }};
}
return {mount, split};
})();
`

