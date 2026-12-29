import { BOARD_ORIGIN, type LookView } from './view'
import { CARD_STACK_CSS, CARD_STACK_JS } from './card-stack'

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

/** The look as a stack of 5:7 cards (card-stack.ts). Only the way back to the board sits off the cards. */
export function lookPageHtml(v: LookView): string {
  const shown = { ...v, still: here(v.still), href: here(v.href) }
  return shell(v.title || v.id, `<main style="--fc:${esc(v.trim)}">${v.parked ? '<p class="small">You parked this one. It still takes an answer.</p>' : ''}
<div id="moves"><noscript>${esc(v.ask)}</noscript></div>
<a class="back" href="/board/council">Open the whole board</a></main><script>${CARD_STACK_JS}
const V=${JSON.stringify(shown).replace(/</g, '\\u003c')};
window.cardMoves.mount(document.getElementById('moves'),V,{send:async play=>{
  const r=await fetch('/api/board/saves',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
    body:JSON.stringify({board:'council',collection:'questions',docId:V.id,mode:'set',data:{play}})});
  if(r.ok)return{ok:true,line:play.move==='not-now'?'Parked. It stays on the board.':'Your answer is on the board.'};
  let m='';try{m=(await r.json()).error||''}catch{}
  return{ok:false,line:'('+r.status+') '+m};
},fold:async into=>{
  const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({action:'fold',into})});
  let j={};try{j=await r.json()}catch{}
  return r.ok?{ok:true,line:j.line||'Folded and composted.'}:{ok:false,line:'('+r.status+') '+(j.error||'')};
}});
</script>`)
}

function shell(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Caveat:wght@500&family=Marcellus&display=swap"><link rel="stylesheet" href="/ui/tokens.css"><style>
:root{--fc:#2f9e9e;color-scheme:dark}*{box-sizing:border-box}
body{margin:0;background:#140e0b;color:#f6ecdc;font:16px/1.45 "Atkinson Hyperlegible",system-ui,sans-serif;padding:12px;display:flex;justify-content:center}
.card{width:min(480px,100%);border-radius:14px;padding:18px 16px 20px;background:#1d140f;box-shadow:inset 0 0 0 3px var(--fc),0 12px 28px rgba(0,0,0,.5)}
h1{margin:6px 0 0;font:400 22px/1.2 Marcellus,Georgia,serif;overflow-wrap:break-word}.ask{margin:10px 0 0}
.small{color:#c9b49a;font-size:13px}
.back{display:block;margin-top:4px;text-align:center;color:#c9b49a;font-size:14px;min-height:44px}
${CARD_STACK_CSS}</style></head><body>${body}</body></html>`
}
