'use client'

import { useRef, useState } from 'react'
import {
  CONTRACT, ELEMENTS, apply, seed, applicableMoves, unreachedSatisfactions, practicePrompt, elementDef, moveById,
  type CultivationEvent, type CultivationSession, type Element, type OutcomeId, type ReservationId,
} from '@/lib/cultivation/contract'
import { WORKSHOP_BAR_ID, WORKSHOP_TENDING } from '@/lib/cultivation/contract/fixtures'
import { ELEMENT_TOKENS, elementCssVars } from '@/lib/ui/card-tokens'
import { plantTriadFromSession } from '@/lib/garden/cultivation-adapter'
import { elementsFromRead, lanternSentence } from '@/lib/lantern/cultivation-adapter'
import { unpackRead } from '@/lib/lantern/unpack-read'

const FIX = Object.fromEntries(WORKSHOP_TENDING.filter((e) => e.type === 'tend').map((e) => [(e as { key: string }).key, e])) as Record<string, CultivationEvent>
const textOf = (k: 'q1' | 'q3') => (FIX[k] as { text: string }).text
const elsOf = (k: 'q2' | 'q4') => (FIX[k] as { elements: Element[] }).elements
const Q = Object.fromEntries(CONTRACT.questions.map((q) => [q.key, q]))

function Sigil({ el, size = 'text-lg' }: { el: Element; size?: string }) {
  const t = ELEMENT_TOKENS[el]
  return <span className={`${size} font-serif`} style={{ color: t.gem }} aria-hidden>{t.sigil}</span>
}

function Card({ el, children, selected }: { el?: Element; children: React.ReactNode; selected?: boolean }) {
  return (
    <div className={`cultivation-card ${selected ? 'cultivation-card--selected' : ''} p-5`} style={el ? elementCssVars(el) : undefined}>
      {children}
    </div>
  )
}

/** The same BAR as the Garden would plant it and the Lantern would hear it, both read from the shared contract. */
function OtherSurfaces({ s }: { s: CultivationSession }) {
  const triad = plantTriadFromSession(s)
  if (!triad) return null
  const line = lanternSentence(s)
  const heard = elementsFromRead(unpackRead(line))
  const name = (els: Element[], state: 'satisfied' | 'dissatisfied') => els.map((e) => elementDef(e)[state].name).join(', ')
  return (
    <section aria-label="The same BAR on the Garden and the Lantern" className="grid gap-3 sm:grid-cols-2">
      <Card>
        <p className="text-xs uppercase tracking-widest text-zinc-500">The Garden plants it as</p>
        <p className="mt-2 text-sm text-zinc-200">Where you are: {triad.dissatisfaction.join(', ')}</p>
        <p className="mt-1 text-sm text-zinc-200">Where you want to be: {triad.satisfaction.join(', ')}</p>
      </Card>
      <Card>
        <p className="text-xs uppercase tracking-widest text-zinc-500">The Lantern hears</p>
        <p className="mt-2 font-serif text-sm italic text-zinc-300">{line}</p>
        <p className="mt-1 text-sm text-zinc-200">{name(heard.current, 'dissatisfied')} toward {name(heard.desired, 'satisfied')}</p>
      </Card>
    </section>
  )
}

function ElementPicks({ state, value, onChange }: { state: 'satisfied' | 'dissatisfied'; value: Element[]; onChange: (v: Element[]) => void }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
      {ELEMENTS.map((el) => {
        const on = value.includes(el)
        const d = elementDef(el)[state]
        return (
          <button
            key={el}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== el) : [...value, el])}
            className={`cultivation-card ${on ? 'cultivation-card--selected' : ''} flex items-center gap-2 px-3 py-2 text-left`}
            style={elementCssVars(el)}
          >
            <Sigil el={el} />
            <span className={on ? 'text-zinc-100' : 'text-zinc-400'}>{d.name}</span>
          </button>
        )
      })}
    </div>
  )
}

type NoId<T> = T extends unknown ? Omit<T, 'id'> : never

const STEPS = ['Seed', 'Planted', 'Tended', 'Move', 'Practiced', 'Refined'] as const
const PHASE_STEP: Record<string, number> = { seed: 0, planted: 1, tended: 2, move_chosen: 3, practiced: 4, refined: 5 }

export function CultivatePlay() {
  const n = useRef(0)
  const [s, setS] = useState<CultivationSession>(() => seed(WORKSHOP_BAR_ID))
  const [refusal, setRefusal] = useState<string | null>(null)
  const [q1, setQ1] = useState(textOf('q1'))
  const [q2, setQ2] = useState<Element[]>(elsOf('q2'))
  const [q3, setQ3] = useState(textOf('q3'))
  const [q4, setQ4] = useState<Element[]>(elsOf('q4'))
  const [q5, setQ5] = useState<Record<string, string>>((FIX.q5 as { objects: Record<string, string> }).objects)
  const [q6, setQ6] = useState<ReservationId[] | 'none'>((FIX.q6 as { reservations: ReservationId[] }).reservations)
  const [editing, setEditing] = useState(false)
  const [obs, setObs] = useState('Something new coming into being delights me.')

  const send = (ev: NoId<CultivationEvent>) => {
    const r = apply(s, { ...ev, id: `ev-${++n.current}` } as CultivationEvent)
    setS(r.session)
    setRefusal(r.ok ? null : r.refusal)
    return r.ok
  }
  const tendAll = () => {
    let cur = s
    const evs: CultivationEvent[] = [
      { id: `ev-${++n.current}`, type: 'tend', key: 'q1', text: q1 },
      { id: `ev-${++n.current}`, type: 'tend', key: 'q2', elements: q2 },
      { id: `ev-${++n.current}`, type: 'tend', key: 'q3', text: q3 },
      { id: `ev-${++n.current}`, type: 'tend', key: 'q4', elements: q4 },
      {
        id: `ev-${++n.current}`, type: 'tend', key: 'q5',
        objects: Object.fromEntries(Object.entries(q5).filter(([k, v]) => v.trim() && feelings.some((f) => f.key === k))),
      },
      { id: `ev-${++n.current}`, type: 'tend', key: 'q6', reservations: q6 },
    ]
    for (const ev of evs) {
      const r = apply(cur, ev)
      if (!r.ok) { setRefusal(r.refusal); return }
      cur = r.session
    }
    setS(cur)
    setRefusal(null)
    setEditing(false)
  }

  const feelings = [
    ...q4.map((el) => ({ key: `dissatisfied:${el}`, el, name: elementDef(el).dissatisfied.name, ask: elementDef(el).logic.ask_dissatisfied.text })),
    ...q2.map((el) => ({ key: `satisfied:${el}`, el, name: elementDef(el).satisfied.name, ask: elementDef(el).logic.ask_satisfied.text })),
  ]

  const offered = applicableMoves({ current: s.authored.currentDissatisfactions ?? [], desired: s.authored.desiredSatisfactions ?? [] })
  const unreached = unreachedSatisfactions({ current: s.authored.currentDissatisfactions ?? [], desired: s.authored.desiredSatisfactions ?? [] })
  const chosen = s.derived.chosenMove ? moveById(s.derived.chosenMove) : undefined
  const step = PHASE_STEP[s.derived.phase]
  const outcome = CONTRACT.outcomes.find((o) => o.id === s.derived.outcome)

  return (
    <div className="min-h-screen bg-zinc-950">
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 text-zinc-200">
      <header className="space-y-2">
        <p className="text-xs uppercase tracking-widest text-zinc-500">Cultivation · contract {CONTRACT.version}</p>
        <h1 className="font-serif text-3xl text-zinc-100">Plant a seed and tend it</h1>
        <p className="text-sm text-zinc-400">This example is filled in with stand-in answers from the Workshop playtest. Change any of them. Nothing here is saved.</p>
      </header>

      <ol className="flex flex-wrap gap-2" aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} className={`rounded-full border px-3 py-1 text-xs ${i < step ? 'border-emerald-800 text-emerald-300' : i === step ? 'border-amber-500/70 text-amber-200' : 'border-zinc-800 text-zinc-500'}`}>
            {label}
          </li>
        ))}
      </ol>

      {refusal && <p role="alert" className="rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-2 text-sm text-red-200">{refusal}</p>}

      {s.derived.phase === 'seed' && (
        <Card el="wood">
          <p className="text-xs uppercase tracking-widest text-zinc-500">Inspiration BAR · seed</p>
          <p className="mt-2 font-serif text-xl text-zinc-100">A workshop</p>
          <p className="mt-1 text-sm text-zinc-400">You can plant it now. The questions are tending, and you can answer them any time.</p>
          <button type="button" className="mt-4 rounded-lg bg-emerald-800 px-4 py-2 text-sm text-emerald-50 hover:bg-emerald-700" onClick={() => send({ type: 'plant', barId: WORKSHOP_BAR_ID })}>
            Plant it
          </button>
        </Card>
      )}

      {(s.derived.phase === 'planted' || (s.derived.phase === 'tended' && editing)) && (
        <Card>
          <p className="text-xs uppercase tracking-widest text-zinc-500">Tending · six questions</p>
          <div className="mt-4 space-y-5">
            <label className="block space-y-1">
              <span className="text-sm text-zinc-300">1. {Q.q1.label}</span>
              <textarea className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-sm" rows={2} value={q1} onChange={(e) => setQ1(e.target.value)} />
            </label>
            <div className="space-y-2"><span className="text-sm text-zinc-300">2. {Q.q2.label}</span><ElementPicks state="satisfied" value={q2} onChange={setQ2} /></div>
            <label className="block space-y-1">
              <span className="text-sm text-zinc-300">3. {Q.q3.label}</span>
              <textarea className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-sm" rows={2} value={q3} onChange={(e) => setQ3(e.target.value)} />
            </label>
            <div className="space-y-2"><span className="text-sm text-zinc-300">4. {Q.q4.label}</span><ElementPicks state="dissatisfied" value={q4} onChange={setQ4} /></div>
            <div className="space-y-2">
              <span className="text-sm text-zinc-300">5. {Q.q5.label}</span>
              {feelings.map((f) => (
                <label key={f.key} className="flex items-start gap-2">
                  <Sigil el={f.el} />
                  <span className="flex-1 space-y-1">
                    <span className="block text-xs text-zinc-400">{f.name}: {f.ask}</span>
                    <input className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-sm" value={q5[f.key] ?? ''} onChange={(e) => setQ5({ ...q5, [f.key]: e.target.value })} />
                  </span>
                </label>
              ))}
            </div>
            <div className="space-y-2">
              <span className="text-sm text-zinc-300">6. {Q.q6.label}</span>
              <div className="flex flex-wrap gap-2">
                {CONTRACT.reservations.map((r) => {
                  const on = q6 !== 'none' && q6.includes(r.id as ReservationId)
                  return (
                    <button key={r.id} type="button" aria-pressed={on}
                      onClick={() => setQ6(on ? (q6 as ReservationId[]).filter((x) => x !== r.id) : [...(q6 === 'none' ? [] : q6), r.id as ReservationId])}
                      className={`rounded-full border px-3 py-1 text-xs ${on ? 'border-amber-500/70 text-amber-100' : 'border-zinc-700 text-zinc-400'}`}>
                      {r.says}
                    </button>
                  )
                })}
                <button type="button" aria-pressed={q6 === 'none'} onClick={() => setQ6('none')}
                  className={`rounded-full border px-3 py-1 text-xs ${q6 === 'none' ? 'border-amber-500/70 text-amber-100' : 'border-zinc-700 text-zinc-400'}`}>
                  None of these
                </button>
              </div>
            </div>
            <button type="button" className="rounded-lg bg-emerald-800 px-4 py-2 text-sm text-emerald-50 hover:bg-emerald-700" onClick={tendAll}>Tend the seed</button>
          </div>
        </Card>
      )}

      {s.derived.phase === 'tended' && !editing && (
        <section className="space-y-3">
          <p className="text-sm text-zinc-400">These moves start from a feeling you named and land on one you want.</p>
          {offered.map((m) => (
            <Card key={m.id} el={m.to}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-serif text-lg text-zinc-100">{m.name}</p>
                  <p className="text-xs text-zinc-400">
                    {elementDef(m.from).dissatisfied.name} toward {elementDef(m.to).satisfied.name} · {m.family} · energy {m.energyDelta > 0 ? '+' : ''}{m.energyDelta}
                  </p>
                </div>
                <div className="flex items-center gap-1"><Sigil el={m.from} size="text-2xl" /><span className="text-zinc-600">→</span><Sigil el={m.to} size="text-2xl" /></div>
              </div>
              <button type="button" className="mt-3 rounded-lg border border-zinc-600 px-3 py-1.5 text-sm hover:border-zinc-400" onClick={() => send({ type: 'choose_move', moveId: m.id })}>
                Play this move
              </button>
            </Card>
          ))}
          {unreached.length > 0 && <p className="text-xs text-zinc-500">No single move reaches {unreached.map((e) => elementDef(e).satisfied.name).join(' or ')} from here yet.</p>}
          <button type="button" className="text-xs text-zinc-500 underline" onClick={() => setEditing(true)}>Change my answers</button>
        </section>
      )}

      <OtherSurfaces s={s} />

      {s.derived.phase === 'move_chosen' && chosen && (
        <Card el={chosen.to} selected>
          <p className="text-xs uppercase tracking-widest text-zinc-500">{chosen.name}</p>
          <p className="mt-2 font-serif text-xl text-zinc-100">{practicePrompt(chosen.id)}</p>
          <label className="mt-4 block space-y-1">
            <span className="text-sm text-zinc-300">What did you notice?</span>
            <textarea className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-sm" rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
          <button type="button" className="mt-3 rounded-lg bg-emerald-800 px-4 py-2 text-sm text-emerald-50 hover:bg-emerald-700" onClick={() => send({ type: 'practice', observation: obs })}>I practiced it</button>
        </Card>
      )}

      {s.derived.phase === 'practiced' && chosen && (
        <Card el={chosen.to}>
          <p className="font-serif text-xl text-zinc-100">Did something move toward {elementDef(chosen.to).satisfied.name}?</p>
          <p className="mt-1 text-sm text-zinc-400">Only your answer counts here. Any answer is fine.</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {CONTRACT.outcomes.map((o) => (
              <button key={o.id} type="button" className="rounded-lg border border-zinc-700 px-3 py-2 text-left text-sm hover:border-zinc-400" onClick={() => send({ type: 'confirm', outcome: o.id as OutcomeId })}>
                {o.says}
              </button>
            ))}
          </div>
        </Card>
      )}

      {s.derived.phase === 'refined' && chosen && outcome && (
        <Card el={chosen.to} selected={outcome.id === 'shift_confirmed'}>
          <p className="text-xs uppercase tracking-widest text-zinc-500">Inspiration BAR · tended</p>
          <p className="mt-2 font-serif text-xl text-zinc-100">{outcome.says}</p>
          <p className="mt-2 text-sm text-zinc-400">
            {outcome.applies_energy ? `${chosen.name} gave ${chosen.energyDelta} energy.` : 'No energy changed. The seed stays planted; start again to try another move.'}
            {' '}No vibeulon is minted in this version.
          </p>
          <button type="button" className="mt-4 rounded-lg border border-zinc-600 px-3 py-1.5 text-sm" onClick={() => { setS(seed(WORKSHOP_BAR_ID)); setRefusal(null) }}>Start again</button>
        </Card>
      )}
    </main>
    </div>
  )
}
