// Reusable touch-first cultivation card (UI_COVENANT: element = frame colour, altitude = border, one card at a time,
// no dashboard, no form grid). A surface mounts it with a store getter/setter and gets back events through callbacks.
// Frame colours are the ELEMENT_TOKENS frames in src/lib/ui/card-tokens.ts.
import * as C from './core.js'
import { practiceFor } from './registry.js'

export const FRAME = { fire: '#c1392b', water: '#1a3a5c', wood: '#4a7c59', metal: '#8e9aab', earth: '#b5651d' }
const NAME = { wood: 'Joy', fire: 'Anger', earth: 'Neutrality', metal: 'Fear', water: 'Sadness' }
const SAT = { wood: 'Bliss', fire: 'Triumph', earth: 'Peace', metal: 'Wonder', water: 'Poignance' }
const h = (t, a = {}, ...k) => { const e = document.createElement(t); for (const [x, v] of Object.entries(a)) x === 'class' ? (e.className = v) : x.startsWith('on') ? (e[x] = v) : e.setAttribute(x, v); for (const c of k.flat()) e.append(c); return e }

export const CSS = `
.cc{--ink:#2b2118;--paper:#f6eedb;font:16px/1.4 system-ui,sans-serif;color:var(--ink)}
.cc *{box-sizing:border-box}
.cc .card{background:var(--paper);border:3px solid var(--frame,#8e9aab);border-radius:16px;padding:14px;box-shadow:0 0 0 3px #fff6 inset}
.cc .card.sat{border-style:double;border-width:6px}
.cc h2{font-size:1.05rem;margin:0 0 6px}.cc p{margin:6px 0}.cc .small{font-size:.8rem;opacity:.75}
.cc .row{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.cc .chip,.cc .btn{min-height:44px;min-width:44px;border-radius:22px;border:2px solid var(--ink);background:#fffaf0;font:inherit;font-weight:700;padding:0 14px;cursor:pointer;color:var(--ink)}
.cc .chip[aria-pressed=true]{background:var(--ink);color:var(--paper)}
.cc .btn.go{background:#2f6f6a;color:#f6eedb;border-color:#f6eedb;outline:2px solid #2f6f6a}
.cc .btn[disabled]{opacity:.4}
.cc textarea,.cc input{width:100%;min-height:72px;border-radius:12px;border:2px solid var(--ink);padding:8px 10px;font:inherit;background:#fffdf6}
.cc .tag{display:inline-block;border-radius:10px;padding:1px 8px;font-size:.72rem;border:1px solid var(--ink);margin-left:6px}
.cc .tag.exp{background:#e09a3e}
.cc .done{border-left:4px solid #2f6f6a;padding-left:8px;margin:4px 0;font-size:.85rem}
`

/**
 * mount(root, { actor, getStore, setStore, creationId, onCertified, onExit })
 * Persistence and rev stay with the surface: setStore(next) is called after every accepted change.
 */
export function mount(root, o) {
  root.classList.add('cc')
  const st = document.createElement('style'); st.textContent = CSS; root.before(st)
  let msg = '', n = 0; const skipped = new Set()
  const key = () => `ui-${Date.now().toString(36)}-${++n}`
  const S = () => o.getStore()
  const cr = () => S().creations[o.creationId]
  const run = (fn) => { const r = fn(S(), o.actor, key(), S().rev); if (r.ok) { o.setStore(r.store); msg = '' } else msg = r.why; draw(); return r }
  const pick = (title, list, label, _unused, many = true, cur = []) => {
    let sel = [...cur]
    const row = h('div', { class: 'row', role: 'group', 'aria-label': title })
    for (const e of list) {
      const b = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(sel.includes(e)), style: `border-color:${FRAME[e] || '#2b2118'}` }, label(e))
      b.onclick = () => { sel = many ? (sel.includes(e) ? sel.filter((x) => x !== e) : [...sel, e]) : [e]; for (const x of row.children) x.setAttribute('aria-pressed', String(sel.includes(x.dataset.e))); }
      b.dataset.e = e; row.append(b)
    }
    return { row, get: () => sel }
  }

  function draw() {
    const c = cr(); root.replaceChildren()
    if (!c) return
    const eff = C.effectiveAnswers(S(), c.id)
    const rounds = c.rounds
    const live = rounds.find((r) => r.status === 'practicing')
    const reported = rounds.slice().reverse().find((r) => r.status === 'reported' && !skipped.has(r.id))
    const lastEl = ((eff.q2 && eff.q2.value) || [])[0]
    const card = h('div', { class: 'card' + (live || reported ? ' sat' : ''), style: `--frame:${FRAME[lastEl] || '#8e9aab'}` })
    card.append(h('h2', {}, c.title), h('p', { class: 'small' }, c.parentId ? `Inside: ${S().creations[c.parentId].title}` : 'A creation of yours. Private.'))
    for (const r of rounds.filter((x) => x.status === 'saved')) card.append(h('div', { class: 'done' }, `Round saved as BAR${r.mintId ? ' · simulated coin linked' : ''}`))
    if (msg) card.append(h('p', { role: 'alert' }, msg))

    if (live) {                                   // practicing: ask, then report
      const p = practiceFor(live.practiceId)
      card.append(h('p', {}, p.prompt), h('p', { class: 'small' }, p.canonical ? 'A canonical practice.' : 'An experimental practice, tried once. Not canon.'))
      const t = h('textarea', { 'aria-label': 'What you noticed', placeholder: 'What did you notice, in your own words? Mixed is fine.' })
      const sat = pick('Now feeling', ['wood', 'fire', 'earth', 'metal', 'water'], (e) => SAT[e], null)
      const dis = pick('Still feeling', ['wood', 'fire', 'earth', 'metal', 'water'], (e) => NAME[e], null)
      card.append(t, h('p', { class: 'small' }, 'Wanted feelings you notice now:'), sat.row, h('p', { class: 'small' }, 'Feelings still here:'), dis.row)
      const out = (id, label, go) => { const b = h('button', { class: 'btn' + (go ? ' go' : ''), type: 'button' }, label); b.onclick = () => run((s, a, k, rev) => C.report(s, a, c.id, live.id, { observation: t.value, satisfied: sat.get(), dissatisfied: dis.get(), outcome: id }, k, rev)); return b }
      card.append(h('div', { class: 'row' }, out('shift_confirmed', 'Something moved', true), out('partial', 'A little'), out('no_shift', 'Nothing moved'), out('declined', 'Rather not say')))
    } else if (reported) {                         // reported: BAR is the player's call
      card.append(h('p', {}, 'Your words stay yours. Save them as a BAR only if you want to.'))
      const save = h('button', { class: 'btn go', type: 'button' }, 'Save as a BAR'); if (reported.outcome === 'declined') save.disabled = true
      save.onclick = () => run((s, a, k, rev) => C.saveBar(s, a, c.id, reported.id, { confirm: true }, k, rev))
      const skip = h('button', { class: 'btn', type: 'button' }, 'Not now'); skip.onclick = () => { skipped.add(reported.id); draw() }
      card.append(h('div', { class: 'row' }, save, skip))
    } else {                                       // open: unpack what you choose, then choose a move
      const have = (q) => eff[q] && eff[q].value
      const desired = pick('Wanted feelings', ['wood', 'fire', 'earth', 'metal', 'water'], (e) => SAT[e], null, true, have('q2') || [])
      const current = pick('Felt now', ['wood', 'fire', 'earth', 'metal', 'water'], (e) => NAME[e], null, true, have('q4') || [])
      const setF = h('button', { class: 'btn', type: 'button' }, 'Set these feelings')
      setF.onclick = () => { if (desired.get().length && !run((s, a, k, rev) => C.answer(s, a, c.id, 'q2', desired.get(), k, rev)).ok) return; if (current.get().length) run((s, a, k, rev) => C.answer(s, a, c.id, 'q4', current.get(), k, rev)) }
      const inh = ['q2', 'q4'].some((q) => eff[q] && eff[q].inherited)
      card.append(h('p', {}, 'How will you feel when this is true?'), desired.row, h('p', {}, 'How does it feel right now?'), current.row, h('div', { class: 'row' }, setF), inh ? h('p', { class: 'small' }, 'Some answers come from the creation this sits inside. Change them any time.') : '')
      const moves = C.availableMoves(S(), c.id)
      if (moves.length) card.append(h('p', {}, 'Moves that start where you are and reach what you want:'))
      for (const m of moves) {
        const exp = m.practices.filter((p) => !p.canonical)
        const mk = (pid, label, tag) => { const b = h('button', { class: 'btn', type: 'button' }, label, tag ? h('span', { class: 'tag exp' }, 'experimental') : ''); b.onclick = () => run((s, a, k, rev) => C.startRound(s, a, c.id, m.id, pid, k, rev)); return b }
        card.append(h('div', { class: 'row' }, mk(`canon:${m.id}`, m.name), ...exp.map((p) => mk(p.id, `${m.name}: ${practiceFor(p.id).name} prompt`, true))))
      }
      if (!moves.length && have('q2') && have('q4')) card.append(h('p', { class: 'small' }, 'No move links those feelings. Change one set and look again.'))
      // action certification is its own act, never a side effect of insight
      if (c.rounds.some((r) => r.status === 'saved' || r.status === 'reported') && o.certify) {
        const a = h('input', { 'aria-label': 'The action you took', maxlength: 120, placeholder: o.certify.placeholder || 'The aligned action you took (separate from how you feel)' })
        const b = h('button', { class: 'btn go', type: 'button' }, o.certify.label || 'I took the action')
        b.onclick = () => { const r = run((s, ac, k, rev) => C.certifyAction(s, ac, c.id, { actionRef: a.value, confirm: true }, k, rev)); if (r.ok && o.onCertified) o.onCertified(C.evidenceFor(S(), c.id)) }
        card.append(h('hr'), h('p', { class: 'small' }, 'Feeling something move is not the same as acting. Certify the action here when you have taken it.'), a, h('div', { class: 'row' }, b))
      }
    }
    if (o.onExit) { const x = h('button', { class: 'btn', type: 'button' }, o.exitLabel || 'Back'); x.onclick = o.onExit; card.append(h('div', { class: 'row' }, x)) }
    root.append(card)
  }
  draw()
  return { draw }
}
