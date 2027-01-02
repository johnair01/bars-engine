import 'server-only'
/**
 * The page a gifted world opens on. Wendell, 2027-01-01, on the plain black claim page: "It doesn't name the world or
 * say the gift came from you." "Fix this. Raise awareness wake up curiosity to poignance artifact needs to be made".
 *
 * The words belong to the gift, so they live in the world's own live file `<world>/candidate/gift.json`. This module
 * checks them, escapes them and draws them. A world with no gift file, or one that fails the check, keeps the plain page.
 * UI Bible: controls are `.ub-button primary` from /ui/bible.css on lacquer, brass and field tokens (run
 * `node scripts/ui-bible.mjs --brief`; records ui-aesthetic-sheet003-form-b, -material-b, -controls-b).
 */
import { z } from 'zod'
import { readLiveFile } from './store'

const line = (max: number) => z.string().trim().min(1).max(max)
export const GiftSchema = z.object({
  from: line(40), to: line(40),
  open: z.object({ title: line(70), body: line(90), button: line(24) }).strict(),
  // Three lights, because the painting has three places for them.
  lights: z.array(line(70)).length(3), ask: line(24),
  answer: line(50), note: line(170),
  kept: z.object({ title: line(40), body: line(90) }).strict(),
}).strict()
export type Gift = z.infer<typeof GiftSchema>

export const giftPath = (world: string) => `${world}/candidate/gift.json`

/** The world's gift words, or null when it has none that pass the check. */
export async function giftOf(world: string): Promise<Gift | null> {
  try {
    const got = await readLiveFile(giftPath(world))
    if (!got) return null
    const r = GiftSchema.safeParse(JSON.parse(await new Response(got.body).text()))
    return r.success ? r.data : null
  } catch { return null }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
// The night village Wendell approved for Pragya's invitation. Dark, lit and path are one picture under three filters.
const PAINTING = '/board/stills/sha/d0e2fea36d72ea215080d043b9facc2380933ade814e1d88e5d04e67a5c6a273.png'

const CSS = `
@property --rise{syntax:'<percentage>';inherits:true;initial-value:0%}
@property --warm{syntax:'<percentage>';inherits:true;initial-value:0%}
html,body{height:100%;margin:0;background:#0b0b11;overflow:hidden}
.frame{position:relative;height:100dvh;max-width:430px;margin:0 auto;overflow:hidden;background:var(--ui-lacquer);color:var(--ui-lacquer-ink);font:400 17px/1.45 var(--ui-body);display:flex;flex-direction:column;--rise:0%;--warm:0%}
.scene{position:absolute;inset:0 0 auto 0;height:58dvh;overflow:hidden}
.world{position:absolute;top:0;left:50%;height:100%;aspect-ratio:864/760;transform:translateX(-50%);transform-origin:50.5% 58%;transition:transform 2.6s cubic-bezier(.5,0,.2,1),filter 2.2s}
.world>*{position:absolute}
.world img{display:block}
.full{top:0;left:0;width:100%;height:auto}
#unlit{filter:url(#dark)}
#path{left:20.5%;top:63.3%;width:59.6%;height:28.9%;overflow:hidden;-webkit-mask-image:linear-gradient(to top,#000 calc(var(--rise) - 14%),transparent var(--rise));mask-image:linear-gradient(to top,#000 calc(var(--rise) - 14%),transparent var(--rise));filter:drop-shadow(0 0 6px #a8ffd0aa)}
#lit{-webkit-mask-image:radial-gradient(circle at 50% 36%,#000 calc(var(--warm) - 45%),transparent var(--warm));mask-image:radial-gradient(circle at 50% 36%,#000 calc(var(--warm) - 45%),transparent var(--warm))}
#path img{position:absolute;width:167.9%;left:-34.4%;top:-219%;filter:url(#mint)}
.spore{width:0;height:0}
.spore::before{content:"";position:absolute;width:74px;height:74px;margin:-37px;border-radius:50%;background:radial-gradient(circle,#dcffe9 0 6%,#8affc055 22%,transparent 66%);opacity:0;transform:scale(.3)}
.spore.on::before{animation:flare 1.9s var(--ui-ease) forwards}
@keyframes flare{30%{opacity:1;transform:scale(1.25)}100%{opacity:.55;transform:scale(.8)}}
#root{width:110px;height:60px;margin:-30px -55px;border-radius:50%;background:radial-gradient(ellipse,#9affc8aa,transparent 68%);animation:breathe 2.6s ease-in-out infinite}
@keyframes breathe{0%,100%{opacity:.12}50%{opacity:.7}}
.scene::after{content:"";position:absolute;inset:auto 0 0 0;height:38%;background:linear-gradient(transparent,var(--ui-lacquer) 88%);pointer-events:none}
.corners{position:absolute;inset:10px;pointer-events:none;z-index:3}
.corners::before,.corners::after{content:"";position:absolute;top:0;width:28px;height:28px;border:2px solid var(--ui-brass);border-bottom:0}
.corners::before{left:0;border-right:0;border-top-left-radius:8px}.corners::after{right:0;border-left:0;border-top-right-radius:8px}
.who{position:absolute;z-index:3;top:max(22px,env(safe-area-inset-top));left:0;right:0;text-align:center;font:400 15px/1.2 var(--ui-display);letter-spacing:.04em;color:#f6ecdc;text-shadow:0 1px 6px #000,0 0 2px #000}
.card{position:relative;z-index:2;margin:auto 16px 0;height:38dvh;min-height:292px;max-height:350px;box-sizing:border-box;padding:42px 24px 14px;text-align:center;color:var(--ui-field-ink);background:var(--ui-field);border:5px solid var(--ui-lacquer);border-radius:50% 50% 16px 16px/74px 74px 16px 16px;box-shadow:inset 0 0 0 1px var(--ui-brass),0 0 0 1px var(--ui-brass),0 -6px 34px #000a;display:grid}
.card::before{content:"";position:absolute;top:-12px;left:50%;width:15px;height:15px;margin-left:-9px;border-radius:50%;border:2px solid var(--ui-lacquer);background:radial-gradient(circle at 35% 30%,#f3dda6,#b8914a 60%,#6b4f22)}
.step{grid-area:1/1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;opacity:0;visibility:hidden;transition:opacity .5s,visibility 0s .5s}
.step.on{opacity:1;visibility:visible;transition:opacity .7s .25s}
h1{margin:0;font:400 27px/1.18 var(--ui-display);text-wrap:balance}h1:focus{outline:none}
p{margin:0;text-wrap:balance}
.lights{list-style:none;margin:0;padding:0;display:grid;gap:13px;text-align:left}
.lights li{display:grid;grid-template-columns:26px 1fr;gap:10px;align-items:center;opacity:0;transform:translateY(8px);transition:opacity .8s,transform .8s var(--ui-ease);line-height:1.3}
.lights li.on{opacity:1;transform:none}
.lights svg{width:26px;height:26px;filter:drop-shadow(0 0 5px #63d99a)}
.hand{font:600 25px/1.2 var(--ui-hand);color:#33231a}
.sign{font:600 25px/1 var(--ui-hand);align-self:flex-end;margin-right:10px;color:#33231a}
.foot{position:relative;z-index:2;padding:18px 16px max(20px,env(safe-area-inset-bottom));display:grid}
.foot button{width:100%;min-height:56px;font-size:20px;display:flex;align-items:center;justify-content:center;gap:12px}
.foot button[disabled]{opacity:.45}
.seal{width:24px;height:24px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#e0604f,#a8231b 62%,#6c120e);box-shadow:0 1px 3px #000a}
.frame[data-at="3"] .world{transform:translateX(-50%) scale(3.1);filter:brightness(1.12)}
.frame[data-at="3"] #path,.frame[data-at="3"] .spore{opacity:.85}
@media (max-height:700px){.card{padding-top:32px;min-height:262px}h1{font-size:23px}.hand,.sign{font-size:22px}.lights{gap:8px}.foot{padding-top:12px}}
@media (prefers-reduced-motion:reduce){*,*::before{animation-duration:.01s!important;transition-duration:.01s!important;transition-delay:0s!important}#root{animation:none;opacity:.5}}
.quiet{font-size:14px;line-height:1.3}.quiet a{color:#5a2f1c;display:inline-block;padding:12px 6px;margin:-8px 0}
`
const FILTERS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<filter id="dark" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix values=".42 .30 .18 0 0 .26 .46 .18 0 0 .22 .30 .48 0 0 0 0 0 1 0"/><feComponentTransfer><feFuncR type="table" tableValues="0 .06 .13 .18 .21 .13 .05"/><feFuncG type="table" tableValues="0 .065 .14 .19 .21 .15 .09"/><feFuncB type="table" tableValues=".02 .12 .22 .32 .40 .27 .15"/></feComponentTransfer></filter>
<filter id="mint" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix values="1 0 0 0 0 0 1.05 0 0 0 0 0 1 0 0 -7 9 -1 0 -.75"/></filter></svg>`
const LIGHT = `<svg viewBox="0 0 24 24"><path d="M3 11c0-5 4-8 9-8s9 3 9 8c-3 1.4-15 1.4-18 0z" fill="#dffbea" stroke="#3f8d66"/><path d="M10 12h4l.8 8.5h-5.6z" fill="#f4fff8" stroke="#3f8d66"/></svg>`

/**
 * The link's fragment carries what the server must never see, such as the key to the owner's own sealed answers
 * (`#k=`, live/pragya-seed-001/candidate/pg-intake.js). Live pages run in an opaque sandbox, so the fragment is the only
 * thing that can carry it into the world, and the sign-up trip drops it, because `returnTo` is built on the server.
 * This page is not sandboxed, so it keeps the fragment for this world and puts it back on every way into the world.
 * Wendell, 2027-01-01: the gift's "Walk in" dropped the key, and her answers never opened.
 */
export const KEEP_FRAGMENT = `
const keepAs='gift-fragment:'+location.pathname;let kept=location.hash.slice(1);
const from=kept;for(const s of [()=>sessionStorage,()=>localStorage]){try{const st=s();if(from)st.setItem(keepAs,from);else if(!kept)kept=st.getItem(keepAs)||''}catch(_){}}
const carry=u=>{if(!kept)return u;const i=u.indexOf('#');return i<0?u+'#'+kept:u+'&'+kept};`

/** The way back in after the world is taken: put the kept fragment on the world's link and go. */
export const returnScript = (landing: string) => `<script>${KEEP_FRAGMENT}\nlocation.replace(carry(${JSON.stringify(landing).replace(/</g, '\\u003c')}))</script>`

// Every step is in the page from the start and the script reveals them. Only a press on "Take my world" posts the form.
const SCRIPT = KEEP_FRAGMENT + `
document.querySelectorAll('a[data-carry]').forEach(a=>{a.href=carry(a.getAttribute('href'))});
const $=s=>document.querySelector(s),f=$('.frame'),go=$('#go'),form=$('#take'),steps=[...document.querySelectorAll('.step')],li=[...document.querySelectorAll('.lights li')],sp=[...document.querySelectorAll('.spore')];
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches,wait=ms=>new Promise(r=>setTimeout(r,calm?60:ms));
const ease=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;
const run=(name,to,ms)=>new Promise(done=>{if(calm){f.style.setProperty(name,to+'%');return done()}const a=parseFloat(f.style.getPropertyValue(name))||0,t0=performance.now();(function tick(t){const k=Math.min(1,(t-t0)/ms);f.style.setProperty(name,(a+(to-a)*ease(k))+'%');k<1?requestAnimationFrame(tick):done()})(t0)});
const label=(t,seal)=>{go.textContent='';if(seal){const i=document.createElement('i');i.className='seal';go.append(i)}go.append(t)};
const show=n=>{f.dataset.at=n;steps.forEach((s,i)=>s.classList.toggle('on',i===n));const h=steps[n].querySelector('h1');if(h)h.focus({preventScroll:true})};
let at=+f.dataset.at,landing='';
if(at===2){f.style.setProperty('--rise','114%');f.style.setProperty('--warm','190%');sp.forEach(s=>s.classList.add('on'));$('#root').style.display='none'}
go.onclick=async e=>{
  e.preventDefault();
  if(at===0){at=1;go.disabled=true;$('#root').style.display='none';show(1);label(f.dataset.ask);
    const r=run('--rise',114,5200);await wait(700);
    for(const [i,k] of [[0,2],[1,0],[2,1]]){li[i].classList.add('on');sp[k].classList.add('on');await wait(1650)}
    await r;go.disabled=false;go.focus({preventScroll:true});return}
  if(at===1){at=2;go.disabled=true;show(2);label('Take my world',true);run('--warm',190,3600);await wait(1900);go.disabled=false;return}
  if(at===2){
    if(f.dataset.signup){location.href=f.dataset.signup;return}
    go.disabled=true;
    try{
      const r=await fetch(form.action,{method:'POST',headers:{accept:'application/json'},body:new URLSearchParams(new FormData(form))});
      const d=await r.json();if(!r.ok||!d.landing)throw 0;
      landing=d.landing;at=3;show(3);label('Walk in');go.disabled=false;
    }catch(_){location.reload()}
    return}
  location.href=carry(landing);
};`

/**
 * Draw the gift. `signedInAs` null means the visitor has no account yet: they see the whole gift, and taking it sends
 * them to sign up and back to the same step.
 */
export function giftPage(g: Gift, o: { action: string; token: string; signedInAs: string | null; atTake: boolean; signup: string; login: string; setup: string }): string {
  const on = (n: number) => ((o.atTake ? 2 : 0) === n ? ' on' : '')
  const title = `From ${g.from}, to ${g.to}`
  const who = o.signedInAs === null
    ? `<p class="quiet"><a href="${esc(o.login)}">I already have an account</a></p>`
    : `<p class="quiet">You are signed in as ${esc(o.signedInAs)}.</p>`
  return `<!doctype html><html lang="en" data-theme="dusk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">`
    + `<meta name="referrer" content="strict-origin"><meta name="robots" content="noindex"><title>${esc(title)}</title>`
    + `<link rel="stylesheet" href="/ui/tokens.css"><link rel="stylesheet" href="/ui/bible.css">`
    + `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Marcellus&family=Atkinson+Hyperlegible:wght@400;700&family=Caveat:wght@500;600&display=swap">`
    + `<style>${CSS}</style></head><body>${FILTERS}`
    + `<main class="frame" data-at="${o.atTake ? 2 : 0}" data-ask="${esc(g.ask)}"${o.signedInAs === null ? ` data-signup="${esc(o.signup)}"` : ''}>`
    + `<div class="scene"><div class="world"><img class="full" id="unlit" src="${PAINTING}" alt="A village square at night with every window dark. Something faint runs under the stones toward a gate."><img class="full" id="lit" src="${PAINTING}" alt=""><div id="path"><img src="${PAINTING}" alt=""></div>`
    + `<i id="root" style="left:55%;top:85%"></i><i class="spore" style="left:44.6%;top:77.5%"></i><i class="spore" style="left:58%;top:73.6%"></i><i class="spore" style="left:54.8%;top:82.5%"></i></div></div>`
    + `<div class="corners"></div><p class="who">${esc(title)}</p><section class="card" aria-live="polite">`
    + `<div class="step${on(0)}"><h1 tabindex="-1">${esc(g.open.title)}</h1><p>${esc(g.open.body)}</p></div>`
    + `<div class="step"><ul class="lights">${g.lights.map((l) => `<li>${LIGHT}<span>${esc(l)}</span></li>`).join('')}</ul></div>`
    + `<div class="step${on(2)}"><h1 tabindex="-1">${esc(g.answer)}</h1><p class="hand">${esc(g.note)}</p><p class="sign">${esc(g.from)}</p>${who}</div>`
    + `<div class="step"><h1 tabindex="-1">${esc(g.kept.title)}</h1><p>${esc(g.kept.body)}</p><p class="quiet"><a data-carry href="${esc(o.setup)}">Tend it from Claude Code</a></p></div>`
    + `</section><form class="foot" id="take" method="post" action="${esc(o.action)}"><input type="hidden" name="t" value="${esc(o.token)}">`
    + `<button class="ub-button primary" id="go" type="button">${o.atTake ? '<i class="seal"></i>Take my world' : esc(g.open.button)}</button>`
    // Without a script nothing can open, so this is the one button, and it says what it does.
    + `<noscript><style>#go{display:none}</style>${o.signedInAs === null ? `<a href="${esc(o.signup)}">Make an account to take this world</a>` : '<button class="ub-button primary">Take my world</button>'}</noscript></form></main>`
    + `<script>${SCRIPT}</script></body></html>`
}
