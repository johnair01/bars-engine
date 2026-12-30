import { ExercisePlayer, type Mistake, type Sex } from './player'

interface Exercise {
  id: string
  name: string
  fps: number
  frames: number
  /** In the order of the clip. The hardest working muscle has a share of 1. */
  muscles: { name: string; share: number }[]
  mistakes: (Mistake & { label: string })[]
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const time = $<HTMLInputElement>('time')
const search = $<HTMLInputElement>('search')
const filter = $<HTMLSelectElement>('muscle')
const message = $('message')

let exercises: Exercise[] = []
let shown: Exercise[] = []
let current: Exercise | undefined
let sex: Sex = 'male'
let muscle = 0
let mistake: Mistake | null = null
let wrong = false

// Vendored by bars-engine: a starter set of exercises ships with the page. Add ?data=<folder url> to read the full upstream
// library instead, for example https://raw.githubusercontent.com/cihataykas/talktofit-3d-exercises/main/data/
const DATA = (new URLSearchParams(location.search).get('data') || import.meta.env.BASE_URL).replace(/\/?$/, '/')

const player = new ExercisePlayer($<HTMLCanvasElement>('stage'), {
  data: DATA,
  onFrame(frame) {
    time.value = String(frame)
    time.style.setProperty('--at', `${(100 * frame) / Math.max(1, player.frames - 1)}%`)
    $('frame').textContent = `${frame + 1} / ${player.frames}`
  },
  onMuscle: (hit) => pickMuscle(hit === muscle ? 0 : hit),
})

function say(text: string) {
  message.textContent = text
  message.hidden = !text
}

function chip(text: string, onclick: () => void) {
  const button = document.createElement('button')
  button.textContent = text
  button.onclick = onclick
  return button
}

function pickMuscle(index: number) {
  muscle = index
  player.select(index)
  press()
}

/** First click shows the mistake, the second the good form, the third leaves. */
function pickMistake(next: Mistake) {
  if (mistake?.id !== next.id) [mistake, wrong] = [next, true]
  else if (wrong) wrong = false
  else mistake = null
  player.compare(mistake, wrong)
  press()
}

function press() {
  ;[...$('muscles').children].forEach((b, i) => b.setAttribute('aria-pressed', String(muscle === i + 1)))
  ;[...$('mistakes').children].forEach((b, i) => {
    const item = current!.mistakes[i]
    const active = mistake?.id === item.id
    b.setAttribute('aria-pressed', String(active))
    b.classList.toggle('good', active && !wrong)
    b.textContent = !active ? item.label : `${item.label}: ${wrong ? 'mistake' : 'good form'}`
  })
  for (const b of document.querySelectorAll<HTMLElement>('[data-sex]')) {
    b.setAttribute('aria-pressed', String(b.dataset.sex === sex))
  }
  $('play').textContent = player.playing ? 'Pause' : 'Play'
}

async function open() {
  const [id, body] = location.hash.slice(1).split('/')
  const next = exercises.find((e) => e.id === id) ?? exercises[0]
  sex = body === 'female' ? 'female' : 'male'
  current = next
  muscle = 0
  mistake = null
  document.title = `${next.name} · Exercise Library`
  $('name').textContent = next.name
  $('muscles').replaceChildren(...next.muscles.map((m, i) => chip(m.name, () => pickMuscle(muscle === i + 1 ? 0 : i + 1))))
  $('mistakes').replaceChildren(...next.mistakes.map((m) => chip(m.label, () => pickMistake(m))))
  time.max = String(next.frames - 1)
  mark()
  press()
  say('')
  try {
    await player.load(next.id, sex, next.muscles.map((m) => m.share))
  } catch (error) {
    if (current !== next || (error instanceof DOMException && error.name === 'AbortError')) return
    console.error(error)
    say('This exercise could not be loaded. Check your connection and try again.')
  }
}

function go(id: string) {
  location.hash = `${id}/${sex}`
}

function mark() {
  $('list').querySelector('[aria-current]')?.removeAttribute('aria-current')
  const link = $('list').querySelector(`[data-id="${current?.id}"]`)
  link?.setAttribute('aria-current', 'true')
  link?.scrollIntoView({ block: 'nearest' })
}

function list() {
  const words = search.value.toLowerCase().split(/\s+/)
  shown = exercises.filter(
    (e) => words.every((w) => e.name.toLowerCase().includes(w)) && (!filter.value || e.muscles.some((m) => m.name === filter.value)),
  )
  $('count').textContent = shown.length === 1 ? '1 exercise' : `${shown.length} exercises`
  $('list').replaceChildren(
    ...shown.map((e) => {
      const item = document.createElement('li')
      const link = document.createElement('a')
      link.href = `#${e.id}/${sex}`
      link.dataset.id = e.id
      link.textContent = e.name
      link.onclick = (event) => {
        if (event.metaKey || event.ctrlKey) return
        event.preventDefault()
        go(e.id)
      }
      item.append(link)
      return item
    }),
  )
  mark()
}

function step(by: number) {
  if (!shown.length) return
  const at = shown.findIndex((e) => e.id === current?.id)
  go(shown[at < 0 ? 0 : (at + by + shown.length) % shown.length].id)
}

function toggle() {
  if (player.playing) player.pause()
  else player.play()
  press()
}

$('previous').onclick = () => step(-1)
$('next').onclick = () => step(1)
$('play').onclick = toggle
time.oninput = () => {
  player.pause()
  player.seek(Number(time.value))
  press()
}
$<HTMLSelectElement>('speed').onchange = (e) => (player.speed = Number((e.target as HTMLSelectElement).value))
search.oninput = filter.onchange = list
for (const b of document.querySelectorAll<HTMLElement>('[data-sex]')) {
  b.onclick = () => (location.hash = `${current?.id}/${b.dataset.sex}`)
}
addEventListener('hashchange', open)
addEventListener('keydown', (e) => {
  if (e.target !== document.body) return
  if (e.key === ' ') {
    e.preventDefault()
    toggle()
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    player.pause()
    player.seek(player.frame + (e.key === 'ArrowLeft' ? -1 : 1))
    press()
  }
})

fetch(`${DATA}catalog.json`)
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((all: Exercise[]) => {
    exercises = all
    for (const name of [...new Set(all.flatMap((e) => e.muscles.map((m) => m.name)))].sort()) filter.add(new Option(name))
    list()
    return open()
  })
  .catch((error) => {
    console.error(error)
    say('The exercise list could not be loaded.')
  })
