'use client'

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import {
  ALTITUDES,
  BELIEFS,
  CAMPAIGN_TIERS,
  CHANNELS,
  ELEMENT_OF,
  EMPTY_CAMPAIGN_WALK,
  EXPERIENCES,
  NO_READING,
  SATISFACTIONS,
  bookingHref,
  cardLines,
  cardRead,
  cardLink,
  cardSheet,
  cardText,
  everydayWords,
  feelingJob,
  goalText,
  lightFor,
  newGuestCode,
  offeredMoves,
  outcomeOf,
  pickFelt,
  practiceFor,
  shiftText,
  stateName,
} from '@/lib/coaching/campaign-walk'
import type { Altitude, CampaignWalk as Walk, OfferedMove, Reading } from '@/lib/coaching/campaign-walk'
import type { Channel } from '@/lib/coaching/unpacking-walk'
import { readSourceTags, withSourceTags } from '@/lib/coaching/source-tags'
import { toggle } from '@/lib/coaching/unpacking-walk'
import { ALTITUDE_TOKENS, ELEMENT_TOKENS } from '@/lib/ui/card-tokens'

import { ForestScene } from '../ForestScene'

/**
 * The campaign walk (/coaching/campaign): a visitor from Wendell's post names what they are reaching for, says what is
 * alive in them about it, picks how they want it to feel, tries one Emotional Alchemy move, and keeps a card of it.
 * Booking time with Wendell stands beside the kept card at the fire. The logic is src/lib/coaching/campaign-walk.ts;
 * the design is the six-face pass campaign-charge-intake-1_2026-12-15.
 *
 * Every step can be passed through. The card is kept on a 12-character return code in this browser, with no account,
 * and it is private: it reaches Wendell only if the visitor ticks the box at the fire (cci-share-1 A). The forest's
 * light takes the colour of the feeling they want. Each new screen moves focus to its heading; motion runs only for
 * visitors who have not asked for reduced motion.
 */

type Screen = 'edge' | 'goal' | 'alive' | 'want' | 'bramble' | 'move' | 'before' | 'name' | 'turn' | 'act' | 'after' | 'fire' | 'kept'
const ORDER: Screen[] = ['edge', 'goal', 'alive', 'want', 'bramble', 'move', 'before', 'name', 'turn', 'act', 'after', 'fire']
/** The five steps of a played move, in order. */
const PRACTICE: Screen[] = ['before', 'name', 'turn', 'act', 'after']
const CODE_KEY = 'coaching-card-code'

const card = (on: boolean) =>
  `block w-full min-h-11 rounded-2xl border px-4 py-3 text-left backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 ${
    on ? 'border-amber-200/80 bg-amber-200/15' : 'border-emerald-200/20 bg-black/45 hover:border-amber-200/60'
  }`
const chip = (on: boolean) =>
  `min-h-11 rounded-full border px-4 py-2 text-base backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 ${
    on ? 'border-amber-200/80 bg-amber-200/20 text-amber-50' : 'border-emerald-200/25 bg-black/45 text-emerald-50 hover:border-amber-200/60'
  }`
const field =
  'w-full rounded-xl border border-emerald-200/25 bg-black/55 px-4 py-3 text-base leading-relaxed text-emerald-50 placeholder:text-emerald-100/40 focus:border-amber-200 focus:outline-none'
const quiet = 'min-h-11 text-sm text-emerald-100/75 underline underline-offset-4 hover:text-emerald-50'
const go_on =
  'min-h-11 rounded-full bg-amber-200 px-6 py-3 text-base font-semibold text-[#14110a] transition-colors hover:bg-amber-100'

const tone = (channel: Channel) => ELEMENT_TOKENS[ELEMENT_OF[channel]]

/** Where an element sits in a sentence: its sigil and feeling, in its own colour. */
function Element({ channel }: { channel: Channel }) {
  const t = tone(channel)
  return (
    <span className="whitespace-nowrap font-semibold" style={{ color: t.gem }}>
      <span aria-hidden="true">{t.sigil} </span>
      {t.emotion}
    </span>
  )
}

/**
 * A 0 to 10 check-in. It reads "not set" until the visitor touches it, so an untouched slider is never taken as an
 * answer. Tapping the bar at its middle still sets 5.
 */
function Scale({ label, value, color, onSet }: { label: string; value: number | null; color: string; onSet: (n: number) => void }) {
  const read = (e: { currentTarget: HTMLInputElement }) => onSet(Number(e.currentTarget.value))
  return (
    <label className="block space-y-2 rounded-2xl border bg-black/50 p-4 backdrop-blur-sm" style={{ borderColor: `${color}66` }}>
      <span className="flex items-baseline justify-between gap-4 text-base text-emerald-50">
        <span>{label}</span>
        <span className="text-3xl font-semibold tabular-nums" style={{ color }}>
          {value ?? '–'}
        </span>
      </span>
      <input
        type="range"
        min={0}
        max={10}
        step={1}
        value={value ?? 5}
        onChange={read}
        onPointerUp={read}
        onKeyUp={read}
        aria-valuetext={value === null ? 'not set' : String(value)}
        className="h-10 w-full"
        style={{ accentColor: color }}
      />
      <span className="flex justify-between text-xs text-emerald-100/65">
        <span>0 is none</span>
        <span>10 is as strong as it gets</span>
      </span>
    </label>
  )
}

/** A move as the offer shows it: its name, then where it starts and where it lands, each in its element's colour. */
function MoveFace({ m }: { m: OfferedMove }) {
  const p = practiceFor(m.id)
  if (!p) return null
  return (
    <>
      <span className="block text-lg font-semibold text-emerald-50">{m.name}</span>
      <span className="mt-1 block text-base text-emerald-100/85">
        {p.from === p.to ? (
          <>
            It stays in <Element channel={p.from} /> and takes {p.hard} to {p.good}.
          </>
        ) : (
          <>
            It goes from <Element channel={p.from} /> to <Element channel={p.to} />, from {p.hard} to {p.good}.
          </>
        )}
      </span>
    </>
  )
}

type Kept = { barId: string; bar: { title?: string; text?: string }; updatedAt?: string }

/** localStorage can be closed (private windows, sandboxed test pages); the walk still works without it. */
const stored = {
  get: () => {
    try {
      return window.localStorage.getItem(CODE_KEY) ?? ''
    } catch {
      return ''
    }
  },
  set: (code: string) => {
    try {
      window.localStorage.setItem(CODE_KEY, code)
    } catch {
      /* the code still lives in the page for this visit */
    }
  },
}

/**
 * On the site both props are empty. A test copy served elsewhere passes the site's origin as `apiBase` (the bar route
 * allows any origin) and its own address as `pageUrl`, so the return link reopens that copy.
 */
export function CampaignWalk({ apiBase = '', pageUrl = '' }: { apiBase?: string; pageUrl?: string } = {}) {
  const [screen, setScreen] = useState<Screen>('edge')
  const [walk, setWalk] = useState<Walk>(EMPTY_CAMPAIGN_WALK)
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const [code, setCode] = useState('')
  const [share, setShare] = useState(false)
  const [copied, setCopied] = useState(false)
  const [tags, setTags] = useState<[string, string][]>([])
  const [page, setPage] = useState('')
  const [kept, setKept] = useState<Kept[] | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [open, setOpen] = useState<Channel | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  const set = (patch: Partial<Walk>) => setWalk((w) => ({ ...w, ...patch }))
  const go = (next: Screen) => {
    moved.current = true
    setScreen(next)
  }
  const step = ORDER.indexOf(screen)
  const playing = !!walk.move && walk.move !== 'not-today'
  const next = () => go(screen === 'move' && !playing ? 'fire' : ORDER[Math.min(step + 1, ORDER.length - 1)])
  const back = () => go(screen === 'fire' && !playing ? 'move' : ORDER[Math.max(step - 1, 0)])
  const chooseMove = (move: string) =>
    set({ move, before: NO_READING, named: '', turned: '', act: '', did: '', after: NO_READING })

  useEffect(() => {
    setTags(readSourceTags(window.location.search))
    setPage(pageUrl || window.location.origin + window.location.pathname)
    const saved = stored.get()
    const fromLink = new URLSearchParams(window.location.search).get('card') ?? ''
    const known = /^[a-hjkmnp-z2-9]{12}$/.test(fromLink) ? fromLink : /^[a-hjkmnp-z2-9]{12}$/.test(saved) ? saved : ''
    if (known) setCode(known)
    if (fromLink && known === fromLink) {
      stored.set(fromLink)
      fetch(`${apiBase}/api/patreon-demo/bar?guest=${fromLink}`)
        .then((r) => (r.ok ? r.json() : { bars: [] }))
        .then((d: { bars?: Kept[] }) => setKept((d.bars ?? []).filter((b) => b.barId.startsWith('walk-'))))
        .catch(() => setKept([]))
      setScreen('kept')
    }
  }, [apiBase, pageUrl])

  useEffect(() => {
    if (moved.current) heading.current?.focus()
    window.scrollTo({ top: 0 })
  }, [screen])

  const ensureCode = () => {
    if (code) return code
    const fresh = newGuestCode((a) => window.crypto.getRandomValues(a))
    stored.set(fresh)
    setCode(fresh)
    return fresh
  }

  const keep = async (): Promise<boolean> => {
    const guest = ensureCode()
    setSaving('saving')
    try {
      const r = await fetch(`${apiBase}/api/patreon-demo/bar`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest, barId: `walk-${Date.now().toString(36)}`, bar: cardSheet(walk) }),
      })
      setSaving(r.ok ? 'saved' : 'failed')
      return r.ok
    } catch {
      setSaving('failed')
      return false
    }
  }

  /** A new card for the next move: the goal and feelings stay, the practice starts fresh. This card is saved first. */
  const another = async () => {
    if (saving !== 'saved' && !(await keep())) return
    setSaving('idle')
    setShare(false)
    chooseMove('')
    go('move')
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cardText(walk))
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const link = code && saving === 'saved' ? cardLink(page, code) : ''
  const hrefFor = (href: string) => bookingHref(withSourceTags(href, tags), { send: share, link })
  const glow = lightFor(walk)
  const read = cardRead(walk)
  const depth = screen === 'kept' || screen === 'fire' ? 6 : Math.min(Math.max(step, 0), 5)
  const offered = offeredMoves(walk)
  const suggested = offered.suggestion ? practiceFor(offered.suggestion.id) : null
  const goal = goalText(walk)
  const wantState = walk.want ? SATISFACTIONS.find((s) => s.channel === walk.want) : undefined
  const practice = playing ? practiceFor(walk.move) : null
  const part = PRACTICE.indexOf(screen)
  const outcome = outcomeOf(walk)
  const setReading = (key: 'before' | 'after', patch: Partial<Reading>) => set({ [key]: { ...walk[key], ...patch } })

  const frame = (n: number, title: ReactNode, hint: ReactNode, body: ReactNode, ready: boolean, nextLabel?: string) => (
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-200/75">
          {n} of 5
          {practice && part >= 0 && (
            <span className="ml-3 normal-case tracking-normal text-emerald-100/85">
              step {part + 1} of 5 in {practice.name}
            </span>
          )}
          {wantState && n > 3 && part < 0 && (
            <span className="ml-3 normal-case tracking-normal" style={{ color: glow }}>
              you want to feel {wantState.state}
            </span>
          )}
        </p>
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold leading-snug text-emerald-50 outline-none sm:text-3xl">
          {title}
        </h2>
        {hint && <p className="text-base leading-relaxed text-emerald-100/80">{hint}</p>}
      </div>
      {body}
      <div className="flex flex-wrap items-center gap-5 pt-1">
        <button type="button" onClick={next} className={go_on}>
          {nextLabel ?? (ready ? 'Next' : 'Skip this question')}
        </button>
        <button type="button" onClick={back} className={quiet}>
          Back
        </button>
      </div>
    </div>
  )

  return (
    <div className="relative isolate min-h-screen overflow-hidden">
      <ForestScene depth={depth} glow={glow} />
      <div className="mx-auto flex min-h-screen max-w-xl flex-col justify-end px-5 pb-32 pt-24">
        {screen === 'edge' && (
          <div className="space-y-6">
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-200/75">Coaching with Wendell Britt</p>
            <h1 ref={heading} tabIndex={-1} className="text-3xl font-semibold leading-tight text-emerald-50 outline-none sm:text-4xl">
              Before you book an hour of coaching with me, spend ten minutes finding the goal we work on.
            </h1>
            <p className="text-lg leading-relaxed text-emerald-100/85">
              First you name a goal. Then you pick which of five feelings come up when you think about that goal. After that
              you do one move from my Emotional Alchemy practice. A move is a five-step exercise that takes one hard feeling
              toward the feeling you want. At the end you keep a card with your answers. If you book a session, we start from
              that card.
            </p>
            <p className="text-base leading-relaxed text-emerald-100/75">
              You can skip any question. I see your card only if you send it to me when you book.
            </p>
            <div className="flex flex-wrap items-center gap-5">
              <button type="button" onClick={() => go('goal')} className={go_on}>
                Start
              </button>
              <a href="/coaching#book" className={quiet}>
                I’d rather book a time now
              </a>
            </div>
          </div>
        )}

        {screen === 'goal' &&
          frame(
            1,
            'What do you want help with right now?',
            'Pick the goal below that comes closest to yours, or write your own.',
            <div className="space-y-3">
              {EXPERIENCES.map((e) => (
                <button key={e.id} type="button" aria-pressed={walk.goal === e.id} onClick={() => set({ goal: walk.goal === e.id ? '' : e.id })} className={card(walk.goal === e.id)}>
                  <span className="text-base text-emerald-50">{e.text}</span>
                </button>
              ))}
              <button type="button" aria-pressed={walk.goal === 'own'} onClick={() => set({ goal: 'own' })} className={card(walk.goal === 'own')}>
                <span className="text-base text-emerald-50">Something else, in my own words</span>
              </button>
              {walk.goal === 'own' && (
                <label className="block">
                  <span className="sr-only">What you are reaching for</span>
                  <input className={field} maxLength={80} value={walk.goalOwn} onChange={(e) => set({ goalOwn: e.target.value })} placeholder="I want to…" />
                </label>
              )}
              <button type="button" aria-pressed={walk.goal === 'not-sure'} onClick={() => set({ goal: 'not-sure' })} className={card(walk.goal === 'not-sure')}>
                <span className="text-base text-emerald-50">I’m not sure yet</span>
              </button>
            </div>,
            !!goal,
          )}

        {screen === 'alive' &&
          frame(
            2,
            goal ? `When you think about “${goal}”, which feelings come up?` : 'When you think about what you want, which feelings come up?',
            'Tap a feeling to see its three levels: hard, steady and good. Then tap the level that matches how that feeling sits with you today. Pick as many feelings as are true for you.',
            <div className="space-y-3">
              {CHANNELS.map((c) => {
                const t = tone(c)
                const picked = walk.felt.find((f) => f.channel === c)
                const isOpen = open === c
                return (
                  <div
                    key={c}
                    className="rounded-2xl border bg-black/55 backdrop-blur-sm transition-shadow"
                    style={{
                      borderColor: picked ? t.gem : `${t.gem}55`,
                      borderWidth: picked ? ALTITUDE_TOKENS[picked.altitude].borderWidth : '1px',
                      boxShadow: picked ? `0 0 ${ALTITUDE_TOKENS[picked.altitude].glowRadius} ${t.glow}` : undefined,
                    }}
                  >
                    <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c)} className="flex min-h-14 w-full items-center gap-4 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200">
                      <span aria-hidden="true" className="text-3xl" style={{ color: t.gem }}>
                        {t.sigil}
                      </span>
                      <span className="flex-1">
                        <span className="block text-lg font-semibold text-emerald-50">
                          {t.emotion}
                          <span className="ml-2 text-sm font-normal" style={{ color: t.glow }}>
                            {t.label}
                          </span>
                        </span>
                        <span className="block text-sm text-emerald-100/75">
                          {picked ? `Today it feels like ${stateName(c, picked.altitude)}.` : `On the hard side it can feel ${everydayWords(c).join(' or ')}.`}
                        </span>
                      </span>
                    </button>
                    {isOpen && (
                      <div className="space-y-2 px-4 pb-4">
                        <p className="text-sm leading-relaxed text-emerald-100/80">{feelingJob(c)}</p>
                        {[...ALTITUDES].reverse().map((a: Altitude) => {
                          const on = picked?.altitude === a
                          const alt = ALTITUDE_TOKENS[a]
                          return (
                            <button
                              key={a}
                              type="button"
                              aria-pressed={on}
                              onClick={() => set({ felt: pickFelt(walk.felt, c, a), feltNotSure: false })}
                              className="flex min-h-12 w-full items-center justify-between rounded-xl px-4 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
                              style={{
                                border: `${alt.borderWidth} solid ${t.gem}`,
                                borderColor: on ? t.gem : `${t.gem}${Math.round(alt.borderOpacity * 160).toString(16).padStart(2, '0')}`,
                                background: on ? `${t.gem}40` : 'rgba(0,0,0,0.35)',
                                boxShadow: alt.glowRadius !== '0px' ? `0 0 ${alt.glowRadius} ${t.glow}55` : undefined,
                              }}
                            >
                              <span className="text-base capitalize text-emerald-50">{stateName(c, a)}</span>
                              <span className="text-xs text-emerald-100/70">{a === 'dissatisfied' ? 'hard' : a === 'neutral' ? 'steady' : 'good'}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
              <button type="button" aria-pressed={walk.feltNotSure} onClick={() => set({ felt: [], feltNotSure: !walk.feltNotSure })} className={chip(walk.feltNotSure)}>
                I’m not sure what I feel
              </button>
            </div>,
            walk.felt.length > 0,
          )}

        {screen === 'want' &&
          frame(
            3,
            'How do you want to feel when you reach your goal?',
            'Pick the one feeling you want most. The trees on this page light up in that feeling’s colour.',
            <div className="space-y-3">
              {SATISFACTIONS.map((s) => {
                const t = tone(s.channel)
                const on = walk.want === s.channel
                return (
                  <button
                    key={s.channel}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set({ want: on ? null : s.channel })}
                    className="block w-full min-h-11 rounded-2xl border bg-black/50 px-4 py-3 text-left backdrop-blur-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
                    style={{ borderColor: on ? t.gem : `${t.gem}55`, background: on ? `${t.gem}33` : undefined, boxShadow: on ? `0 0 12px ${t.glow}` : undefined }}
                  >
                    <span className="flex items-baseline gap-3">
                      <span aria-hidden="true" className="text-2xl" style={{ color: t.gem }}>
                        {t.sigil}
                      </span>
                      <span className="text-lg font-semibold capitalize text-emerald-50">{s.state}</span>
                      <span className="text-sm" style={{ color: t.glow }}>
                        {t.emotion}
                      </span>
                    </span>
                    <span className="mt-1 block text-sm leading-relaxed text-emerald-100/80">{s.means}</span>
                  </button>
                )
              })}
            </div>,
            !!walk.want,
          )}

        {screen === 'bramble' &&
          frame(
            4,
            'What gets in your way?',
            'You can skip both questions here. First, write a few words about the situation behind the hardest feeling you picked. Then tap any thought below that stops you from starting.',
            <div className="space-y-4">
              <label className="block space-y-2">
                <span className="text-sm text-emerald-100/80">The situation behind your hardest feeling, in a few words</span>
                <input className={field} maxLength={120} value={walk.about} onChange={(e) => set({ about: e.target.value })} placeholder="A conversation I keep putting off…" />
              </label>
              <div className="space-y-2">
                {BELIEFS.map((b) => (
                  <button key={b.belief} type="button" aria-pressed={walk.reservations.includes(b.belief)} onClick={() => set({ reservations: toggle(walk.reservations, b.belief) })} className={card(walk.reservations.includes(b.belief))}>
                    <span className="block text-base text-emerald-50">{b.belief}</span>
                    <span className="mt-1 block text-sm italic text-emerald-100/75">{b.sounds}</span>
                  </button>
                ))}
              </div>
            </div>,
            !!walk.about.trim() || walk.reservations.length > 0,
          )}

        {screen === 'move' &&
          frame(
            5,
            'Do one move from my Emotional Alchemy practice.',
            suggested
              ? `I picked this move for you. It starts from your ${suggested.hard} and works toward ${suggested.good}. You write a sentence or two at each of its five steps. You can pick a different move below, or skip this today.`
              : 'Pick one move. Each move has five short steps. You write a sentence or two at each step. You can also skip this today.',
            <div className="space-y-3">
              {offered.suggestion && (
                <button type="button" aria-pressed={walk.move === offered.suggestion.id} onClick={() => chooseMove(offered.suggestion!.id)} className={card(walk.move === offered.suggestion.id)}>
                  <span className="block text-xs uppercase tracking-[0.2em] text-amber-100/80">My pick for you</span>
                  <MoveFace m={offered.suggestion} />
                </button>
              )}
              <details className="rounded-2xl border border-emerald-200/20 bg-black/40 px-4 py-3" open={!offered.suggestion}>
                <summary className="min-h-11 cursor-pointer py-2 text-base text-emerald-50">{offered.suggestion ? 'Pick a different move' : 'The five moves'}</summary>
                <div className="mt-3 space-y-2">
                  {offered.others.map((m) => (
                    <button key={m.id} type="button" aria-pressed={walk.move === m.id} onClick={() => chooseMove(m.id)} className={card(walk.move === m.id)}>
                      <MoveFace m={m} />
                    </button>
                  ))}
                </div>
              </details>
              <button type="button" aria-pressed={walk.move === 'not-today'} onClick={() => chooseMove('not-today')} className={chip(walk.move === 'not-today')}>
                Not today
              </button>
            </div>,
            !!walk.move,
            walk.move === 'not-today' ? 'See my card' : walk.move ? 'Start the move' : undefined,
          )}

        {practice && screen === 'before' &&
          frame(
            5,
            'Before you start, rate two feelings from 0 to 10.',
            'Set each bar to how strong that feeling is right now. You rate them again after the last step, so you can see what this move changed.',
            <div className="space-y-3">
              <Scale label={`How much ${practice.hard} do you feel right now?`} value={walk.before.hard} color={tone(practice.from).gem} onSet={(n) => setReading('before', { hard: n })} />
              <Scale label={`How much ${practice.good} do you feel right now?`} value={walk.before.good} color={tone(practice.to).gem} onSet={(n) => setReading('before', { good: n })} />
            </div>,
            walk.before.hard !== null && walk.before.good !== null,
          )}

        {practice && screen === 'name' &&
          frame(
            5,
            practice.nameQuestion,
            <>
              Answer in a sentence or two. This question looks at your goal{goal ? `, “${goal}”,` : ''} from the <Element channel={practice.from} /> side.
            </>,
            <textarea className={`${field} min-h-32`} maxLength={400} value={walk.named} onChange={(e) => set({ named: e.target.value })} placeholder="Write what comes first. You can change it later." />,
            !!walk.named.trim(),
          )}

        {practice && screen === 'turn' &&
          frame(
            5,
            practice.turnQuestion,
            <>
              Your last answer is below. Look at that same situation from the <Element channel={practice.to} /> side, then answer the question above.
            </>,
            <div className="space-y-3">
              {walk.named.trim() && (
                <blockquote className="rounded-2xl border-l-4 bg-black/55 px-4 py-3 text-base italic leading-relaxed text-emerald-50" style={{ borderColor: tone(practice.from).gem }}>
                  {walk.named.trim()}
                </blockquote>
              )}
              <textarea className={`${field} min-h-32`} maxLength={400} value={walk.turned} onChange={(e) => set({ turned: e.target.value })} placeholder="Write what you notice from this side." />
            </div>,
            !!walk.turned.trim(),
          )}

        {practice && screen === 'act' &&
          frame(
            5,
            'What is one small step you can take in the next ten minutes?',
            `Pick a step small enough to finish today, one that moves you toward ${practice.good}. Do it now if you can, then come back and tell me.`,
            <div className="space-y-3">
              <textarea className={`${field} min-h-24`} maxLength={200} value={walk.act} onChange={(e) => set({ act: e.target.value })} placeholder="Send one text. Write one line. Open the file." />
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={walk.did === 'now'} onClick={() => set({ did: walk.did === 'now' ? '' : 'now' })} className={chip(walk.did === 'now')}>
                  I did it
                </button>
                <button type="button" aria-pressed={walk.did === 'later'} onClick={() => set({ did: walk.did === 'later' ? '' : 'later' })} className={chip(walk.did === 'later')}>
                  I’ll do it later today
                </button>
              </div>
            </div>,
            !!walk.act.trim(),
          )}

        {practice && screen === 'after' &&
          frame(
            5,
            'Now rate the same two feelings again.',
            'Set each bar to how strong that feeling is now.',
            <div className="space-y-3">
              <Scale label={`How much ${practice.hard} do you feel now?`} value={walk.after.hard} color={tone(practice.from).gem} onSet={(n) => setReading('after', { hard: n })} />
              <Scale label={`How much ${practice.good} do you feel now?`} value={walk.after.good} color={tone(practice.to).gem} onSet={(n) => setReading('after', { good: n })} />
              {outcome && outcome !== 'declined' && (
                <div role="status" className="space-y-1 rounded-2xl border bg-black/60 p-4" style={{ borderColor: tone(practice.to).gem }}>
                  <p className="text-base text-emerald-50">{shiftText(walk)}</p>
                  <p className="text-base leading-relaxed text-emerald-100/85">
                    {outcome === 'shift_confirmed'
                      ? `Your ${practice.hard} dropped by more than 2 or your ${practice.good} went up, so this counts as a real shift. Your card keeps these numbers, so we can look at them together in a session.`
                      : outcome === 'partial'
                        ? `Your ${practice.hard} went down a little. Your card keeps these numbers too.`
                        : `Your ${practice.hard} stayed where it was this time. If you book a session, we start right there.`}
                  </p>
                </div>
              )}
              {outcome === 'declined' && walk.after.hard !== null && walk.after.good !== null && (
                <p className="text-sm leading-relaxed text-emerald-100/75">You skipped the first rating, so your card keeps this move without numbers.</p>
              )}
            </div>,
            walk.after.hard !== null && walk.after.good !== null,
            'See my card',
          )}

        {screen === 'fire' && (
          <div className="space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-200/75">Your card</p>
              <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold leading-snug text-emerald-50 outline-none sm:text-3xl">
                {read.headline}
              </h2>
            </div>

            {read.readings.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                {read.readings.map((r) => {
                  const t = tone(r.channel)
                  return (
                    <div key={r.name} className="rounded-2xl border bg-black/55 p-4 backdrop-blur-sm" style={{ borderColor: `${t.gem}88` }}>
                      <p className="text-sm capitalize" style={{ color: t.gem }}>
                        <span aria-hidden="true">{t.sigil} </span>
                        {r.name}
                      </p>
                      <p className="mt-1 text-3xl font-semibold tabular-nums text-emerald-50">
                        <span className="text-emerald-100/50">{r.before}</span>
                        <span className="sr-only"> to </span>
                        <span aria-hidden="true" className="px-2 text-xl text-emerald-100/50">›</span>
                        {r.after}
                      </p>
                      <div aria-hidden="true" className="relative mt-3 h-2 rounded-full bg-white/10">
                        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${r.after * 10}%`, background: t.gem }} />
                        <div className="absolute inset-y-[-3px] w-0.5 bg-white/60" style={{ left: `calc(${r.before * 10}% - 1px)` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {(read.insight.length > 0 || read.step) && (
              <div className="space-y-3 text-lg leading-relaxed text-emerald-50">
                {read.insight.map((line) => (
                  <p key={line}>{line}</p>
                ))}
                {read.step && <p className="text-base text-emerald-100/85">{read.step}</p>}
              </div>
            )}

            <div className="space-y-4 rounded-2xl border bg-black/55 p-5 backdrop-blur-sm" style={{ borderColor: glow }}>
              <h3 className="text-xl font-semibold text-emerald-50">Bring this card to a session with me.</h3>
              <p className="text-base leading-relaxed text-emerald-100/85">
                In an hour together we start from the answers on this card. Then we do the next move on your goal. You pick the price below. Your hour counts toward my goal of 100 hours of coaching.
              </p>
              {saving === 'saved' ? (
                <label className="flex min-h-11 items-start gap-3 text-base text-emerald-50">
                  <input type="checkbox" className="mt-1 h-5 w-5" checked={share} onChange={(e) => setShare(e.target.checked)} />
                  <span>Send my card to Wendell with my booking.</span>
                </label>
              ) : (
                <div className="space-y-2">
                  <button type="button" onClick={keep} disabled={saving === 'saving'} className={go_on}>
                    {saving === 'saving' ? 'Saving your card…' : 'Save my card'}
                  </button>
                  <p className="text-sm leading-relaxed text-emerald-100/75">Save your card first if you want to send it to me with your booking. Saving gives you a private link that only you have.</p>
                  {saving === 'failed' && (
                    <p role="status" className="text-sm leading-relaxed text-amber-100">
                      Your card failed to save just now.{' '}
                      <button type="button" onClick={copy} className="underline underline-offset-4">
                        {copied ? 'Copied' : 'Copy your answers'}
                      </button>{' '}
                      instead, and bring them to your session.
                    </p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                {CAMPAIGN_TIERS.map((t) => (
                  <a key={t.href} href={hrefFor(t.href)} target="_blank" rel="noopener noreferrer" className={`${card(false)} text-center text-base font-semibold text-emerald-50`}>
                    {t.price}
                  </a>
                ))}
              </div>
            </div>

            {playing && (
              <div className="space-y-2">
                <button type="button" onClick={another} disabled={saving === 'saving'} className={chip(false)}>
                  {saving === 'saved' ? 'Walk another move' : 'Save this card and walk another move'}
                </button>
                <p className="text-sm leading-relaxed text-emerald-100/75">Each move gets its own card, so you keep this one.</p>
              </div>
            )}

            {saving === 'saved' && (
              <p role="status" className="text-sm leading-relaxed text-emerald-100/80">
                Your card is saved. Open this private link on any device to see it again: <span className="break-all text-amber-100">{link}</span>
              </p>
            )}

            <details className="rounded-2xl border border-emerald-200/20 bg-black/45 px-4 py-3 backdrop-blur-sm">
              <summary className="min-h-11 cursor-pointer py-2 text-base text-emerald-50">See all my answers</summary>
              <div className="mt-2 space-y-3 pb-2">
                {cardLines(walk).map((l) => (
                  <p key={l.label} className="text-base leading-relaxed text-emerald-50">
                    <span className="block text-xs uppercase tracking-[0.2em] text-emerald-200/75">{l.label}</span>
                    {l.text}
                  </p>
                ))}
              </div>
            </details>
          </div>
        )}

        {screen === 'kept' && (
          <div className="space-y-6">
            <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold leading-snug text-emerald-50 outline-none sm:text-3xl">
              Your saved cards
            </h2>
            {kept === null && <p className="text-base text-emerald-100/80">Finding your cards…</p>}
            {kept && kept.length === 0 && <p className="text-base text-emerald-100/80">Your cards show up here once you save one.</p>}
            {kept && kept.length > 0 && (
              <div className="space-y-3">
                {(showAll ? kept : kept.slice(0, 3)).map((k) => (
                  <div key={k.barId} className="rounded-2xl border border-emerald-200/25 bg-black/55 p-4">
                    <p className="text-lg font-semibold text-emerald-50">{k.bar.title}</p>
                    <p className="mt-1 text-base leading-relaxed text-emerald-100/85">{k.bar.text}</p>
                  </div>
                ))}
                {kept.length > 3 && !showAll && (
                  <button type="button" onClick={() => setShowAll(true)} className={quiet}>
                    Show all {kept.length}
                  </button>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-5">
              <button type="button" onClick={() => { setWalk(EMPTY_CAMPAIGN_WALK); setSaving('idle'); go('goal') }} className={go_on}>
                Start a new card
              </button>
              <a href="/coaching#book" className={quiet}>
                Book an hour with me
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
