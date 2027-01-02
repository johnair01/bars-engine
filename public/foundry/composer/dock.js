/**
 * @ui-bible global-user-ui-bible-living-grammar-010-mobile-author-refine-001  the figure stays in view, one hand of cards at a time
 * @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001  cards are tried on; undo and keep belong to the room
 * @ui-bible global-user-ui-bible-v0-1  44px targets, keyboard parity, plain words
 * The face and hair choices for the composer (composer.js), drawn with the room's own ub-hand cards.
 *   const d = dock({c, el, stage, project, changed, reduce});  d.show('shape' | 'hair');  d.hide();  d.frame()
 */
const CSS = `
.cd{max-width:640px;margin:0 auto}
.cd-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:2px var(--ui-s2) 4px}
.cd-tabs button{flex:none;min-height:44px;padding:0 14px;border:2px solid var(--ui-brass);border-radius:var(--ui-r-card);background:rgb(21 22 28 / .72);color:#fff;font:400 16px var(--ui-body);cursor:pointer}
.cd-tabs button[aria-selected=true]{background:var(--ui-brass-hi);color:#20160a}
.cd-body{height:164px}
.cd-body .ub-hand{height:164px;box-sizing:border-box}
.cd-body .ub-hand-pic{background-size:500% auto;background-repeat:no-repeat;background-color:#8a776d}
.cd-eye .ub-hand-card{flex-basis:128px}.cd-eye .ub-hand-pic{height:78px}
.cd-sw{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:6px var(--ui-s2) 8px}
.cd-sw button{flex:none;width:52px;height:48px;border-radius:10px;border:3px solid rgb(255 255 255 / .28);cursor:pointer;color:#fff;font:700 18px var(--ui-body);text-shadow:0 0 4px #000}
.cd-sw button[aria-pressed=true]{border-color:#fff;box-shadow:0 0 0 2px var(--ui-brass-hi)}
.cd-lab{margin:0 var(--ui-s3);font:400 15px var(--ui-body);color:#fff}
.cd-sl{display:grid;grid-template-columns:1fr 1fr;gap:0 18px;padding:2px var(--ui-s3)}
.cd-sl label{display:block;font:400 15px/1.2 var(--ui-body);color:#fff}
.cd-sl input{display:block;width:100%;height:44px;margin:-6px 0 -4px;accent-color:var(--ui-brass-hi)}
.cd-grip{position:fixed;left:0;top:0;width:48px;height:48px;padding:0;border:0;background:none;display:grid;place-items:center;touch-action:none;cursor:grab}
.cd-grip::before{content:"";width:20px;height:20px;border-radius:50%;background:#fff3e6;border:4px solid var(--ui-brass-hi);box-shadow:0 0 10px #000}
.cd-grip:focus-visible,.cd button:focus-visible,.cd input:focus-visible{outline:3px solid #fff;outline-offset:2px}`
const TABS = {
  shape: [['face', 'Faces'], ['eye', 'Eyes'], ['iris', 'Eye color'], ['eyeFit', 'Eye fit'], ['jaw', 'Jaw'], ['cheek', 'Cheekbones'], ['brow', 'Eyebrows'], ['lip', 'Lips']],
  hair: [['style', 'Styles'], ['tint', 'Color'], ['fit', 'Shape']],
}
const GRIP = { jaw: 'jaw', cheek: 'cheek', brow: 'brow', eyeFit: 'eye' }
const cell = i => `background-position:${(i % 5) * 25}% `
export function dock({ c, el, stage, project, changed }) {
  if (!document.getElementById('cd-css')) { const s = document.createElement('style'); s.id = 'cd-css'; s.textContent = CSS; document.head.append(s) }
  el.classList.add('cd')
  const L = c.lists, at = { shape: 'face', hair: 'style' }
  let step = null
  const esc = s => String(s).replace(/[&<"]/g, m => ({ '&': '&amp;', '<': '&lt;', '"': '&quot;' }[m]))
  const rows = { heads: 2, hair: Math.ceil(L.hair.length / 5), eyes: Math.ceil(L.eyes.length / 5) }
  const pic = (sheet, i) => `background-image:url(${c.thumbs[sheet]});${cell(i)}${rows[sheet] > 1 ? ((i / 5 | 0) * 100 / (rows[sheet] - 1)) : 0}%`
  const hand = (sheet, key, names, order) => `<div class="ub-hand${sheet === 'eyes' ? ' cd-eye' : ''}" role="listbox" aria-label="Choices">${(order || names.map((_, i) => i)).map(i => `<button class="ub-hand-card" role="option" aria-selected="${c.get()[key] === i}" data-k="${key}" data-v="${i}"><span class="ub-hand-pic" style="${pic(sheet, i)}"></span><span class="ub-hand-name">${esc(names[i])}</span></button>`).join('')}</div>`
  const sw = (key, A, label) => `<p class="cd-lab">${label}</p><div class="cd-sw" role="group" aria-label="${label}">${A.map((a, i) => `<button data-k="${key}" data-v="${i}" aria-label="${esc(a[0])}" title="${esc(a[0])}" aria-pressed="${c.get()[key] === i}" style="background:rgb(${a.slice(1)})">${c.get()[key] === i ? '✓' : ''}</button>`).join('')}</div>`
  const sl = A => `<div class="cd-sl">${A.map(([k, n, lo = -1]) => `<label>${esc(n)}<input type="range" data-s="${k}" min="${lo}" max="1" step=".02" value="${c.get()[k]}"></label>`).join('')}</div>`
  const order = ['f', 'm', 'a'].flatMap(g => L.types.map((t, i) => (t.g === g ? i : -1)).filter(i => i >= 0))
  const body = t => {
    const S = c.get()
    if (t === 'face') return hand('heads', 't', L.types.map(x => x.name), order)
    if (t === 'eye') return hand('eyes', 'eye', L.eyes)
    if (t === 'iris') return sw('iris', L.iris, 'Eye color')
    if (t === 'eyeFit') return sl(L.parts.eye[1])
    if (t === 'lip') return sw('lc', L.lips, 'Lip color') + sl([['lip', 'Strength', 0]])
    if (t === 'style') return hand('hair', 'hair', L.hair)
    if (t === 'tint') return sw('h', L.hairColor, 'Hair color') + (L.band(S.hair) ? sw('bc', L.bandColor, 'Headband') : '')
    if (t === 'fit') return L.own(S.hair) ? sl([['hv', 'Volume'], ...(L.long(S.hair) ? [['hl', 'Length']] : [])]) : '<p class="cd-lab">This style keeps its own shape.</p>'
    return sl(L.parts[t][1])
  }
  const draw = keep => {
    const t = at[step], x = keep && el.querySelector('.ub-hand') ? el.querySelector('.ub-hand').scrollLeft : null, tx = el.querySelector('.cd-tabs') ? el.querySelector('.cd-tabs').scrollLeft : 0
    el.innerHTML = `<div class="cd-tabs" role="tablist">${TABS[step].map(([k, n]) => `<button role="tab" data-t="${k}" aria-selected="${k === t}">${n}</button>`).join('')}</div><div class="cd-body">${body(t)}</div>`
    el.querySelector('.cd-tabs').scrollLeft = tx
    const h = el.querySelector('.ub-hand'); if (h) { if (x !== null) h.scrollLeft = x; else { const s = h.querySelector('[aria-selected=true]'); if (s) h.scrollLeft = s.offsetLeft - h.clientWidth / 2 + s.offsetWidth / 2 } }
    grips.forEach(g => { g.hidden = !GRIP[t] })
  }
  const put = o => { c.set({ ...c.get(), ...o }); changed() }
  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !step) return
    if (b.dataset.t) { at[step] = b.dataset.t; draw(); return }
    const k = b.dataset.k, v = +b.dataset.v
    if (k === 't') { // a new face brings its own eyes and lips; the hair, colors and skin already chosen stay
      const was = c.get(), n = c.fresh(v); for (const q of ['hair', 'h', 'bc', 'hv', 'hl', 'tone', 'deep', 'warm', 'sk']) if (was[q] !== undefined) n[q] = was[q]
      c.set(n); changed()
    } else put({ [k]: v })
    draw(true); const s = el.querySelector(`[data-k="${k}"][data-v="${v}"]`); if (s) s.focus({ preventScroll: true })
  })
  el.addEventListener('input', e => { if (e.target.dataset.s) put({ [e.target.dataset.s]: +e.target.value }) })
  // grips on the face itself: pull a jaw, a cheekbone, a brow or an eye
  const clamp = v => Math.max(-1, Math.min(1, v))
  const grips = [0, 1].map(i => {
    const g = document.createElement('button'); g.className = 'cd-grip'; g.hidden = true; g.setAttribute('aria-label', i ? 'Pull the left side. Arrow keys work too.' : 'Pull the right side. Arrow keys work too.'); stage.append(g)
    let d = null
    const move = (dx, dy, a0, b0) => { const t = at.shape, [a, b, f] = c.pull[GRIP[t]]; put({ [a]: clamp(a0 + dx * (i ? 1 : -1) * (t === 'brow' ? .7 : 1)), [b]: clamp(b0 - dy * f) }); for (const k of [a, b]) { const r = el.querySelector(`[data-s="${k}"]`); if (r) r.value = c.get()[k] } }
    g.onpointerdown = e => { const [a, b] = c.pull[GRIP[at.shape]], S = c.get(); d = { x: e.clientX, y: e.clientY, a: S[a], b: S[b] }; g.setPointerCapture(e.pointerId); e.stopPropagation() }
    g.onpointermove = e => { if (d) move((e.clientX - d.x) / 70, (e.clientY - d.y) / 70, d.a, d.b) }
    g.onpointerup = g.onpointercancel = () => { d = null }
    g.onkeydown = e => { const m = { ArrowLeft: [-.1, 0], ArrowRight: [.1, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key]; if (!m) return; e.preventDefault(); const [a, b] = c.pull[GRIP[at.shape]], S = c.get(); move(m[0], m[1], S[a], S[b]) }
    return g
  })
  return {
    show(s, tab) { step = s; if (tab) at[s] = tab; el.hidden = false; draw() },
    hide() { step = null; el.hidden = true; grips.forEach(g => { g.hidden = true }) },
    refresh() { if (step) draw(true) },
    get step() { return step },
    frame() {
      if (step !== 'shape' || !GRIP[at.shape]) return
      const p = c.spot(GRIP[at.shape]); if (!p) return
      p.forEach((v, i) => { const q = project(v); grips[i].hidden = !q; if (q) grips[i].style.transform = `translate(${q[0] - 24}px,${q[1] - 24}px)` })
    },
  }
}
