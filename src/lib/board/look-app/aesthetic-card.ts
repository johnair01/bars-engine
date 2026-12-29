/**
 * Owner's visual feedback card. The farm is the subject and stays in view.
 * The press is one typed play saved by the existing look answer authority.
 * Felt charge is a report; this component never calls an award endpoint.
 */
export const AESTHETIC_CARD_CSS = String.raw`
.af{--ui-bg:#140e0b;--ui-panel:#2b1e16;--ui-ink:#f6ecdc;position:fixed;inset:0;background:var(--ui-bg,#140e0b);color:var(--ui-ink,#f6ecdc);font:16px/1.35 var(--ui-body,"Atkinson Hyperlegible",system-ui,sans-serif)}
.af *{box-sizing:border-box}
.af-world{position:absolute;inset:0;width:100%;height:100%;border:0;background:#25372d}
.af-head{position:absolute;top:env(safe-area-inset-top);left:8px;right:8px;display:flex;gap:8px;align-items:center;justify-content:space-between}
.af-head a,.af-open{min-height:44px;padding:10px 12px;border:1px solid var(--ui-brass,#b8914a);border-radius:10px;background:var(--ui-panel,#2b1e16);color:var(--ui-ink,#f6ecdc);text-decoration:none;font:inherit;box-shadow:0 3px 12px #0008}
.af-open{position:absolute;bottom:calc(16px + env(safe-area-inset-bottom));right:16px;cursor:pointer}
.af-shade{position:absolute;inset:0;display:grid;place-items:center;padding:16px;background:#08090677}
.af-card{position:relative;width:min(360px,calc(100vw - 32px),calc((100dvh - 32px)*5/7));aspect-ratio:5/7;overflow:hidden;border-radius:14px;background:radial-gradient(120% 70% at 50% 0%,#2a1d15,var(--ui-bg,#140e0b) 70%);padding:12px 14px;color:var(--ui-ink,#f6ecdc);box-shadow:inset 0 0 0 3px var(--ui-brass,#b8914a),inset 0 0 0 6px var(--ui-bg,#140e0b),inset 0 0 0 7px var(--ui-brass-lo,#5e4520),0 12px 35px #000b}
.af-card::before,.af-card::after{content:"✦";position:absolute;bottom:7px;color:var(--ui-brass,#b8914a);font-size:11px}.af-card::before{left:9px}.af-card::after{right:9px}
.af-index{position:absolute;top:9px;right:14px;width:22px;height:22px;display:grid;place-items:center;border-radius:50%;background:var(--ui-brass,#b8914a);color:var(--ui-bg,#140e0b);font:14px/1 var(--ui-display,Marcellus,serif)}
.af-card h1{font:22px/1.1 var(--ui-display,Marcellus,Georgia,serif);margin:2px 24px 6px 0}
.af-card p{margin:2px 0 6px}.af-kicker{font-size:11px;letter-spacing:.07em;color:var(--ui-brass-hi,#e6c98a);text-transform:uppercase}
.af-card button,.af-card textarea,.af-card input{font:inherit}
.af-card button{min-height:44px;color:var(--ui-ink,#f6ecdc);cursor:pointer}
.af-row{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 6px}
.af-parts,.af-feelings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.af-feelings{grid-template-columns:repeat(3,minmax(0,1fr))}
.af-chip{padding:4px 6px;border:1px solid var(--ui-brass-lo,#5e4520);border-radius:9px;background:var(--ui-panel,#2b1e16);font-size:14px!important}
.af-feelings .af-chip{font-size:12px!important}
.af-chip[aria-pressed=true]{border-color:var(--ui-brass-hi,#e6c98a);box-shadow:inset 0 0 0 1px var(--ui-brass,#b8914a)}
.af-scale{width:100%;accent-color:var(--ui-brass-hi,#e6c98a);height:32px}
.af-note{width:100%;min-height:64px;max-height:80px;padding:7px;background:var(--ui-panel,#2b1e16);border:1px solid var(--ui-brass,#b8914a);border-radius:8px;color:var(--ui-ink,#f6ecdc);font:20px/1.2 var(--ui-hand,Caveat,cursive)!important}
.af-steps{display:flex;gap:4px;justify-content:space-between;align-items:center;margin-top:5px}
.af-go{min-width:64px;max-width:90px;min-height:54px!important;padding:5px 7px;border:2px solid var(--ui-brass-hi,#e6c98a);border-radius:50%;background:radial-gradient(circle at 30% 24%,var(--ui-brass,#b8914a),var(--ui-brass-lo,#5e4520));color:var(--ui-bg,#140e0b)!important;font:700 12px/1.1 var(--ui-body,"Atkinson Hyperlegible",sans-serif)!important;box-shadow:0 3px 0 #0008}
.af-subtle{padding:4px 7px;border:0;background:transparent;text-decoration:underline}
.af-card :focus-visible,.af-open:focus-visible{outline:3px solid var(--ui-brass-hi,#e6c98a);outline-offset:2px}
.af-status{min-height:18px;margin:3px 0!important;color:var(--ui-warn,#e8a06e);font-size:12px;font-weight:700}
.af-mark{padding:2px 0;border-bottom:1px solid var(--ui-brass-lo,#5e4520);font-size:12px}
@media(prefers-reduced-motion:reduce){.af-card,.af-go{transition:none}}
`

export const AESTHETIC_CARD_JS = String.raw`
window.aestheticCard = (() => {
  const esc = s => String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function mount(el,v,host){
    let stage = 'world', part = '', intent = '', score = null, feeling = '', strength = null;
    let marks = [], charges = [], words = '', busy = false, error = '', saved = '';
    const a = v.aesthetic, parts = a.parts || [], feelings = a.feelings || [];
    const chip = (value,label,chosen,kind) => '<button type="button" class="af-chip" data-' + kind + '="' + esc(value) +
      '" aria-pressed="' + (chosen === value) + '">' + esc(label) + '</button>';
    const button = (action,label,cls) => '<button type="button" class="' + (cls || 'af-subtle') + '" data-action="' + action + '">' + esc(label) + '</button>';
    function card(){
      let body = '';
      if (stage === 'mark') body = '<div class="af-kicker">Surveyor · visual feedback</div><h1>What lands in this world?</h1>' +
        '<p>Choose one part. Keep what satisfies; mark what wants another pass.</p>' +
        '<div class="af-row af-parts" role="group" aria-label="Part of the world">' +
        parts.filter(p => !marks.some(m => m.part === p.v)).map(p => chip(p.v,p.label,part,'part')).join('') + '</div>' +
        '<div class="af-row" role="group" aria-label="Keep or adjust">' +
        chip('keep','Keep',intent,'intent') + chip('adjust','Adjust',intent,'intent') + '</div>' +
        '<label>How satisfying is this part? <strong>' + (score === null ? 'Unmarked' : score + '/5') +
        '</strong><input class="af-scale" data-score type="range" min="0" max="5" step="1" value="' + (score === null ? 0 : score) + '"></label>' +
        '<p class="af-kicker">0 · misses &nbsp; 5 · delights</p>' +
        (marks.length ? '<p class="af-kicker">' + marks.length + ' part' + (marks.length === 1 ? '' : 's') + ' marked</p>' : '') +
        '<div class="af-steps">' + button('close','Return to farm') +
        button('add','Mark this part','af-go') + (marks.length ? button('charge','Turn the card →','af-go') : '') + '</div>';
      if (stage === 'charge') body = '<div class="af-kicker">The other face · optional</div><h1>What did it stir?</h1>' +
        '<p>Felt charge is your report. It does not mint a vibeulon.</p>' +
        '<div class="af-row af-feelings" role="group" aria-label="Felt element">' +
        feelings.filter(f => !charges.some(c => c.feeling === f.name)).map(f => chip(f.name,f.name,feeling,'feeling')).join('') + '</div>' +
        '<label>Felt intensity <strong>' + (strength === null ? 'Unmarked' : strength + '/5') +
        '</strong><input class="af-scale" data-strength type="range" min="1" max="5" step="1" value="' + (strength === null ? 1 : strength) + '"></label>' +
        '<div class="af-steps">' + button('back','← Parts') + button('add-charge','Add feeling','af-go') + button('continue','Continue →','af-go') + '</div>' +
        (charges.length ? '<p class="af-kicker">' + charges.length + ' feeling' + (charges.length === 1 ? '' : 's') + ' marked</p>' : '');
      if (stage === 'words') body = '<div class="af-kicker">One look · one answer</div><h1>Carry the marks home</h1>' +
        '<p>Keep what lands. Adjust what wants another pass.</p>' +
        marks.map(m => '<div class="af-mark">' + esc(m.intent.toUpperCase() + ' · ' + (parts.find(p => p.v === m.part) || {}).label + ' · ' + m.satisfaction + '/5') + '</div>').join('') +
        charges.map(c => '<div class="af-mark">' + esc(c.feeling + ' · ' + c.strength + '/5') + '</div>').join('') +
        '<label>Own words, if the choices missed something<textarea class="af-note" data-words maxlength="2000">' + esc(words) + '</textarea></label>' +
        '<div class="af-steps">' + button('return-charge','← Feelings') + button('seal',busy ? 'Saving…' : 'Seal feedback','af-go') + '</div>';
      if (stage === 'done') body = '<div class="af-kicker">One look · one answer</div><h1>' +
        (v.answered ? 'Already answered' : 'Feedback sealed') + '</h1><p>' + esc(saved || (v.answered && v.answered.steer) || '') +
        '</p><p>Bound to the shown candidate. Felt charge is a report, not an award.</p>' + button('close','Return to farm','af-go');
      return '<div class="af-shade"><article class="af-card" aria-label="Aesthetic feedback card"><span class="af-index" aria-hidden="true">✦</span>' + body +
        '<p class="af-status" role="status">' + esc(error) + '</p></article></div>';
    }
    function draw(){
      if (!el.querySelector('.af')) el.innerHTML = '<div class="af"><iframe class="af-world" title="Surveyor farm candidate" sandbox="allow-scripts" referrerpolicy="no-referrer" src="' + esc(v.href) + '"></iframe>' +
        '<nav class="af-head"><a href="/board/council">Board</a>' +
        (a.before ? '<a href="' + esc(a.before) + '" target="_blank" rel="noopener">Before / after</a>' : '') + '</nav><div class="af-control"></div></div>';
      el.querySelector('.af-control').innerHTML = stage === 'world'
        ? button('open',v.answered ? 'Read feedback' : 'Draw feedback card','af-open') : card();
    }
    el.onclick = async e => {
      if (e.target.classList.contains('af-shade') && !busy) { stage = 'world'; draw(); return; }
      const t = e.target.closest('button[data-action],button[data-part],button[data-intent],button[data-feeling]');
      if (!t || busy) return;
      error = '';
      if (t.dataset.part) part = t.dataset.part;
      else if (t.dataset.intent) intent = t.dataset.intent;
      else if (t.dataset.feeling) feeling = t.dataset.feeling;
      else if (t.dataset.action === 'open') stage = v.answered ? 'done' : 'mark';
      else if (t.dataset.action === 'close') stage = 'world';
      else if (t.dataset.action === 'back') stage = 'mark';
      else if (t.dataset.action === 'return-charge') stage = 'charge';
      else if (t.dataset.action === 'continue') stage = 'words';
      else if (t.dataset.action === 'add') {
        if (!part || !intent || score === null) error = 'Choose a part, Keep or Adjust, and move satisfaction.';
        else { marks.push({part,intent,satisfaction:score}); part = ''; intent = ''; score = null; }
      } else if (t.dataset.action === 'charge') stage = 'charge';
      else if (t.dataset.action === 'add-charge') {
        if (!feeling || strength === null) error = 'Choose a feeling and move its intensity, or seal without one.';
        else { charges.push({feeling,strength}); feeling = ''; strength = null; }
      } else if (t.dataset.action === 'seal') {
        words = el.querySelector('[data-words]')?.value || '';
        busy = true; draw();
        const play = {move:'aesthetic-feedback',marks,charges,...(words.trim() ? {own_words:words.trim()} : {})};
        let result; try { result = await host.send(play); } catch (x) { result = {ok:false,line:String(x)}; }
        busy = false;
        if (!result.ok) error = result.line || 'The answer did not save.';
        else { saved = marks.map(m => m.intent.toUpperCase() + ' ' + ((parts.find(p => p.v === m.part) || {}).label || m.part) + ' ' + m.satisfaction + '/5').join('; ') +
          (charges.length ? '. Felt: ' + charges.map(c => c.feeling + ' ' + c.strength + '/5').join(', ') : '');
          stage = 'done'; }
      }
      draw();
    };
    el.oninput = e => {
      if (e.target.matches('[data-score]')) { score = Number(e.target.value); e.target.parentElement.querySelector('strong').textContent = score + '/5'; }
      if (e.target.matches('[data-strength]')) { strength = Number(e.target.value); e.target.parentElement.querySelector('strong').textContent = strength + '/5'; }
      if (e.target.matches('[data-words]')) words = e.target.value;
    };
    draw();
  }
  return {mount};
})();
`
