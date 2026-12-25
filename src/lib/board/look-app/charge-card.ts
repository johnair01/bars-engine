/**
 * @file The charge card, drawn for both pages (the card in Claude and the phone page): see charge.ts for its contract.
 * window.chargeCard.mount(el, view, {send}) draws it; card-stack.ts hands a charge view over to it.
 * @ui-bible ui-aesthetic-sheet003-controls-b
 * @ui-bible global-user-ui-bible-v0-1
 * @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001
 */
export const CHARGE_CARD_CSS = String.raw`
.ch{--w:min(360px,calc(100vw - 32px));width:var(--w);margin:0 auto;font:400 16px/1.4 "Atkinson Hyperlegible",system-ui,sans-serif;color:#f6ecdc}
.ch *{box-sizing:border-box}
.ch-card{border-radius:14px;padding:18px 16px 14px;background:#140e0b;box-shadow:inset 0 0 0 3px var(--fc),inset 0 0 0 6px #140e0b,inset 0 0 0 7px #6b5230,0 8px 16px rgba(0,0,0,.45)}
.ch h1{margin:0 0 4px;font:400 21px/1.2 Marcellus,Georgia,serif}
.ch p{margin:0 0 10px;font-size:14px;color:#c9b49a;overflow-wrap:anywhere}
.ch-about{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.ch-sides{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:6px}
.ch button{font:inherit;color:#f6ecdc;min-height:44px;border:1px solid #6b5230;border-radius:8px;background:#1d140f;cursor:pointer}
.ch button[aria-pressed="true"]{box-shadow:inset 0 0 0 2px #e6c98a;font-weight:700}
.ch-row{display:grid;grid-template-columns:104px 1fr 18px;align-items:center;gap:10px;min-height:48px}
.ch-row label{font-size:15px}
.ch-row output{text-align:right;font-variant-numeric:tabular-nums;color:#c9b49a}
.ch-row.on output{color:var(--el);font-weight:700}
.ch input[type=range]{--p:0%;-webkit-appearance:none;appearance:none;width:100%;height:44px;margin:0;background:transparent}
.ch input[type=range]::-webkit-slider-runnable-track{height:8px;border-radius:4px;background:linear-gradient(90deg,var(--el) var(--p),#4a3a2b var(--p))}
.ch input[type=range]::-moz-range-track{height:8px;border-radius:4px;background:linear-gradient(90deg,var(--el) var(--p),#4a3a2b var(--p))}
.ch input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:28px;height:28px;margin-top:-10px;border-radius:50%;background:var(--el);border:2px solid #f6ecdc}
.ch input[type=range]::-moz-range-thumb{width:24px;height:24px;border-radius:50%;background:var(--el);border:2px solid #f6ecdc}
.ch textarea{width:100%;min-height:96px;margin-top:8px;padding:8px;font:inherit;color:inherit;background:#0b0806;border:1px solid #6b5230;border-radius:8px}
.ch-foot{display:grid;gap:8px;margin-top:14px}
.ch button.go{background:#2a1d15;border-color:#e6c98a;box-shadow:inset 0 0 0 1px #e6c98a;font-weight:700;padding:8px 12px}
.ch button:focus-visible,.ch input:focus-visible,.ch textarea:focus-visible{outline:2px solid #e6c98a;outline-offset:2px}
.ch button:disabled{opacity:.6}
`

export const CHARGE_CARD_JS = String.raw`
window.chargeCard = (() => {
const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function mount(el, v, host){
  const at = {}; let side = 'satisfied', words = '', typing = false, busy = false, sent = '', say = '';
  const charges = () => v.charge.feelings.filter(f => at[f.name] > 0).map(f => ({feeling: f.name, strength: at[f.name]}));
  const said = () => charges().map(c => c.feeling + ' ' + c.strength).join(', ');
  const label = () => busy ? 'Saving…' : said() ? 'Save: ' + said() : 'Nothing moved';
  function draw(){
    if (v.answered || sent) {
      const line = sent || [v.answered.label || v.answered.choice, v.answered.steer].filter(Boolean).join(' — ');
      el.innerHTML = '<div class="ch"><div class="ch-card" role="status"><h1>' + (sent ? 'Saved' : 'Already answered') + '</h1><p>' + esc(line) + '</p></div></div>';
      return;
    }
    const tab = (id, t) => '<button type="button" data-side="' + id + '" aria-pressed="' + (side === id) + '">' + t + '</button>';
    const rows = v.charge.feelings.filter(f => f.side === side).map(f => { const n = at[f.name] || 0, id = 'ch-' + f.name;
      return '<div class="ch-row' + (n ? ' on' : '') + '" style="--el:' + esc(f.color) + '"><label for="' + id + '">' + esc(f.name) + '</label><input id="' + id + '" type="range" min="0" max="5" step="1" value="' + n + '" style="--p:' + n * 20 + '%" data-feeling="' + esc(f.name) + '"><output for="' + id + '">' + n + '</output></div>'; }).join('');
    el.innerHTML = '<div class="ch"><div class="ch-card"><h1>What did you feel?</h1><p class="ch-about">' + esc(v.ask) + '</p>'
      + (v.charge.mine ? '<p>' + esc(v.charge.mine) + '</p>' : '')
      + '<div class="ch-sides" role="group" aria-label="Which feelings">' + tab('satisfied', 'Satisfied') + tab('dissatisfied', 'Not satisfied') + '</div>' + rows
      + (typing ? '<textarea data-words maxlength="2000" aria-label="Your own words">' + esc(words) + '</textarea>' : '') + '</div>'
      + '<div class="ch-foot"><button type="button" class="go" data-save' + (busy ? ' disabled' : '') + '>' + esc(label()) + '</button>'
      + (typing ? '' : '<button type="button" data-type>Add my own words</button>')
      + '<p role="alert">' + esc(say) + '</p></div></div>';
  }
  el.oninput = e => { const x = e.target;
    if (x.dataset.words !== undefined) { words = x.value; return; }
    if (!x.dataset.feeling) return;
    at[x.dataset.feeling] = Number(x.value);
    x.style.setProperty('--p', x.value * 20 + '%');
    // Only the number and the button change, so the drag is never interrupted.
    const row = x.closest('.ch-row'); row.classList.toggle('on', Number(x.value) > 0); row.querySelector('output').textContent = x.value;
    el.querySelector('[data-save]').textContent = label();
  };
  el.onclick = async e => {
    const t = e.target.closest('button'); if (!t || busy) return;
    if (t.dataset.side) { side = t.dataset.side; draw(); el.querySelector('[data-side="' + side + '"]').focus(); return; }
    if (t.dataset.type !== undefined) { typing = true; draw(); el.querySelector('[data-words]').focus(); return; }
    if (t.dataset.save === undefined) return;
    busy = true; say = ''; draw();
    const line = said() || 'Nothing moved';
    let r; try { r = await host.send({move: 'charge', charges: charges(), ...(words.trim() ? {own_words: words.trim()} : {})}); } catch (x) { r = {ok: false, line: (x && x.message) || 'No answer came back.'}; }
    busy = false;
    if (r.ok) sent = line; else say = 'Not saved. ' + r.line;
    draw();
  };
  draw();
  return {back: () => false};
}
return {mount};
})();
`
