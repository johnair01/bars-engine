// The proof page. Every rule comes from rules.js (the bundle of shared-farm.ts and world-graph.ts); this file only draws.
import { S, W, CROP_FAMILY } from './rules.js'

const PEOPLE = {
  'p-keeper': { name: 'Keeper', color: '#d9a441' },
  'p-bram': { name: 'Bram', color: '#5b8fd6' },
  'p-cedar': { name: 'Cedar', color: '#b8261a' },
  'p-dune': { name: 'Dune', color: '#8a62c4' },
  'p-elm': { name: 'Elm', color: '#2f8f6a' },
  'p-sixth': { name: 'A sixth friend', color: '#999' },
  'p-stranger': { name: 'A stranger', color: '#666' },
}
const nameOf = id => PEOPLE[id]?.name ?? 'Someone'
const $ = id => document.getElementById(id)
const day = n => new Date(Date.UTC(2026, 11, 1 + n)).toISOString().slice(0, 10)
let today = 0, seq = 0
const opId = () => `op-${Date.now()}-${++seq}`

/* ---- the farm, seeded through the real rules ---- */
let farm = S.newSharedFarm('sf-1', 'p-keeper', 'seed')
for (const p of ['p-bram', 'p-cedar', 'p-dune', 'p-elm']) {
  farm = S.invite(farm, 'p-keeper', p, day(0)).farm
  farm = S.answer(farm, p, true, 'seed').farm
}
const run = (actor, op, d = today) => { const r = S.act(farm, actor, { opId: opId(), ...op }, new Date().toISOString(), day(d)); farm = r.farm; return r }
const seedCrop = (i, who, family, form, line) => { run('p-keeper', { act: 'till', i }, 0); run(who, { act: 'plant', i, barId: `fixture-${i}`, line, crop: { family, form } }, 0) }
seedCrop(31, 'p-cedar', 'joy', 'Gather Resource', 'finish the grant letter')
seedCrop(33, 'p-bram', 'sadness', 'Skillful Organizing', 'call my sister back')
seedCrop(47, 'p-dune', 'fear', 'Raise Awareness', 'say no at the meeting')
seedCrop(49, 'p-elm', 'neutrality', 'Gather Resource', 'sleep before midnight')
seedCrop(63, 'p-keeper', 'anger', 'Skillful Organizing', 'fix the gate')
run('p-dune', { act: 'water', i: 31 }, 1); run('p-bram', { act: 'water', i: 47 }, 1)
run('p-elm', { act: 'water', i: 31 }, 2); run('p-cedar', { act: 'water', i: 33 }, 2); run('p-keeper', { act: 'water', i: 49 }, 2)
run('p-keeper', { act: 'ripen', i: 63, line: 'fixed it' }, 2)
run('p-bram', { act: 'water', i: 31 }, 3); run('p-bram', { act: 'share', i: 33, share: { line: true } }, 3)
for (const i of [34, 35, 48]) run('p-keeper', { act: 'till', i }, 3)
today = 3

let actor = 'p-keeper', selected = 31

/* ---- the world graph ---- */
const PLACES = {
  'home:p-keeper': { kind: 'home', label: 'Your Nook', owner: 'p-keeper', spawn: 'door', x: 170, y: 180 },
  'farm:p-keeper': { kind: 'farm', label: 'Your farm', owner: 'p-keeper', spawn: 'gate', x: 70, y: 70 },
  'shared-farm:sf-1': { kind: 'shared-farm', label: 'Shared farm', spawn: 'gate', x: 70, y: 300 },
  'village:vsf-003': { kind: 'village', label: 'Village', spawn: 'court', x: 430, y: 180 },
  'between:g-ab': { kind: 'between', label: 'Between, Keeper and Bram', spawn: 'fire', x: 640, y: 70 },
  'between:g-cd': { kind: 'between', label: 'Between, Keeper and Cedar', spawn: 'fire', x: 800, y: 300 },
}
let graph = { places: Object.fromEntries(Object.entries(PLACES).map(([id, p]) => [id, { id, kind: p.kind, label: p.label, owner: p.owner, spawn: p.spawn }])), portals: {} }
const pair = (a, b, aa, ba) => { graph = W.join(graph, { id: `${a}>${b}`, from: a, arrive: aa }, { id: `${b}>${a}`, from: b, arrive: ba }) }
pair('home:p-keeper', 'farm:p-keeper', 'gate', 'door')
pair('home:p-keeper', 'shared-farm:sf-1', 'gate', 'door')
pair('home:p-keeper', 'village:vsf-003', 'court', 'nook path')
pair('village:vsf-003', 'between:g-ab', 'fire', 'court')
pair('between:g-ab', 'between:g-cd', 'fire', 'fire')
const REMOTE = new Set(['between:g-ab>between:g-cd', 'between:g-cd>between:g-ab'])
const tables = { 'between:g-ab': ['p-keeper', 'p-bram'], 'between:g-cd': ['p-keeper', 'p-cedar'] }
const access = { betweenMembers: id => tables[id] ?? [], sharedFarmMembers: () => farm.members.map(m => m.playerId) }
const errs = W.check(graph)
let traveller = { playerId: 'p-keeper', at: 'home:p-keeper', trail: [] }

function drawMap() {
  const svg = $('map')
  const seen = new Set(); let s = ''
  for (const e of Object.values(graph.portals)) {
    const k = [e.from, e.to].sort().join('|'); if (seen.has(k)) continue; seen.add(k)
    const a = PLACES[e.from], b = PLACES[e.to]
    s += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#d9a441" stroke-width="5" ${REMOTE.has(e.id) ? 'stroke-dasharray="12 9"' : ''} stroke-linecap="round"/>`
  }
  for (const [id, p] of Object.entries(PLACES)) {
    const here = traveller.at === id
    const fill = { home: '#f3ece2', farm: '#86b84f', 'shared-farm': '#6fae5a', village: '#e6cfa3', between: '#c9b3e6' }[p.kind]
    s += `<g><circle cx="${p.x}" cy="${p.y}" r="${here ? 40 : 34}" fill="${fill}" stroke="${here ? '#2a332f' : '#7a6a52'}" stroke-width="${here ? 5 : 2}"/>`
    s += `<text x="${p.x}" y="${p.y + 58}" text-anchor="middle" font-family="Marcellus, serif" font-size="17" fill="#2a332f">${p.label}</text></g>`
  }
  const t = PLACES[traveller.at]
  s += `<circle cx="${t.x}" cy="${t.y}" r="11" fill="${PEOPLE[traveller.playerId].color}" stroke="#fff" stroke-width="3"/>`
  svg.innerHTML = s
  const doors = $('doors'); doors.innerHTML = ''
  const out = Object.values(graph.portals).filter(e => e.from === traveller.at)
  for (const e of out) {
    const b = document.createElement('button'); b.type = 'button'
    b.textContent = `Through to ${PLACES[e.to].label}`
    b.onclick = () => { const r = W.travel(graph, access, traveller, e.id); if (r.ok) { traveller = r.t; say(`${nameOf(traveller.playerId)} arrives at the ${r.spawn}.`) } else say(r.why, true); drawMap() }
    doors.append(b)
  }
  const back = document.createElement('button'); back.type = 'button'; back.className = 'alt'; back.textContent = 'Go back'
  back.disabled = !traveller.trail.length
  back.onclick = () => { const r = W.goBack(graph, access, traveller); if (r.ok) traveller = r.t; else say(r.why, true); drawMap() }
  doors.append(back)
  const asWho = document.createElement('button'); asWho.type = 'button'; asWho.className = 'alt'
  asWho.textContent = traveller.playerId === 'p-keeper' ? 'Walk as Bram instead' : 'Walk as Keeper'
  asWho.onclick = () => { traveller = { playerId: traveller.playerId === 'p-keeper' ? 'p-bram' : 'p-keeper', at: 'village:vsf-003', trail: [] }; say(`${nameOf(traveller.playerId)} stands in the village.`); drawMap() }
  doors.append(asWho)
  if (errs.length) say(errs.join('; '), true)
}

/* ---- the field ---- */
function drawWho() {
  const box = $('who'); box.innerHTML = ''
  for (const id of [...farm.members.map(m => m.playerId), 'p-stranger']) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'chip' + (S.isMember(farm, id) ? '' : ' out')
    b.setAttribute('aria-pressed', String(id === actor))
    b.innerHTML = `<i style="background:${PEOPLE[id].color}"></i>${PEOPLE[id].name}`
    b.onclick = () => { actor = id; draw() }
    box.append(b)
  }
  $('viewer').textContent = nameOf(actor)
}

function drawField() {
  const view = S.viewFor(farm, actor, day(today))
  const cols = S.columnsOf(farm)
  const el = $('field'); el.style.gridTemplateColumns = `repeat(${cols}, minmax(28px,1fr))`; el.innerHTML = ''
  $('field-h').textContent = `The shared field, ${cols} by ${S.ROWS}`
  const crops = new Map((view?.crops ?? []).map(c => [c.i, c]))
  const tilled = new Set(view?.tilled ?? [])
  // Slot ids are stable; the grid is only a drawing of where each id sits now.
  for (let r = 0; r < S.ROWS; r++) for (let col = 0; col < cols; col++) {
    const i = S.slotAt(farm, r, col)
    const b = document.createElement('button'); b.type = 'button'; b.className = 'slot'; b.dataset.col = col
    if (col >= S.BASE_COLS && (col - S.BASE_COLS) % S.BLOCK_COLS === 0) b.classList.add('block-edge')
    const c = crops.get(i)
    if (c) { b.classList.add(c.state === 'weeded' ? 'weeded' : 'tilled'); const fam = CROP_FAMILY[c.crop?.family]; const sz = 30 + 60 * (c.tendedDays / c.growDays)
      b.innerHTML = `<span class="c" style="background:${fam?.color ?? '#9c9'};inset:${50 - sz / 2}%"></span><span class="by" style="background:${PEOPLE[c.plantedBy]?.color}"></span>` }
    else if (tilled.has(i)) b.classList.add('tilled')
    if (i === selected) b.classList.add('sel')
    b.setAttribute('aria-label', c ? `${CROP_FAMILY[c.crop?.family]?.name ?? 'Crop'} planted by ${nameOf(c.plantedBy)}` : tilled.has(i) ? 'Tilled soil' : 'Bare ground')
    b.onclick = () => { selected = i; draw() }
    el.append(b)
  }
  drawJump()
}

/** The jump control: one stop for the base ground and one for each member's three columns. */
function drawJump() {
  const box = $('jump'); box.innerHTML = ''
  for (const st of S.jumpStops(farm)) {
    const b = document.createElement('button'); b.type = 'button'
    b.textContent = st.label === 'base' ? 'Base ground' : st.playerId ? `${nameOf(st.playerId)}'s ground` : 'Empty ground'
    b.onclick = () => {
      selected = st.firstSlot
      const target = document.querySelector(`#field [data-col="${st.firstCol}"]`)
      target?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: 'smooth' })
      draw()
    }
    box.append(b)
  }
}

function drawCard() {
  const card = $('card'), acts = $('acts'); acts.innerHTML = ''
  const r = S.inspect(farm, actor, selected, day(today))
  if (!S.isMember(farm, actor)) { card.innerHTML = `<h3>Closed to ${nameOf(actor)}</h3><p>Only the five members see this field.</p>` }
  else if (!r.ok) { card.innerHTML = `<h3>${farm.field.slots[selected] ? 'Tilled soil' : 'Bare ground'}</h3><p>${r.why}.</p>` }
  else {
    const v = r.view, fam = CROP_FAMILY[v.crop?.family]
    const tended = Object.entries(v.tendedBy).map(([p, n]) => `${nameOf(p)} ${n}`).join(', ') || 'nobody yet'
    const mine = v.plantedBy === actor
    const kept = t => `<span class="kept">${t}</span>`
    card.innerHTML = `<h3>${fam?.name ?? 'A crop'}${v.ripe ? ', full' : ''}</h3>
      <div class="bar"><b style="width:${100 * v.tendedDays / v.growDays}%"></b></div>
      <p>${v.tendedDays} of ${v.growDays} tended days. Planted by ${nameOf(v.plantedBy)} on ${v.plantedOn}.</p>
      <p>Tended by ${tended}.</p>
      <p>What ${mine ? 'you' : nameOf(v.plantedBy)} wrote: ${v.line ? `“${v.line}”` : kept(`kept private by ${nameOf(v.plantedBy)}`)}</p>
      <p>Which BAR: ${v.barId ? v.barId : kept('kept private')}</p>`
  }
  if (!S.isMember(farm, actor)) return
  const btn = (label, op) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label
    b.onclick = () => { const out = run(actor, op); say(out.ok ? `${nameOf(actor)}: ${label.toLowerCase()}.` : out.why, !out.ok); draw() }; acts.append(b) }
  const s = farm.field.slots[selected]
  if (!s) btn('Till', { act: 'till', i: selected })
  else if (!s.plant) btn('Plant a BAR', { act: 'plant', i: selected, barId: `fixture-${selected}-${actor}`, line: `${nameOf(actor)}'s private line`, crop: { family: 'joy', form: 'Gather Resource' } })
  else if (s.plant.ripe) btn('Pick', { act: 'pick', i: selected })
  else { btn('Water', { act: 'water', i: selected }); if (farm.provenance[selected]?.plantedBy === actor) btn('Share what I wrote', { act: 'share', i: selected, share: { line: true } }) }
}

function drawLog() {
  const items = farm.events.slice(-14).reverse().map(e => `<li>${nameOf(e.actor)} ${{ till: 'tilled', plant: 'planted', water: 'watered', ripen: 'ripened', reclear: 'cleared weeds on', pick: 'picked', share: 'shared their line on' }[e.act]} slot ${e.i}${e.mint ? ` (reward recorded)` : ''}</li>`)
  $('log').innerHTML = items.join('')
}

function say(t, bad = false) { const s = $('say'); s.textContent = t; s.className = bad ? 'no' : '' }
function draw() { drawWho(); drawField(); drawCard(); drawLog() }

/* ---- the break-it buttons ---- */
$('race').onclick = () => {
  const ripe = Object.entries(farm.field.slots).find(([, s]) => s.plant?.ripe)
  if (!ripe) return say('Nothing is full. Press Next day or Water first.', true)
  const i = Number(ripe[0]), v = farm.version
  const a = S.act(farm, 'p-bram', { opId: opId(), act: 'pick', i }, 'now', day(today), v)
  const stale = S.act(a.farm, 'p-elm', { opId: opId(), act: 'pick', i }, 'now', day(today), v)
  const retry = S.act(a.farm, 'p-elm', { opId: opId(), act: 'pick', i }, 'now', day(today), a.farm.version)
  farm = retry.farm; selected = i
  say(`Bram and Elm both pressed Pick on slot ${i}. Bram's landed. Elm's was refused as out of date, and on retry: “${retry.why}”. One harvest, one reward.`)
  draw()
}
let lastPick = null
$('resend').onclick = () => {
  if (!lastPick) {
    const ripe = Object.entries(farm.field.slots).find(([, s]) => s.plant?.ripe)
    if (!ripe) return say('Nothing is full to pick.', true)
    lastPick = { opId: opId(), act: 'pick', i: Number(ripe[0]) }
  }
  const before = farm.rewards.length
  const r = S.act(farm, 'p-dune', lastPick, 'now', day(today)); farm = r.farm
  say(r.replay ? `The same pick arrived again. Nothing changed: still ${farm.rewards.length} reward${farm.rewards.length === 1 ? '' : 's'} recorded.` : `Dune picked slot ${lastPick.i}. Rewards recorded: ${before} → ${farm.rewards.length}. Press again to resend it.`)
  draw()
}
$('sixth').onclick = () => { const r = S.invite(farm, 'p-keeper', 'p-sixth', day(today)); say(r.ok ? 'Invited.' : `Keeper invites a sixth friend: “${r.why}”.`, !r.ok) }
$('outsider').onclick = () => { const r = S.act(farm, 'p-stranger', { opId: opId(), act: 'water', i: 31 }, 'now', day(today)); say(`A stranger tries to water: “${r.why}”.`, true) }
$('nextday').onclick = () => { today++; say(`It is ${day(today)}. Each crop takes one watering a day, whoever gives it.`); draw() }

draw(); drawMap()
