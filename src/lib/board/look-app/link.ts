import { BOARD_ORIGIN, type LookView } from './view'
import { MOVES_PANEL_CSS, MOVES_PANEL_JS } from './moves-panel'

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
  const pic = v.still ? `<figure><a href="${esc(here(v.href || v.still))}"><img src="${esc(here(v.still))}" alt=""></a></figure>`
    : '<p class="small">This look has no picture.</p>'
  const done = v.answered
    ? `<p class="done" id="done">Already answered${v.answered.savedAt ? ` (${esc(v.answered.savedAt)})` : ''}: ${esc(v.answered.label || v.answered.choice || 'a note')}${v.answered.steer ? ` — "${esc(v.answered.steer)}"` : ''}</p>`
    : '<p class="done" id="done" hidden></p>'
  const parked = v.parked ? '<p class="done">You parked this one. It still takes an answer.</p>' : ''
  const controls = v.answered ? '' : '<div id="moves"></div>'
  const script = v.answered ? '' : `<script>${MOVES_PANEL_JS}
const V=${JSON.stringify(v).replace(/</g, '\\u003c')};
window.cardMoves.mount(document.getElementById('moves'),V,async a=>{
  const r=await fetch('/api/board/saves',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
    body:JSON.stringify({board:'council',collection:'questions',docId:V.id,mode:'set',data:{...window.cardMoves.body(V,a),savedAt:new Date().toISOString(),via:'board-look-link'}})});
  if(r.ok)return{ok:true,line:a.move==='not-now'?'Parked. It stays on the board.':'Saved. Your answer is on the board.'};
  let m='';try{m=(await r.json()).error||''}catch{}
  return{ok:false,line:'('+r.status+') '+m};
});
</script>`
  return shell(v.title || v.id, `<main class="card" style="--fc:${esc(v.trim)}"><p class="deck">${esc(v.deck)} · held by the ${esc(v.faceName)}</p>${pic}
<h1>${esc(v.title || v.id)}</h1><p class="ask">${esc(v.ask)}</p>${v.whyYou ? `<p class="why">${esc(v.whyYou)}</p>` : ''}${done}${parked}${controls}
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
.back{display:block;margin-top:18px;color:#c9b49a;font-size:14px;min-height:44px}
${MOVES_PANEL_CSS}</style></head><body>${body}</body></html>`
}
