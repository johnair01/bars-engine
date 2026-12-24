import { BOARD_ORIGIN, type LookView } from './view'

/**
 * The link that lands him on one look, ready to answer (Wendell, 2026-12-10: "links to the council board that jumps me
 * straight to the page and the look it's asking for so I don't have to click and scroll"). It is a page of its own, not
 * the board with a scroll position, so it holds on a phone and needs no knowledge of the pushed board page.
 */
export const lookUrl = (id: string, origin = BOARD_ORIGIN) => `${origin}/board/look/${encodeURIComponent(id)}`

/** A look id as a path segment: the ids the board mints are lowercase words, digits and dashes. */
export const validLookId = (id: string) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(id)

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
/** The page may be open on another host than BOARD_ORIGIN, so its own links stay host-relative. */
const here = (u: string) => (u.startsWith(BOARD_ORIGIN + '/') ? u.slice(BOARD_ORIGIN.length) : u)

export function notFoundPage(id: string, why: string): string {
  return shell('Look not found', `<main class="card"><h1>Look not found</h1><p class="ask">${esc(why)}</p>`
    + `<p class="small">${esc(id)}</p><a class="back" href="/board/council">Open the whole board</a></main>`)
}

export function lookPageHtml(v: LookView): string {
  const opts = v.options.map((o) => `<label class="opt"><input type="radio" name="way" value="${esc(o.v)}"${o.recommended ? ' checked' : ''}>`
    + `<span><b>${esc(o.label)}</b>${o.recommended ? ' <em>(Claude takes it)</em>' : ''}${o.detail ? `<small>${esc(o.detail)}</small>` : ''}</span></label>`).join('')
  const stalls = v.stalls.map((s) => `<option value="${esc(s.v)}">${esc(s.label)}</option>`).join('')
  const keeps = v.keep.map((k) => `<label class="chk"><input type="checkbox" name="keep" value="${esc(k.label)}"> ${esc(k.label)}</label>`).join('')
  const canon = v.foldInto.map((c) => `<option value="${esc(c.id)}">${esc(c.title)} (${esc(c.id)})</option>`).join('')
  const fold = v.foldInto.length
    ? `<details id="fold"><summary>Fold into another look</summary><div class="box">
<label>Keep this look, fold this extra into it<select id="canon">${canon}</select></label>
<p class="small">The chosen look keeps the card. This extra look is composted and leaves the open deck.</p>
<button class="go" id="foldGo">Fold and compost this extra</button></div></details>`
    : '<p class="small">No other open look is on the board to fold this one into.</p>'
  const pic = v.still ? `<figure><a href="${esc(here(v.href || v.still))}"><img src="${esc(here(v.still))}" alt=""></a></figure>`
    : '<p class="small">This look has no picture.</p>'
  const done = v.answered
    ? `<p class="done" id="done">Already answered${v.answered.savedAt ? ` (${esc(v.answered.savedAt)})` : ''}: ${esc(v.answered.label || v.answered.choice || 'a note')}${v.answered.steer ? ` — "${esc(v.answered.steer)}"` : ''}</p>`
    : '<p class="done" id="done" hidden></p>'
  const data = JSON.stringify({ id: v.id, recommended: v.recommended, compost: v.compost,
    labels: Object.fromEntries(v.options.map((o) => [o.v, o.label])), stalls: Object.fromEntries(v.stalls.map((s) => [s.v, s.label])) }).replace(/</g, '\\u003c')
  const controls = v.answered ? '' : `
<button class="take" id="take">Claude Takes It${v.recommended ? '' : ' (no recommended way)'}</button>
<button class="go" id="compostOne">Compost this look</button>
<details id="steer"><summary>Steer</summary><div class="box">${opts}
<textarea id="note" rows="3" maxlength="2000" placeholder="A note in your words (optional)"></textarea>
<button class="go" id="steerGo">Turn the helm</button></div></details>
<details id="compost"><summary>Compost</summary><div class="box">
<label>Why did it stall?<select id="stall">${stalls}</select></label>
<div class="keeps">${keeps}</div>
<textarea id="cnote" rows="2" maxlength="2000" placeholder="A note (optional)"></textarea>
<button class="go" id="compostGo">Drop it through</button></div></details>${fold}`
  const script = `<script>
const D=${data};const $=id=>document.getElementById(id);
async function save(data){
  const r=await fetch('/api/board/saves',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
    body:JSON.stringify({board:'council',collection:'questions',docId:D.id,mode:'set',data:{...data,savedAt:new Date().toISOString(),via:'board-look-link'}})});
  const d=$('done');d.hidden=false;
  if(r.ok){d.textContent='Saved. Your answer is on the board.';document.querySelectorAll('button,textarea,select,input').forEach(e=>e.disabled=true)}
  else{let m='';try{m=(await r.json()).error||''}catch{}d.textContent='Not saved ('+r.status+'). '+m}
}
$('take')&&($('take').onclick=()=>D.recommended?save({choice:D.recommended,steer:''}):($('done').hidden=false,$('done').textContent='No recommended way: use Steer.'));
$('steerGo')&&($('steerGo').onclick=()=>{const w=document.querySelector('input[name=way]:checked'),n=$('note').value.trim();
  if(!w&&!n){$('done').hidden=false;$('done').textContent='Pick a way or write a note.';return}
  save({choice:w?w.value:'',steer:n||('Steer: '+D.labels[w.value]+'.')})});
$('compostOne')&&($('compostOne').onclick=()=>save({steer:'Compost. Stalled: Superseded by another project.'}));
$('compostGo')&&($('compostGo').onclick=()=>{const s=$('stall').value,keep=[...document.querySelectorAll('input[name=keep]:checked')].map(e=>e.value),n=$('cnote').value.trim();
  save({choice:D.compost,steer:'Compost. Stalled: '+D.stalls[s]+'.'+(keep.length?' Keep: '+keep.join(', ').toLowerCase()+'.':'')+(n?' Note: '+n:'')})});
$('foldGo')&&($('foldGo').onclick=async()=>{const into=$('canon')?$('canon').value:'',d=$('done');d.hidden=false;
  if(!into){d.textContent='Choose a look to fold into.';return}
  const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({action:'fold',into})});
  let j={};try{j=await r.json()}catch{}
  if(r.ok){d.textContent=j.line||('Folded '+D.id+' into '+into+' and composted the extra look.');document.querySelectorAll('button,textarea,select,input').forEach(e=>e.disabled=true)}
  else d.textContent='Not folded ('+r.status+'). '+(j.error||'')});
</script>`
  return shell(v.title || v.id, `<main class="card" style="--fc:${esc(v.trim)}"><p class="deck">${esc(v.deck)} · held by the ${esc(v.faceName)}</p>${pic}
<h1>${esc(v.title || v.id)}</h1><p class="ask">${esc(v.ask)}</p>${v.whyYou ? `<p class="why">${esc(v.whyYou)}</p>` : ''}${done}${controls}
<a class="back" href="/board/council">Open the whole board</a></main>${script}`)
}

function shell(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title><style>
:root{--fc:#2f9e9e;color-scheme:dark}*{box-sizing:border-box}
body{margin:0;background:#140e0b;color:#f6ecdc;font:16px/1.45 "Atkinson Hyperlegible",system-ui,sans-serif;padding:12px;display:flex;justify-content:center}
.card{width:min(480px,100%);border-radius:14px;padding:18px 16px 20px;background:#1d140f;box-shadow:inset 0 0 0 3px var(--fc),0 12px 28px rgba(0,0,0,.5)}
.deck{margin:0 0 10px;color:#c9b49a;font-size:14px}figure{margin:0 0 12px}img{display:block;width:100%;height:auto;border-radius:8px;background:#0b0806}
h1{margin:6px 0 0;font:400 22px/1.2 Marcellus,Georgia,serif;overflow-wrap:break-word}.ask{margin:10px 0 0}.why{margin:10px 0 0;color:#c9b49a;font-size:15px}
.small{color:#c9b49a;font-size:13px}.done{margin:14px 0 0;padding:10px 12px;border-radius:8px;background:#2b1e16;color:#e6c98a}
button{font:inherit;min-height:48px;border:0;border-radius:24px;cursor:pointer}
.take{display:block;width:100%;margin:16px 0 8px;background:#b8914a;color:#140e0b;font-weight:700;font-size:18px}
details{margin:8px 0;border-radius:10px;background:#2b1e16}summary{min-height:48px;display:flex;align-items:center;padding:0 14px;cursor:pointer;font-weight:700}
.box{padding:4px 14px 14px}.opt{display:flex;gap:10px;align-items:flex-start;padding:10px 0;min-height:48px}.opt input{margin-top:5px;width:20px;height:20px}
.opt small{display:block;color:#c9b49a}.chk{display:inline-flex;align-items:center;gap:6px;min-height:44px;margin-right:12px}
textarea,select{width:100%;margin:8px 0;padding:10px;border-radius:8px;border:1px solid #5e4520;background:#140e0b;color:#f6ecdc;font:inherit}
.go{width:100%;background:#e6c98a;color:#140e0b;font-weight:700}.back{display:block;margin-top:18px;color:#c9b49a;font-size:14px;min-height:44px}
</style></head><body>${body}</body></html>`
}
