'use client'

/**
 * @page /wa/first-hour
 * @entity PLAYER
 * @description The path panel for the Heaven sect's first hour: the story graph drawn as a map of acts, the player's
 * done steps lit, the next one named with where it is and how to do it. Opened from the court's "Your path" button
 * with ?waToken=<jwt> and the map's own flags (yun, lit, accepted, giver); readable as a plain page too.
 * @permissions public (a guest sees the graph with only the map's flags)
 * @relationships PLAYER (first-hour progress via /api/wa/first-hour)
 * @example /wa/first-hour?yun=1&lit=1
 * @agentDiscoverable false
 */
import { useEffect, useState } from 'react'
import type { FirstHourNode, FirstHourNodeId } from '@/lib/wa/first-hour'

type State = {
  signedIn: boolean
  vibeulonsFromQuests: number
  nodes: FirstHourNode[]
  done: Record<FirstHourNodeId, boolean>
  current: FirstHourNodeId | null
  loopDone: boolean
  line: string
}

// Where each node sits on the drawing: the spine runs down the middle, the reading hangs off Yun, the loop forks at
// the garden into the board and the givers.
const POS: Record<FirstHourNodeId, [number, number]> = {
  arrive: [150, 30],
  yun: [150, 95],
  reading: [330, 95],
  light: [150, 160],
  elder: [150, 225],
  practice: [150, 290],
  plant: [150, 355],
  board: [60, 430],
  givers: [250, 430],
}
const W = 160
const H = 40
const SHORT: Record<FirstHourNodeId, string> = {
  arrive: 'Arrive',
  yun: 'Hear Master Yun',
  reading: 'Nation and archetype',
  light: 'Light a banner',
  elder: 'Shaman Elder’s quest',
  practice: 'Try it, write what changed',
  plant: 'Plant a BAR',
  board: 'Mission Board quest',
  givers: 'Teacher and Spirit',
}

export default function FirstHourPath() {
  const [state, setState] = useState<State | null>(null)
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState<FirstHourNodeId | null>(null)

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const token = q.get('waToken') ?? ''
    const flags = new URLSearchParams()
    for (const k of ['yun', 'lit', 'accepted', 'giver']) if (q.get(k) === '1') flags.set(k, '1')
    fetch(`/api/wa/first-hour?${flags}`, { headers: token ? { 'x-wa-token': token } : {} })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j: State) => setState(j))
      .catch(() => setFailed(true))
  }, [])

  if (failed) return <main className="min-h-screen bg-stone-950 p-4 text-stone-300">The path did not load. The court still walks.</main>
  if (!state) return <main className="min-h-screen bg-stone-950 p-4 text-stone-400">Reading your path…</main>

  const shown = state.nodes.find((n) => n.id === (picked ?? state.current)) ?? null
  const edges: [FirstHourNodeId, FirstHourNodeId][] = state.nodes.flatMap((n) => n.next.map((m) => [n.id, m] as [FirstHourNodeId, FirstHourNodeId]))

  return (
    <main className="min-h-screen bg-stone-950 p-4 text-stone-100" style={{ fontFamily: 'Georgia, serif' }}>
      <h1 className="text-lg font-bold text-amber-400">Your first hour in the Heaven sect</h1>
      <p className="mb-3 text-sm text-stone-300">{state.line}</p>

      <svg viewBox="0 0 420 470" className="mb-3 w-full max-w-md" role="img" aria-label="The first hour as a path of places">
        {edges.map(([a, b]) => {
          const [x1, y1] = POS[a]
          const [x2, y2] = POS[b]
          const side = y1 === y2
          return (
            <line
              key={a + b}
              x1={side ? x1 + W / 2 : x1}
              y1={side ? y1 : y1 + H / 2}
              x2={side ? x2 - W / 2 : x2}
              y2={side ? y2 : y2 - H / 2}
              stroke={state.done[a] && state.done[b] ? '#ffbe46' : '#57534e'}
              strokeWidth={2}
              strokeDasharray={b === 'reading' ? '4 4' : undefined}
            />
          )
        })}
        {state.nodes.map((n) => {
          const [x, y] = POS[n.id]
          const done = state.done[n.id]
          const now = n.id === state.current
          return (
            <g key={n.id} onClick={() => setPicked(n.id)} style={{ cursor: 'pointer' }}>
              <rect
                x={x - W / 2}
                y={y - H / 2}
                width={W}
                height={H}
                rx={8}
                fill={done ? '#3b2a0a' : '#1c1917'}
                stroke={now ? '#ffbe46' : done ? '#b8862a' : '#44403c'}
                strokeWidth={now ? 3 : 1.5}
                strokeDasharray={n.optional ? '5 3' : undefined}
              />
              <text x={x} y={y + 5} textAnchor="middle" fontSize={13} fill={done ? '#ffbe46' : now ? '#fafaf9' : '#a8a29e'}>
                {done ? '✓ ' : ''}
                {SHORT[n.id]}
              </text>
            </g>
          )
        })}
      </svg>

      {shown && (
        <section className="rounded-md border border-stone-700 p-3">
          <h2 className="font-bold text-amber-300">
            {shown.title}
            {state.done[shown.id] ? ' (done)' : shown.id === state.current ? ' (next)' : ''}
          </h2>
          {shown.move && <p className="text-xs uppercase tracking-wide text-amber-400">{shown.move}</p>}
          {shown.npc && <p className="text-sm text-amber-200">With {shown.npc.called === shown.npc.name ? shown.npc.name : `${shown.npc.name} (${shown.npc.called})`}, who {shown.npc.role}.</p>}
          <p className="text-sm text-stone-300">{shown.where}</p>
          <p className="text-sm text-stone-200">{shown.how}</p>
          {shown.gets && <p className="text-sm text-stone-400">You get: {shown.gets}</p>}
          {shown.id === 'reading' && (
            <a className="mt-2 inline-block rounded-md bg-amber-500 px-4 py-2 font-bold text-stone-900" href="/character/create" target="_blank" rel="noreferrer">
              Open the character interview
            </a>
          )}
        </section>
      )}
      <p className="mt-3 text-xs text-stone-500">
        {state.signedIn
          ? `Vibeulons from sect quests so far: ${state.vibeulonsFromQuests}.`
          : 'You are walking as a guest: the path shows what the map remembers. Sign in to keep BARs and vibeulons.'}{' '}
        Every step can be skipped. Tap a step to read it.
      </p>
    </main>
  )
}
