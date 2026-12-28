/**
 * Owner's visual feedback card. The farm is the subject and stays in view.
 * The press is one typed play saved by the existing look answer authority.
 * Felt charge is a report; this component never calls an award endpoint.
 */
export const AESTHETIC_CARD_CSS = String.raw`
.af{position:fixed;inset:0;background:#172018;color:#f6ecdc;font:16px/1.4 "Atkinson Hyperlegible",system-ui,sans-serif}
.af *{box-sizing:border-box}
.af-world{position:absolute;inset:0;width:100%;height:100%;border:0;background:#25372d}
.af-head{position:absolute;top:env(safe-area-inset-top);left:8px;right:8px;display:flex;gap:8px;align-items:center;justify-content:space-between}
.af-head a,.af-open{min-height:44px;padding:10px 12px;border:1px solid #d8bb79;border-radius:12px;background:#251b14;color:#f6ecdc;text-decoration:none;font:inherit;box-shadow:0 3px 12px #0008}
.af-open{position:absolute;bottom:calc(16px + env(safe-area-inset-bottom));right:16px;cursor:pointer}
.af-shade{position:absolute;inset:0;display:grid;place-items:center;padding:16px;background:#08090699}
.af-card{width:min(360px,100%);max-height:min(690px,calc(100dvh - 32px));overflow:auto;border:3px solid #d8bb79;border-radius:16px;background:radial-gradient(at 50% 0%,#453325,#211811);padding:16px;box-shadow:0 12px 35px #000b}
.af-card h1{font:24px/1.2 Marcellus,Georgia,serif;margin:4px 0 12px}
.af-card p{margin:4px 0 10px}.af-kicker{font-size:12px;letter-spacing:.08em;color:#e6ca95;text-transform:uppercase}
.af-card button,.af-card textarea,.af-card input{font:inherit}
.af-card button{min-height:44px;color:#f6ecdc;cursor:pointer}
.af-row{display:flex;flex-wrap:wrap;gap:7px;margin:8px 0 12px}
.af-chip{padding:8px 10px;border:1px solid #967e5f;border-radius:20px;background:#30231a}
.af-chip[aria-pressed=true]{background:#60472c;border-color:#f3d28a;box-shadow:inset 0 0 0 1px #f3d28a}
.af-scale{width:100%;accent-color:#e6c98a;min-height:44px}
.af-note{width:100%;min-height:65px;padding:8px;background:#1a130f;border:1px solid #967e5f;border-radius:8px;color:#f6ecdc}
.af-steps{display:flex;gap:8px;justify-content:space-between;margin-top:12px}
.af-go{padding:8px 15px;border:0;border-radius:10px;background:#d8bb79!important;color:#211811!important;font-weight:700!important}
.af-subtle{padding:8px 10px;border:0;background:transparent}
.af-card :focus-visible,.af-open:focus-visible{outline:3px solid #ffda72;outline-offset:2px}
.af-status{min-height:24px;color:#ffbf9b;font-weight:700}
.af-mark{padding:5px 0;border-bottom:1px solid #6d533b;font-size:14px}
@media(max-height:700px){.af-card{max-height:calc(100dvh - 16px)}}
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
        '<div class="af-row" role="group" aria-label="Part of the world">' +
        parts.filter(p => !marks.some(m => m.part === p.v)).map(p => chip(p.v,p.label,part,'part')).join('') + '</div>' +
        '<div class="af-row" role="group" aria-label="Keep or adjust">' +
        chip('keep','Keep',intent,'intent') + chip('adjust','Adjust',intent,'intent') + '</div>' +
        '<label>How satisfying is this part? <strong>' + (score === null ? 'Unmarked' : score + '/5') +
        '</strong><input class="af-scale" data-score type="range" min="0" max="5" step="1" value="' + (score === null ? 0 : score) + '"></label>' +
        '<p class="af-kicker">0 · misses &nbsp; 5 · delights</p>' +
        marks.map(m => '<div class="af-mark">' + esc(m.intent.toUpperCase() + ' · ' + (parts.find(p => p.v === m.part) || {}).label + ' · ' + m.satisfaction + '/5') + '</div>').join('') +
        '<div class="af-steps">' + button('close','Return to farm') +
        button('add','Mark this part','af-go') + (marks.length ? button('charge','Turn the card →','af-go') : '') + '</div>';
      if (stage === 'charge') body = '<div class="af-kicker">The other face · optional</div><h1>What did it stir?</h1>' +
        '<p>Felt charge is your report. It does not mint a vibeulon.</p>' +
        '<div class="af-row" role="group" aria-label="Felt element">' +
        feelings.filter(f => !charges.some(c => c.feeling === f.name)).map(f => chip(f.name,f.name,feeling,'feeling')).join('') + '</div>' +
        '<label>Felt intensity <strong>' + (strength === null ? 'Unmarked' : strength + '/5') +
        '</strong><input class="af-scale" data-strength type="range" min="1" max="5" step="1" value="' + (strength === null ? 1 : strength) + '"></label>' +
        '<div class="af-steps">' + button('back','← Parts') + button('add-charge','Add feeling','af-go') + '</div>' +
        charges.map(c => '<div class="af-mark">' + esc(c.feeling + ' · ' + c.strength + '/5') + '</div>').join('') +
        '<label>Own words, if the choices missed something<textarea class="af-note" data-words maxlength="2000">' + esc(words) + '</textarea></label>' +
        '<div class="af-steps">' + button('seal',busy ? 'Saving…' : 'Seal this feedback','af-go') + '</div>';
      if (stage === 'done') body = '<div class="af-kicker">One look · one answer</div><h1>' +
        (v.answered ? 'Already answered' : 'Feedback sealed') + '</h1><p>' + esc(saved || (v.answered && v.answered.steer) || '') +
        '</p><p>Bound to the shown candidate. Felt charge is a report, not an award.</p>' + button('close','Return to farm','af-go');
      return '<div class="af-shade"><article class="af-card" aria-label="Aesthetic feedback card">' + body +
        '<p class="af-status" role="status">' + esc(error) + '</p></article></div>';
    }
    function draw(){
      el.innerHTML = '<div class="af"><iframe class="af-world" title="Surveyor farm candidate" sandbox="allow-scripts" referrerpolicy="no-referrer" src="' + esc(v.href) + '"></iframe>' +
        '<nav class="af-head"><a href="/board/council">Board</a>' +
        (a.before ? '<a href="' + esc(a.before) + '" target="_blank" rel="noopener">Before / after</a>' : '') + '</nav>' +
        (stage === 'world' ? button('open',v.answered ? 'Read feedback' : 'Draw feedback card','af-open') : card()) + '</div>';
    }
    el.onclick = async e => {
      const t = e.target.closest('button[data-action],button[data-part],button[data-intent],button[data-feeling]');
      if (!t || busy) return;
      error = '';
      if (t.dataset.part) part = t.dataset.part;
      else if (t.dataset.intent) intent = t.dataset.intent;
      else if (t.dataset.feeling) feeling = t.dataset.feeling;
      else if (t.dataset.action === 'open') stage = v.answered ? 'done' : 'mark';
      else if (t.dataset.action === 'close') stage = 'world';
      else if (t.dataset.action === 'back') stage = 'mark';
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
