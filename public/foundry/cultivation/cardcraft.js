// Cultivation Cardcraft 001: the touch-first card sequence on the shared core (store record
// cultivation-cardcraft-art-direction-001). Six scenes: plant, want, feel, moves, practice, BAR. The player opens the
// questions they choose from the seal row; nothing forces all six. Look: the warm dusk card face Wendell chose on
// cultivate-cards-look-1 (B) with the element frames of src/lib/ui/card-tokens.ts; altitude is the border (UI_COVENANT).
// Simulated coins only; no wallet, no price, no language model.
import * as C from './core.js'
import { practiceFor } from './registry.js'
import { ELEMENTS, GLYPH, FAMILY, feelingsFor, feelingOf } from './feelings.js'

// Allyship domains: ids from src/actions/campaign-home.ts, labels from .specify/specs/allyship-deck (record v0-2).
export const DOMAIN_LABEL = { SKILLFUL_ORGANIZING: 'Organize Skillfully', RAISE_AWARENESS: 'Raise Awareness', DIRECT_ACTION: 'Take Direct Action', GATHERING_RESOURCES: 'Gather Resources' }
// Reservations: the contract's six, in its own words.
export const RESERVATION_SAYS = { not_good_enough: "I'm not good enough", not_worthy: "I'm not worthy", dont_belong: "I don't belong", insignificant: "I'm insignificant", not_ready: "I'm not ready", not_capable: "I'm not capable" }
const FAMILY_WORD = { generative: 'generative', control: 'control', transcend: 'transcend' }
const SEALS = [['q1', 'Creation'], ['q2', 'Want'], ['q3', 'Domains'], ['q4', 'Feel'], ['q5', 'Why'], ['q6', 'Doubts']]
const SCENE_OF = { q1: 'seed', q2: 'want', q3: 'want', q4: 'feel', q5: 'feel', q6: 'feel' }

const h = (t, a = {}, ...k) => {
  const e = document.createElement(t)
  for (const [x, v] of Object.entries(a)) {
    if (v === null || v === undefined || v === false) continue
    if (x === 'class') e.className = v
    else if (x.startsWith('on')) e[x] = v
    else if (x === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) e.style.setProperty(sk, sv)
    else e.setAttribute(x, v === true ? '' : v)
  }
  for (const c of k.flat()) if (c !== null && c !== undefined && c !== false) e.append(c)
  return e
}
const elVars = (el) => ({ '--frame': `var(--ui-${el})`, '--glow': `var(--ui-${el}-glow)` })
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false } }

/**
 * mount(root, { actor, getStore, setStore, storyboard, view })
 * view: { scene, creationId } – the surface may set it (storyboard frames); the card keeps it afterwards.
 */
export function mount(root, o) {
  let msg = '', n = 0, coin = null
  const v = { scene: 'seed', creationId: null, draft: {}, ...(o.view || {}) }
  const S = () => o.getStore()
  const key = () => `cc-${Date.now().toString(36)}-${++n}`
  const cr = () => (v.creationId ? S().creations[v.creationId] : null)
  const run = (fn) => { const r = fn(S(), o.actor, key(), S().rev); if (r.ok) { o.setStore(r.store); msg = '' } else msg = r.why; return r }
  const eff = () => (cr() ? C.effectiveAnswers(S(), v.creationId) : {})
  const val = (q) => { const e = eff()[q]; return e ? e.value : undefined }
  const go = (scene) => { v.scene = scene; msg = ''; draw(); root.scrollIntoView?.({ block: 'start' }); window.scrollTo?.(0, 0) }

  // ---------- small parts ----------
  const chip = (label, pressed, onclick, { el, cls = '', title, describedBy } = {}) =>
    h('button', { type: 'button', class: `chip ${cls}`, 'aria-pressed': String(!!pressed), title, 'aria-describedby': describedBy, style: el ? elVars(el) : null, onclick }, label)
  const btn = (label, onclick, { primary, disabled, cls = '', label: aria } = {}) =>
    h('button', { type: 'button', class: `btn ${primary ? 'primary' : ''} ${cls}`, disabled: !!disabled, 'aria-label': aria, onclick }, label)
  const draftNote = () => o.storyboard ? h('p', { class: 'draft-note' }, 'Fixture words, written by an agent for this storyboard. Not yours, not canon.') : null

  function seals() {
    const c = cr(); if (!c) return null
    const answered = new Set(Object.keys(eff()))
    return h('nav', { class: 'seals', 'aria-label': 'Questions you can open, in any order' },
      SEALS.map(([q, label], i) => h('button', {
        type: 'button', class: `seal ${answered.has(q) ? 'on' : ''}`, 'aria-label': `${label}${answered.has(q) ? ', answered' : ', open'}`,
        'aria-current': SCENE_OF[q] === v.scene ? 'step' : null, onclick: () => go(SCENE_OF[q]),
      }, h('span', { class: 'n' }, String(i + 1)), h('span', { class: 'l' }, label))))
  }
  function header() {
    const c = cr()
    return h('header', { class: 'top' },
      h('p', { class: 'kicker' }, 'Cultivation', h('span', { class: 'where' }, o.worldLabel || 'Standalone page · no world attached')),
      c ? h('h1', { class: 'title named' }, c.title) : h('h1', { class: 'title' }, 'A new creation'),
      c && c.parentId ? h('p', { class: 'sub' }, `Inside: ${S().creations[c.parentId].title}`) : null,
      seals())
  }
  // Mixed feelings across many elements: a row per element family, glyph first, the player's exact words as chips.
  function familyRows(state, picked, onToggle) {
    return h('div', { class: 'families', role: 'group', 'aria-label': state === 'satisfied' ? 'Wanted feelings' : 'Feelings felt now' },
      ELEMENTS.map((el) => {
        const any = picked.some((p) => feelingOf(p, state)?.element === el)
        return h('div', { class: `family ${state} ${any ? 'lit' : ''}`, style: elVars(el) },
          h('div', { class: 'glyph', 'aria-hidden': 'true' }, GLYPH[el]),
          h('div', { class: 'fam-body' },
            h('p', { class: 'fam-name' }, FAMILY[el][state], h('span', { class: 'fam-ch' }, FAMILY[el].channel)),
            h('div', { class: 'chips' }, feelingsFor(state, el).map((f) => chip(f.label, picked.includes(f.id), () => onToggle(f.id), { el })))))
      }))
  }
  const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  function dock(...kids) { return h('div', { class: 'dock' }, h('div', { class: 'dock-in' }, ...kids)) }

  // ---------- scenes ----------
  function seed() {
    const c = cr()
    const t = h('textarea', { class: 'hand', id: 'cc-q1', rows: 3, maxlength: 140, 'aria-label': 'What experience do you want to create?', placeholder: 'In your own words…' })
    t.value = v.draft.q1 ?? (c ? (val('q1') || c.title) : '')
    t.oninput = () => { v.draft.q1 = t.value }
    const plant = () => {
      const text = t.value.trim()
      if (!c) {
        const r = run((s, a, k) => C.createCreation(s, a, { title: text }, k))
        if (!r.ok) return draw()
        v.creationId = r.id
      }
      if (text && run((s, a, k, rev) => C.answer(s, a, v.creationId, 'q1', text, k, rev)).ok) { delete v.draft.q1; go('want') } else draw()
    }
    return [
      h('section', { class: 'scrap', 'aria-labelledby': 'cc-q1-l' },
        h('p', { class: 'scrap-tag' }, 'Seed · not a card yet'),
        h('label', { id: 'cc-q1-l', for: 'cc-q1', class: 'ask' }, 'What experience do you want to create?'),
        t,
        h('p', { class: 'note' }, 'Private to you. Nothing here is asked twice: every answer can change later.')),
      draftNote(),
      dock(btn(c ? 'Keep this name' : 'Plant this creation', plant, { primary: true })),
    ]
  }

  function want() {
    let q2 = v.draft.q2 ?? [...(val('q2') || [])]
    const q3 = v.draft.q3 ?? { ...(val('q3') || { primaryDomain: null, supportDomains: [] }) }
    q3.supportDomains = [...(q3.supportDomains || [])]
    const save = () => {
      if (!q2.length) { msg = 'Pick at least one feeling you want, or open another question'; return draw() }
      if (!run((s, a, k, rev) => C.answer(s, a, v.creationId, 'q2', q2, k, rev)).ok) return draw()
      if (q3.primaryDomain || q3.text) { if (!run((s, a, k, rev) => C.answer(s, a, v.creationId, 'q3', q3, k, rev)).ok) return draw() }
      delete v.draft.q2; delete v.draft.q3; go(val('q4') ? 'moves' : 'feel')
    }
    const rows = familyRows('satisfied', q2, (id) => { q2 = toggle(q2, id); v.draft.q2 = q2; draw() })
    const dom = (field) => h('div', { class: 'chips domains', role: 'group', 'aria-label': field === 'primary' ? 'Main domain' : 'Supporting domains' },
      Object.entries(DOMAIN_LABEL).map(([id, label]) => {
        const on = field === 'primary' ? q3.primaryDomain === id : q3.supportDomains.includes(id)
        const off = field === 'support' && q3.primaryDomain === id
        return h('button', { type: 'button', class: 'chip dom', 'aria-pressed': String(on), disabled: off, onclick: () => {
          if (field === 'primary') { q3.primaryDomain = on ? null : id; q3.supportDomains = q3.supportDomains.filter((d) => d !== id) }
          else q3.supportDomains = toggle(q3.supportDomains, id)
          v.draft.q3 = q3; draw()
        } }, label)
      }))
    return [
      h('h2', { class: 'ask' }, 'How will you feel when you get this?'),
      h('p', { class: 'note' }, 'Pick the exact words. More than one is fine.'),
      rows,
      h('section', { class: 'card neutral domains-card', 'aria-labelledby': 'cc-q3-l' },
        h('h3', { id: 'cc-q3-l', class: 'card-title' }, 'Where does this creation live?'),
        h('p', { class: 'note' }, 'Allyship domains. Optional; change them any time.'),
        h('p', { class: 'mini' }, 'Main'), dom('primary'),
        h('p', { class: 'mini' }, 'Also needs support from'), dom('support')),
      draftNote(),
      dock(btn('Back', () => go('seed')), btn(val('q4') ? 'See the moves' : 'Next: how it feels now', save, { primary: true })),
    ]
  }

  function feel() {
    let q4 = v.draft.q4 ?? [...(val('q4') || [])]
    const q5 = v.draft.q5 ?? { ...(val('q5') || {}) }
    let q6 = v.draft.q6 ?? (val('q6') === 'none' ? 'none' : [...(val('q6') || [])])
    const save = () => {
      if (!q4.length) { msg = 'Pick at least one feeling that is here now'; return draw() }
      if (!run((s, a, k, rev) => C.answer(s, a, v.creationId, 'q4', q4, k, rev)).ok) return draw()
      const objs = Object.fromEntries(q4.map((id) => [`dissatisfied:${id}`, (q5[`dissatisfied:${id}`] || '').trim()]).filter(([, t]) => t))
      if (Object.keys(objs).length && !run((s, a, k, rev) => C.answer(s, a, v.creationId, 'q5', objs, k, rev)).ok) return draw()
      if ((q6 === 'none' || q6.length) && !run((s, a, k, rev) => C.answer(s, a, v.creationId, 'q6', q6, k, rev)).ok) return draw()
      delete v.draft.q4; delete v.draft.q5; delete v.draft.q6
      go(val('q2') ? 'moves' : 'want')
    }
    const rows = familyRows('dissatisfied', q4, (id) => { q4 = toggle(q4, id); v.draft.q4 = q4; draw() })
    // One small card per exact feeling, asked through its element's logic (Q5). Two Metal feelings get two cards.
    const objects = q4.map((id) => {
      const f = feelingOf(id, 'dissatisfied'); const k = `dissatisfied:${id}`
      const t = h('textarea', { class: 'hand line', rows: 2, 'aria-label': `${f.label}: ${FAMILY[f.element].askDis}`, maxlength: 140, placeholder: 'Optional, in your words' })
      t.value = q5[k] || ''
      t.oninput = () => { q5[k] = t.value; v.draft.q5 = q5 }
      return h('div', { class: 'card dissatisfied why', style: elVars(f.element) },
        h('p', { class: 'why-head' }, h('span', { class: 'glyph sm', 'aria-hidden': 'true' }, GLYPH[f.element]), h('strong', {}, f.label), h('span', { class: 'fam-ch' }, `${FAMILY[f.element].dissatisfied} logic`)),
        h('p', { class: 'why-ask' }, FAMILY[f.element].askDis, h('span', { class: 'draft-tag', title: 'The contract marks this ask agent-draft' }, 'draft ask')),
        t)
    })
    const res = h('div', { class: 'chips', role: 'group', 'aria-label': 'Reservations' },
      Object.entries(RESERVATION_SAYS).map(([id, says]) => chip(says, q6 !== 'none' && q6.includes(id), () => { q6 = q6 === 'none' ? [id] : toggle(q6, id); v.draft.q6 = q6; draw() }, { cls: 'res' })),
      chip('None of these', q6 === 'none', () => { q6 = q6 === 'none' ? [] : 'none'; v.draft.q6 = q6; draw() }, { cls: 'res' }))
    return [
      h('h2', { class: 'ask' }, 'How does it feel to live here now?'),
      h('p', { class: 'note' }, 'The exact feelings, even the ones that pull two ways.'),
      rows,
      objects.length ? h('h3', { class: 'ask sm' }, 'What would have to be true to feel this way?') : null,
      ...objects,
      h('section', { class: 'card neutral res-card', 'aria-labelledby': 'cc-q6-l' },
        h('h3', { id: 'cc-q6-l', class: 'card-title' }, 'Any reservations about your creation?'),
        h('p', { class: 'note' }, 'Optional. Skip it, pick some, or say none.'), res),
      draftNote(),
      dock(btn('Back', () => go('want')), btn(val('q2') ? 'See the moves' : 'Next: what you want', save, { primary: true })),
    ]
  }

  function moves() {
    const ms = C.availableMoves(S(), v.creationId)
    const q2 = val('q2') || [], q4 = val('q4') || []
    const words = (picks, state, el) => picks.map((p) => feelingOf(p, state)).filter((f) => f && f.element === el).map((f) => f.label)
    const cards = ms.map((m) => {
      const from = words(q4, 'dissatisfied', m.from), to = words(q2, 'satisfied', m.to)
      const exps = m.practices.filter((p) => !p.canonical).map((p) => practiceFor(p.id))
      const start = (pid) => { const r = run((s, a, k, rev) => C.startRound(s, a, v.creationId, m.id, pid, k, rev)); if (r.ok) { v.roundId = r.roundId; go('practice') } else draw() }
      return h('article', { class: 'card neutral move', style: elVars(m.to), 'aria-label': `${m.name}: ${from.join(', ')} toward ${to.join(', ')}` },
        h('div', { class: 'move-head' },
          h('div', {},
            h('h3', { class: 'card-title' }, m.name),
            h('p', { class: 'move-line' }, `${from.join(', ')} toward ${to.join(', ')}`),
            h('p', { class: 'move-fam' }, `${FAMILY_WORD[m.family]} · ${FAMILY[m.from].dissatisfied} to ${FAMILY[m.to].satisfied}`)),
          h('div', { class: 'pair', 'aria-hidden': 'true' },
            h('span', { class: 'g', style: elVars(m.from) }, GLYPH[m.from]), h('span', { class: 'arrow' }, '→'), h('span', { class: 'g', style: elVars(m.to) }, GLYPH[m.to]))),
        h('div', { class: 'move-acts' },
          btn('Play this move', () => start(`canon:${m.id}`), { label: `Play ${m.name}` }),
          ...exps.filter((p) => p.available).map((p) => h('button', { type: 'button', class: 'btn exp', onclick: () => start(p.id), 'aria-label': `Try the ${p.name} fixture prompt, experimental` }, 'Try the fixture prompt', h('span', { class: 'tag' }, 'experimental')))))
    })
    return [
      h('h2', { class: 'ask' }, 'Moves from where you are to what you want'),
      h('p', { class: 'note' }, ms.length ? 'Each starts in a feeling you named and lands in one you want.' : 'No move links those feelings yet. Change one set from the seals above.'),
      ...cards,
      dock(btn('Change feelings', () => go('feel')), btn('Back to the creation', () => go('want'))),
    ]
  }

  function practice() {
    const c = cr(); const live = c.rounds.find((r) => r.status === 'practicing')
    if (!live) return moves()
    const p = practiceFor(live.practiceId); const m = S().moveTable.moves.find((x) => x.id === live.moveId)
    const q2 = val('q2') || [], q4 = val('q4') || []
    const d = v.draft.report ?? (v.draft.report = { text: '', sat: [], dis: [] })
    const t = h('textarea', { class: 'hand', id: 'cc-obs', rows: 3, maxlength: 600, 'aria-label': 'What you noticed', placeholder: 'What did you notice? Mixed is fine.' })
    t.value = d.text; t.oninput = () => { d.text = t.value }
    const set = (state, id) => { if (state === 'sat') d.sat = toggle(d.sat, id); else d.dis = toggle(d.dis, id); draw() }
    const out = (id, label, primary) => btn(label, () => { const r = run((s, a, k, rev) => C.report(s, a, c.id, live.id, { observation: d.text, satisfied: d.sat, dissatisfied: d.dis, outcome: id }, k, rev)); if (r.ok) { delete v.draft.report; v.barText = null; go('bar') } else draw() }, { primary })
    return [
      h('article', { class: 'card neutral practice active', style: elVars(m.to) },
        h('p', { class: 'mini' }, `${m.name} · ${p.canonical ? 'canonical practice' : 'experimental fixture, tried once, not canon'}`),
        h('div', { class: 'pair big', 'aria-hidden': 'true' }, h('span', { class: 'g', style: elVars(m.from) }, GLYPH[m.from]), h('span', { class: 'arrow' }, '→'), h('span', { class: 'g', style: elVars(m.to) }, GLYPH[m.to])),
        h('p', { class: 'prompt' }, p.prompt),
        h('label', { for: 'cc-obs', class: 'mini' }, 'Your words'), t),
      h('section', { class: 'card neutral now-card', 'aria-labelledby': 'cc-now-l' },
        h('h3', { id: 'cc-now-l', class: 'card-title' }, 'What is here now?'),
        h('p', { class: 'note' }, 'Both can be true at once.'),
        h('p', { class: 'mini' }, 'Wanted, arriving'),
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Wanted feelings here now' }, q2.map((id) => { const f = feelingOf(id, 'satisfied'); return chip(f.label, d.sat.includes(id), () => set('sat', id), { el: f.element }) })),
        h('p', { class: 'mini' }, 'Still here'),
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Feelings still here' }, q4.map((id) => { const f = feelingOf(id, 'dissatisfied'); return chip(f.label, d.dis.includes(id), () => set('dis', id), { el: f.element, cls: 'still' }) }))),
      draftNote(),
      dock(h('div', { class: 'grid2' }, out('shift_confirmed', 'Something moved', true), out('partial', 'A little'), out('no_shift', 'Nothing moved'), out('declined', 'Rather not say'))),
    ]
  }

  function bar() {
    const c = cr()
    const r = c.rounds.slice().reverse().find((x) => x.status === 'reported' || x.status === 'saved')
    if (!r) return moves()
    const m = S().moveTable.moves.find((x) => x.id === r.moveId)
    const saved = r.status === 'saved'
    const fs = r.feelings || { satisfied: [], dissatisfied: [] }
    const tags = [...fs.satisfied.map((id) => [feelingOf(id, 'satisfied'), 'now']), ...fs.dissatisfied.map((id) => [feelingOf(id, 'dissatisfied'), 'still'])]
      .filter(([f]) => f).map(([f, w]) => h('span', { class: `ftag ${w}`, style: elVars(f.element) }, `${w === 'now' ? '' : 'still '}${f.label}`))
    const OUT = { shift_confirmed: 'Something moved', partial: 'A little', no_shift: 'Nothing moved', declined: 'Rather not say' }
    let words
    if (saved) words = h('p', { class: 'hand said' }, S().bars[r.barId].text)
    else if (r.outcome === 'declined') words = h('p', { class: 'note' }, 'You chose not to say. Nothing is kept, and that is a whole round.')
    else { words = h('textarea', { class: 'hand', rows: 3, maxlength: 600, 'aria-label': 'Your BAR, editable before you keep it' }); words.value = v.barText ?? r.observation; words.oninput = () => { v.barText = words.value } }
    const mint = r.mintId ? S().mints.find((x) => x.id === r.mintId) : null
    const keep = () => { const x = run((s, a, k, rev) => C.saveBar(s, a, c.id, r.id, { confirm: true, text: v.barText ?? '' }, k, rev)); if (x.ok) { v.barText = null; coin = x.mint ? 'rise' : null } draw() }
    const card = h('article', { class: `card ${saved ? 'satisfied' : 'neutral'} barcard ${coin === 'rise' ? 'ritual' : ''}`, style: elVars(m.to) },
      h('div', { class: 'bar-head' }, h('p', { class: 'mini' }, saved ? 'Cultivated BAR · private' : 'Your BAR, before you keep it'),
        h('span', { class: 'pair', 'aria-hidden': 'true' }, h('span', { class: 'g', style: elVars(m.from) }, GLYPH[m.from]), h('span', { class: 'arrow' }, '→'), h('span', { class: 'g', style: elVars(m.to) }, GLYPH[m.to]))),
      h('h3', { class: 'card-title' }, m.name),
      h('p', { class: 'move-fam' }, `${OUT[r.outcome]}${r.canonical ? '' : ' · experimental fixture'}`),
      words,
      tags.length ? h('div', { class: 'ftags' }, tags) : null)
    const coinScene = saved && mint ? h('div', { class: `coin-scene ${coin === 'rise' && !reduced() ? 'rise' : 'rest'}`, role: 'img', 'aria-label': 'A simulated vibeulon, linked to this BAR, drops into your pouch' },
      coinSvg(m.to), pouchSvg(), h('p', { class: 'coin-cap' }, 'One simulated vibeulon, linked to this BAR. No wallet was touched.')) : null
    const acts = saved || r.outcome === 'declined'
      ? [btn(`Back to ${c.parentId ? S().creations[c.parentId].title : 'the creation'}`, () => go('want')), btn('Another round', () => go('moves'), { primary: true })]
      : [btn('Not now', () => go('moves')), btn('Keep as a BAR', keep, { primary: true })]
    return [card, coinScene, saved && !mint ? h('p', { class: 'note' }, 'BAR kept. Canonical practice rounds link no coin in this fixture.') : null,
      h('p', { class: 'note' }, 'Your creation stays open. A feeling moving is not the same as acting; that is certified on its own.'),
      draftNote(), dock(...acts)]
  }

  function draw() {
    const c = cr()
    if (!c) v.scene = 'seed'
    const body = { seed, want, feel, moves, practice, bar }[v.scene]()
    root.replaceChildren(h('div', { class: `cc scene-${v.scene}` }, header(), msg ? h('p', { class: 'alert', role: 'alert' }, msg) : null, h('main', { class: 'scene' }, ...body)))
    o.onDraw?.(v)
  }
  draw()
  return { draw, view: v }
}

// Vibeulon: the hex coin of public/between/coin.js (34.6 mm corner to corner, 5.5 mm hole), flat in brass, rimmed in the
// destination element. Drawn in SVG here because this card is 2D; the 3D coin turn stays the hearth's.
function coinSvg(el) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg')
  s.setAttribute('viewBox', '-20 -20 40 40'); s.setAttribute('class', 'coin'); s.setAttribute('aria-hidden', 'true')
  const pts = [...Array(6)].map((_, i) => `${17.3 * Math.cos(i * Math.PI / 3)},${17.3 * Math.sin(i * Math.PI / 3)}`).join(' ')
  s.innerHTML = `<defs><radialGradient id="cg" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#e6c98a"/><stop offset=".55" stop-color="#b8914a"/><stop offset="1" stop-color="#5e4520"/></radialGradient></defs>
  <polygon points="${pts}" fill="url(#cg)" stroke="var(--ui-${el}-glow)" stroke-width="1.6"/>
  <polygon points="${pts}" transform="scale(.78)" fill="none" stroke="#5e4520" stroke-opacity=".55" stroke-width=".8"/>
  <circle r="3.75" fill="#0a0908" stroke="#5e4520" stroke-width=".8"/>`
  return s
}
function pouchSvg() {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg')
  s.setAttribute('viewBox', '0 0 80 64'); s.setAttribute('class', 'pouch'); s.setAttribute('aria-hidden', 'true')
  s.innerHTML = `<path d="M27 26 C10 34 9 60 40 60 C71 60 70 34 53 26 Z" fill="#4a3828" stroke="#b8914a" stroke-width="2"/>
  <path d="M27 26 Q24 14 33 15 Q40 10 47 15 Q56 14 53 26 Z" fill="#5e4520" stroke="#b8914a" stroke-width="1.5"/>
  <path d="M25 26 Q40 31 55 26" fill="none" stroke="#e6c98a" stroke-width="2.5" stroke-linecap="round"/>
  <path d="M50 28 q7 6 4 15 M50 28 q2 8 -1 13" fill="none" stroke="#e6c98a" stroke-width="1.6" stroke-linecap="round"/>`
  return s
}
