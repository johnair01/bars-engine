// Cultivation Cardcraft 001: the touch-first card sequence on the shared core (store record
// cultivation-cardcraft-art-direction-001). Six scenes: plant, want, feel, moves, practice, BAR. The player opens the
// questions they choose from the seal row; nothing forces all six. Look: the warm dusk card face Wendell chose on
// cultivate-cards-look-1 (B) with the element frames of src/lib/ui/card-tokens.ts; altitude is the border (UI_COVENANT).
// Simulated coins only; no wallet, no price, no language model.
// Cardcraft 002 (records cultivation-session-quest-thread-001, cultivation-to-campaign-bridge-001) adds "Done for now"
// on every scene, a creation list with resume, the private thread, a real return to the parent, an exit callback for a
// world adapter, and an optional quest draft made from kept BARs.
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
// The five basic moves (PersonalMoveType, src/lib/quest-grammar/types.ts), as the deck names them.
export const BASIC_MOVE_LABEL = { wakeUp: 'Wake Up', openUp: 'Open Up', cleanUp: 'Clean Up', growUp: 'Grow Up', showUp: 'Show Up' }
export const QUEST_SOURCE_LABEL = { opening: 'An opening I noticed', reservation: 'A reservation to work with', learning: 'Something I need to learn', aligned_action: 'An action I can take' }
const Q_LABEL = Object.fromEntries(SEALS)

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
 * mount(root, { actor, getStore, setStore, storyboard, view, onExit, returnTo, campaign, now })
 * view: { scene, creationId } – the surface may set it (storyboard frames); the card keeps it afterwards.
 * Exit contract (adapter): when the player says Done, the card calls onExit({ reason: 'done_for_now', creationId,
 * parentId, sessionId, returnTo }) with returnTo exactly as the adapter passed it (its scene, pose, camera, target and
 * hand). If onExit returns true the adapter has taken the player back and the card draws nothing more. Otherwise the
 * card stays standalone: a child returns to its parent, a creation returns to the list of creations.
 * campaign: { ref, label } only when the surface has verified the player belongs to that campaign; else null.
 * now: the surface's clock for the session's end time; the core has none.
 */
export function mount(root, o) {
  let msg = '', n = 0, coin = null
  const v = { scene: 'seed', creationId: null, draft: {}, ...(o.view || {}) }
  if (!v.draft) v.draft = {}
  const S = () => o.getStore()
  const key = () => `cc-${Date.now().toString(36)}-${++n}`
  const cr = () => (v.creationId ? S().creations[v.creationId] : null)
  const run = (fn) => { const r = fn(S(), o.actor, key(), S().rev); if (r.ok) { o.setStore(r.store); msg = '' } else msg = r.why; return r }
  const eff = () => (cr() ? C.effectiveAnswers(S(), v.creationId) : {})
  const val = (q) => { const e = eff()[q]; return e ? e.value : undefined }
  const go = (scene) => { v.scene = scene; msg = ''; draw(); root.scrollIntoView?.({ block: 'start' }); window.scrollTo?.(0, 0) }
  const moveName = (id) => (S().moveTable.moves.find((m) => m.id === id) || { name: id }).name
  // What the player has typed or picked and not yet saved, on this screen.
  const screenDraft = () => {
    const d = {}
    for (const [k, x] of Object.entries(v.draft)) if (k !== 'exit' && k !== 'quest' && (Array.isArray(x) ? x.length : x && (typeof x !== 'object' || Object.values(x).some((y) => (Array.isArray(y) ? y.length : String(y ?? '').trim()))))) d[k] = x
    if (v.barText && v.barText.trim()) d.barText = v.barText
    return Object.keys(d).length ? d : null
  }
  // Open a creation where it was left: a kept draft goes back where it was typed; saved rounds are not replayed.
  function resume(id) {
    v.creationId = id; v.draft = {}; v.barText = null
    const c = cr()
    let d = null
    if (c.pendingDraft) { const r = run((s, a, k, rev) => C.takeDraft(s, a, id, k, rev)); d = r.ok ? r.draft : null }
    if (d) { const { barText, ...rest } = d; v.draft = rest; v.barText = barText ?? null }
    const e = eff()
    if (c.rounds.some((r) => r.status === 'practicing')) return go('practice')
    if (c.rounds.some((r) => r.status === 'reported' && r.outcome !== 'declined' && r.observation)) return go('bar')
    if (v.draft.q4 || v.draft.q5 || v.draft.q6) return go('feel')
    if (v.draft.q2 || v.draft.q3) return go('want')
    go(e.q2 && e.q4 ? 'moves' : e.q2 ? 'feel' : 'want')
  }
  const toParent = () => { const c = cr(); if (c && c.parentId) resume(c.parentId); else go('want') }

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
    const away = ['done', 'list', 'thread', 'quest'].includes(v.scene)
    const any = Object.keys(S().creations).length > 0
    const exit = !away && c ? h('button', { type: 'button', class: 'btn exit', onclick: () => { v.from = v.scene; go('done') } }, 'Done for now')
      : !away && !c && any ? h('button', { type: 'button', class: 'btn exit', onclick: () => { v.draft = {}; v.parentForNew = null; go('list') } }, 'Your creations') : null
    const title = v.scene === 'list' ? h('h1', { class: 'title' }, 'Your creations')
      : c ? h('h1', { class: 'title named' }, c.title) : h('h1', { class: 'title' }, v.parentForNew ? 'A creation inside this one' : 'A new creation')
    const parent = c && c.parentId ? S().creations[c.parentId] : v.parentForNew && !c ? S().creations[v.parentForNew] : null
    return h('header', { class: 'top' },
      h('p', { class: 'kicker' }, 'Cultivation', h('span', { class: 'where' }, o.worldLabel || 'Standalone page · no world attached')),
      h('div', { class: 'title-row' }, title, exit),
      parent ? h('p', { class: 'sub' }, `Inside: ${parent.title}`) : null,
      away ? null : seals())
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
        const r = run((s, a, k) => C.createCreation(s, a, { title: text, parentId: v.parentForNew || null }, k))
        if (!r.ok) return draw()
        v.creationId = r.id; v.parentForNew = null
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
      dock(btn('Change feelings', () => go('feel')), cr().parentId ? btn(`Back to ${S().creations[cr().parentId].title}`, toParent) : btn('Back to the creation', () => go('want'))),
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
      ? [btn(`Back to ${c.parentId ? S().creations[c.parentId].title : 'the creation'}`, toParent), btn('Another round', () => go('moves'), { primary: true })]
      : [btn('Not now', () => go('moves')), btn('Keep as a BAR', keep, { primary: true })]
    return [card, coinScene, saved && !mint ? h('p', { class: 'note' }, 'BAR kept. Canonical practice rounds link no coin in this fixture.') : null,
      h('p', { class: 'note' }, 'Your creation stays open. A feeling moving is not the same as acting; that is certified on its own.'),
      draftNote(), dock(...acts)]
  }

  // ---------- Done for now: the session preview ----------
  function done() {
    const c = cr()
    const sm = C.sessionSummary(S(), o.actor, c.id)
    const typed = screenDraft()
    const pending = sm.pending.length > 0 || !!typed
    const d = v.draft.exit ?? (v.draft.exit = { synthesis: '', next: '', drafts: null })
    const syn = h('textarea', { class: 'hand line', rows: 2, maxlength: 600, 'aria-label': 'What this session added up to, optional', placeholder: 'Optional, in your words' })
    syn.value = d.synthesis; syn.oninput = () => { d.synthesis = syn.value }
    const nxt = h('textarea', { class: 'hand line', rows: 1, maxlength: 200, 'aria-label': 'Your next step, optional', placeholder: 'Optional' })
    nxt.value = d.next; nxt.oninput = () => { d.next = nxt.value }
    const OUT = { shift_confirmed: 'something moved', partial: 'a little', no_shift: 'nothing moved', declined: 'rather not say' }
    const ST = { practicing: 'still in your hands', reported: 'reported, not kept yet', saved: 'BAR kept', set_aside: 'set aside' }
    const finish = () => {
      if (pending && !d.drafts) { msg = 'Keep the unfinished words, or let them go'; return draw() }
      const { exit, ...rest } = v.draft
      const draft = d.drafts === 'keep' ? { ...rest, ...(v.barText ? { barText: v.barText } : {}) } : null
      const r = run((s, a, k, rev) => C.endSession(s, a, c.id, { drafts: pending ? d.drafts : undefined, draft: draft && Object.keys(draft).length ? draft : null, synthesis: d.synthesis, next: d.next, at: o.now ? o.now() : null }, k, rev))
      if (!r.ok) return draw()
      const payload = { reason: 'done_for_now', creationId: c.id, parentId: c.parentId, sessionId: r.sessionId || null, returnTo: o.returnTo ?? null }
      v.draft = {}; v.barText = null
      if (o.onExit && o.onExit(payload) === true) return
      if (c.parentId) return resume(c.parentId)
      v.creationId = null; go('list')
    }
    const back = () => { delete v.draft.exit; go(v.from && v.from !== 'done' ? v.from : 'want') }
    const kept = sm.bars.map((b) => {
      const m = S().moveTable.moves.find((x) => x.id === b.moveId)
      return h('li', { class: 'kept', style: m ? elVars(m.to) : null },
        h('p', { class: 'hand said sm' }, b.text),
        h('p', { class: 'note' }, `${moveName(b.moveId)}${b.mint ? ' · one simulated vibeulon linked' : ''}`))
    })
    return [
      h('h2', { class: 'ask' }, 'Done for now?'),
      h('p', { class: 'note' }, 'Your creation stays open. You can come back to it from the list, and nothing you kept is lost.'),
      h('section', { class: 'card neutral', 'aria-labelledby': 'cc-int-l' },
        h('p', { id: 'cc-int-l', class: 'mini' }, 'You set out to create'),
        h('p', { class: 'hand said sm' }, sm.intention),
        h('p', { class: 'mini' }, sm.moves.length ? 'Moves this session' : 'Moves this session: none yet'),
        sm.moves.length ? h('ul', { class: 'plain' }, sm.moves.map((m) => h('li', {}, [moveName(m.moveId), m.outcome ? OUT[m.outcome] : null, m.outcome === 'declined' ? null : ST[m.status]].filter(Boolean).join(' · ')))) : null,
        h('p', { class: 'mini' }, sm.bars.length ? `BARs kept this session (${sm.bars.length})` : 'No BAR kept this session'),
        kept.length ? h('ul', { class: 'plain kept-list' }, kept) : null,
        sm.earlierBars ? h('p', { class: 'note' }, `${sm.earlierBars} more from earlier sessions, still in the thread.`) : null),
      pending ? h('section', { class: 'card dissatisfied pending', 'aria-labelledby': 'cc-pend-l' },
        h('h3', { id: 'cc-pend-l', class: 'card-title' }, 'Something is unfinished'),
        h('p', { class: 'note' }, sm.pending.some((p) => p.status === 'practicing') ? 'A practice is still open, with words you have not reported.' : sm.pending.length ? 'A round is reported but not kept as a BAR.' : 'You typed or picked something on this screen that is not saved.'),
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Unfinished words' },
          chip('Keep it for next time', d.drafts === 'keep', () => { d.drafts = 'keep'; draw() }),
          chip('Let it go', d.drafts === 'discard', () => { d.drafts = 'discard'; draw() }))) : null,
      h('section', { class: 'card neutral', 'aria-labelledby': 'cc-syn-l' },
        h('label', { id: 'cc-syn-l', class: 'mini' }, 'What did this add up to?'), syn,
        h('p', { class: 'mini' }, 'Next step'), nxt,
        h('p', { class: 'note' }, 'Both optional. Private to you.')),
      sm.bars.length || Object.keys(S().bars).some((b) => S().bars[b].creationId === c.id)
        ? h('section', { class: 'card neutral quest-offer' },
          h('p', { class: 'note' }, 'If one of these points to something you want to do, you can make it a quest. You can also just stop here.'),
          btn('Make a quest from these BARs', () => { v.questFrom = 'done'; go('quest') }, { cls: 'wide' })) : null,
      h('p', { class: 'note' }, 'Ending a session finishes nothing else: no coin, no completed quest, no certified action.'),
      dock(btn('Continue', back), btn('Done', finish, { primary: true })),
    ]
  }

  // ---------- the creations list (standalone return) ----------
  function list() {
    const all = Object.values(S().creations)
    const row = (c, depth) => {
      const bars = c.rounds.filter((r) => r.barId).length
      const quests = Object.values(S().quests || {}).filter((q) => q.creationId === c.id).length
      const t = C.threadFor(S(), o.actor, c.id)
      const bits = [`${c.rounds.length} round${c.rounds.length === 1 ? '' : 's'}`, `${bars} BAR${bars === 1 ? '' : 's'} kept`]
      if (quests) bits.push(`${quests} quest draft${quests === 1 ? '' : 's'}`)
      if (t.pendingDraft || t.pending.length) bits.push('unfinished words kept')
      return [h('article', { class: `card neutral crow ${depth ? 'child' : ''}`, 'aria-label': c.title },
        h('h3', { class: 'card-title' }, c.title),
        h('p', { class: 'note' }, `${c.status === 'open' ? 'Open' : 'Closed'} · ${bits.join(' · ')}`),
        t.next ? h('p', { class: 'note' }, `Next: ${t.next}`) : null,
        h('div', { class: 'move-acts' }, btn('Resume', () => resume(c.id), { label: `Resume ${c.title}` }), btn('Thread', () => { v.creationId = c.id; go('thread') }, { label: `Thread of ${c.title}` }))),
        ...all.filter((x) => x.parentId === c.id).flatMap((x) => row(x, depth + 1))]
    }
    return [
      h('p', { class: 'note' }, all.length ? 'Each stays open until you close it. Saves stay in this browser only.' : 'Nothing planted yet.'),
      ...all.filter((c) => !c.parentId).flatMap((c) => row(c, 0)),
      dock(btn('Plant a new creation', () => { v.creationId = null; v.parentForNew = null; v.draft = {}; go('seed') }, { primary: true })),
    ]
  }

  // ---------- the private thread ----------
  function thread() {
    const t = C.threadFor(S(), o.actor, v.creationId)
    if (!t) return list()
    const OUT = { shift_confirmed: 'something moved', partial: 'a little', no_shift: 'nothing moved', declined: 'rather not say' }
    const line = (e) => {
      const r = e.round
      switch (e.kind) {
        case 'planted': return 'Planted the creation'
        case 'answered': return `Answered ${Q_LABEL[e.q]}`
        case 'round': return `Started ${moveName(r.moveId)}${r.canonical ? '' : ' (experimental fixture)'}`
        case 'reported': return `Reported: ${OUT[r.outcome] || r.status}`
        case 'bar': return h('span', {}, `Kept a BAR${e.mintId ? ', one simulated vibeulon linked' : ''}: `, h('span', { class: 'hand inline' }, r.text))
        case 'child': return `Planted inside it: ${S().creations[e.creationId].title}`
        case 'draft_kept': return 'Kept unfinished words for next time'
        case 'draft_set_aside': return 'Let unfinished words go'
        case 'certified': return 'Certified an action'
        case 'quest': return `Drafted a quest: ${S().quests[e.questId].title}`
        case 'quest_revised': return `Changed the quest: ${S().quests[e.questId].title}`
        default: return e.kind
      }
    }
    const sessions = t.sessions.map((x) => h('li', { class: 'session' },
      h('p', { class: 'mini' }, `Session ${x.n} · ${x.open ? 'open now' : 'done for now'}${x.endedAt ? ` · ${x.endedAt}` : ''}`),
      h('ol', { class: 'events' }, x.events.map((e) => h('li', {}, line(e)))),
      x.synthesis ? h('p', { class: 'hand said sm' }, x.synthesis) : null,
      x.next ? h('p', { class: 'note' }, `Next: ${x.next}`) : null))
    const camps = C.campaignFor(S(), o.actor, t.creation.id) || []
    return [
      h('p', { class: 'note' }, 'Private: only you see this thread and the words in it.'),
      h('section', { class: 'card neutral' },
        h('p', { class: 'mini' }, t.quest ? 'Quest' : t.label),
        h('p', { class: 'note' }, t.quest ? t.quest.id : 'No quest is attached to this creation. A quest draft below is yours, not on the server.'),
        h('p', { class: 'note' }, t.evidence.certified ? 'An action is certified for this creation.' : 'No action certified. Nothing here is completed.')),
      ...camps.map((cp) => h('section', { class: 'card neutral campaign', 'aria-label': cp.label },
        h('p', { class: 'mini' }, cp.local ? 'Campaign · local draft, in this browser only' : 'Campaign'),
        h('h3', { class: 'card-title' }, cp.label),
        h('ol', { class: 'events' }, cp.quests.map((q) => h('li', {},
          h('strong', {}, q.title), h('br'), `Done when: ${q.completionConditions[0]}`, h('br'),
          h('span', { class: 'note' }, `${BASIC_MOVE_LABEL[q.moveType]} · from ${q.sourceBarIds.length} BAR${q.sourceBarIds.length === 1 ? '' : 's'}${q.relatesTo.length ? ` · related to ${S().quests[q.relatesTo[0]].title}` : ''} · draft, not started`)))))),
      t.earlier.length ? h('section', { class: 'card neutral' }, h('p', { class: 'mini' }, 'Before sessions were kept'),
        h('ol', { class: 'events' }, t.earlier.map((r) => h('li', {}, `${moveName(r.moveId)} · ${OUT[r.outcome] || r.status}${r.barId ? ' · BAR kept' : ''}`)))) : null,
      t.sessions.length ? h('ol', { class: 'sessions' }, sessions) : h('p', { class: 'note' }, 'No sessions yet.'),
      t.children.length ? h('section', { class: 'card neutral' }, h('p', { class: 'mini' }, 'Creations inside this one'),
        ...t.children.map((x) => btn(x.title, () => resume(x.id), { cls: 'wide', label: `Open ${x.title}` }))) : null,
      btn('Plant a creation inside this one', () => { v.parentForNew = t.creation.id; v.creationId = null; v.draft = {}; go('seed') }, { cls: 'wide' }),
      Object.values(S().bars).some((b) => b.creationId === t.creation.id) ? btn('Make a quest from its BARs', () => { v.questFrom = 'thread'; go('quest') }, { cls: 'wide' }) : null,
      dock(btn('All creations', () => { v.creationId = null; go('list') }), btn('Resume', () => resume(t.creation.id), { primary: true })),
    ]
  }

  // ---------- quest draft (gate 2) ----------
  function quest() {
    const c = cr()
    const root = (() => { let x = c; while (x.parentId) x = S().creations[x.parentId]; return x })()
    const fam = [root.id]; for (let i = 0; i < fam.length; i++) for (const x of Object.values(S().creations)) if (x.parentId === fam[i]) fam.push(x.id)
    const bars = Object.values(S().bars).filter((b) => fam.includes(b.creationId))
    const sm = C.sessionSummary(S(), o.actor, c.id)
    const e = eff()
    const d = v.draft.quest ?? (v.draft.quest = { sourceKind: null, goal: '', criterion: '', moveType: null, domain: (e.q3 && e.q3.value.primaryDomain) || null, bars: sm.bars.map((b) => b.id), relatesTo: null })
    const camps = C.campaignFor(S(), o.actor, c.id) || []
    const camp = o.campaign && o.campaign.ref ? camps.find((x) => x.ref === o.campaign.ref) || { ref: o.campaign.ref, label: o.campaign.label, local: false, quests: [] } : camps.find((x) => x.local) || { label: `${root.title} (local draft)`, local: true, quests: [] }
    const goal = h('textarea', { class: 'hand line', id: 'cc-goal', rows: 2, maxlength: 200, placeholder: 'In your words' }); goal.value = d.goal; goal.oninput = () => { d.goal = goal.value }
    const crit = h('textarea', { class: 'hand line', id: 'cc-crit', rows: 2, maxlength: 200, placeholder: 'Something another person could see' }); crit.value = d.criterion; crit.oninput = () => { d.criterion = crit.value }
    const accept = () => {
      const r = run((s, a, k, rev) => C.draftQuest(s, a, c.id, { confirm: true, goal: d.goal, criterion: d.criterion, moveType: d.moveType, domain: d.domain, sourceKind: d.sourceKind, sourceBarIds: d.bars, campaign: o.campaign || null, relatesTo: d.relatesTo }, k, rev))
      if (!r.ok) return draw()
      delete v.draft.quest; v.questMade = r.questId
      go(v.questFrom === 'thread' ? 'thread' : 'done')
    }
    return [
      h('h2', { class: 'ask' }, 'A quest from what you kept'),
      h('p', { class: 'note' }, 'Only if you want one. It stays a private draft: nothing is published, assigned or completed.'),
      h('section', { class: 'card neutral' }, h('p', { class: 'mini' }, 'It grows from'),
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Where the quest comes from' }, Object.entries(QUEST_SOURCE_LABEL).map(([id, label]) => chip(label, d.sourceKind === id, () => { d.sourceKind = id; draw() }))),
        h('p', { class: 'mini' }, 'BARs it comes from'),
        h('div', { class: 'chips bars', role: 'group', 'aria-label': 'Source BARs' }, bars.map((b) => chip(b.text.length > 48 ? b.text.slice(0, 46) + '…' : b.text, d.bars.includes(b.id), () => { d.bars = toggle(d.bars, b.id); draw() }, { cls: 'barchip' })))),
      h('section', { class: 'card neutral' },
        h('label', { for: 'cc-goal', class: 'mini' }, 'The goal'), goal,
        h('label', { for: 'cc-crit', class: 'mini' }, 'You will know it is done when'), crit),
      h('section', { class: 'card neutral' }, h('p', { class: 'mini' }, 'Which move is it'),
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Basic move' }, Object.entries(BASIC_MOVE_LABEL).map(([id, label]) => chip(label, d.moveType === id, () => { d.moveType = id; draw() }))),
        h('p', { class: 'mini' }, 'Domain'),
        h('div', { class: 'chips domains', role: 'group', 'aria-label': 'Domain' }, Object.entries(DOMAIN_LABEL).map(([id, label]) => chip(label, d.domain === id, () => { d.domain = d.domain === id ? null : id; draw() }, { cls: 'dom' })))),
      h('section', { class: 'card neutral campaign' },
        h('p', { class: 'mini' }, camp.local ? 'Campaign · local draft' : 'Campaign'),
        h('p', { class: 'card-title' }, camp.label),
        h('p', { class: 'note' }, camp.local ? 'No campaign is connected to this page, so the quest joins a local draft for this creation. It lives in this browser and is not on the server.' : 'A campaign you belong to.'),
        camp.quests.length ? h('p', { class: 'mini' }, 'Related to (optional)') : null,
        camp.quests.length ? h('div', { class: 'chips', role: 'group', 'aria-label': 'Related quest' }, camp.quests.map((q) => chip(q.title, d.relatesTo === q.id, () => { d.relatesTo = d.relatesTo === q.id ? null : q.id; draw() }))) : null),
      dock(btn('Not now', () => { delete v.draft.quest; go(v.questFrom === 'thread' ? 'thread' : 'done') }), btn('Accept this quest', accept, { primary: true })),
    ]
  }

  function draw() {
    const c = cr()
    if (v.scene === 'list' || (!c && v.scene !== 'seed')) v.scene = v.scene === 'list' || Object.keys(S().creations).length ? 'list' : 'seed'
    const body = { seed, want, feel, moves, practice, bar, done, list, thread, quest }[v.scene]()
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
