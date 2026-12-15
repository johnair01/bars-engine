'use client'

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

import {
  BELIEFS,
  CAMPAIGN_TIERS,
  DISSATISFACTIONS,
  EMPTY_CAMPAIGN_WALK,
  EXPERIENCES,
  OUTCOMES,
  SATISFACTIONS,
  ALIVE_GOOD,
  bookingHref,
  cardLines,
  cardLink,
  cardSheet,
  cardText,
  goalText,
  lightFor,
  newGuestCode,
  offeredMoves,
} from '@/lib/coaching/campaign-walk'
import type { CampaignWalk as Walk } from '@/lib/coaching/campaign-walk'
import { readSourceTags, withSourceTags } from '@/lib/coaching/source-tags'
import { toggle } from '@/lib/coaching/unpacking-walk'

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

type Screen = 'edge' | 'goal' | 'alive' | 'want' | 'bramble' | 'move' | 'moved' | 'fire' | 'kept'
const ORDER: Screen[] = ['edge', 'goal', 'alive', 'want', 'bramble', 'move', 'moved', 'fire']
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
  const heading = useRef<HTMLHeadingElement>(null)
  const moved = useRef(false)

  const set = (patch: Partial<Walk>) => setWalk((w) => ({ ...w, ...patch }))
  const go = (next: Screen) => {
    moved.current = true
    setScreen(next)
  }
  const step = ORDER.indexOf(screen)
  const next = () => go(ORDER[Math.min(step + 1, ORDER.length - 1)])
  const back = () => go(ORDER[Math.max(step - 1, 0)])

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

  const keep = async () => {
    const guest = ensureCode()
    setSaving('saving')
    try {
      const r = await fetch(`${apiBase}/api/patreon-demo/bar`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guest, barId: `walk-${Date.now().toString(36)}`, bar: cardSheet(walk) }),
      })
      setSaving(r.ok ? 'saved' : 'failed')
    } catch {
      setSaving('failed')
    }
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
  const depth = screen === 'kept' ? 6 : Math.max(step, 0)
  const offered = offeredMoves(walk)
  const goal = goalText(walk)
  const wantState = walk.want ? SATISFACTIONS.find((s) => s.channel === walk.want) : undefined

  const frame = (n: number, title: ReactNode, hint: ReactNode, body: ReactNode, ready: boolean, nextLabel?: string) => (
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-200/75">
          {n} of 6
          {wantState && n > 3 && (
            <span className="ml-3 normal-case tracking-normal" style={{ color: glow }}>
              walking toward {wantState.state}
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
          {nextLabel ?? (ready ? 'Walk on' : 'Walk on without answering')}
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
      <div className="mx-auto flex min-h-screen max-w-xl flex-col justify-end px-5 pb-10 pt-24">
        {screen === 'edge' && (
          <div className="space-y-6">
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-200/75">Coaching with Wendell Britt</p>
            <h1 ref={heading} tabIndex={-1} className="text-3xl font-semibold leading-tight text-emerald-50 outline-none sm:text-4xl">
              Before we talk, walk in a little way.
            </h1>
            <p className="text-lg leading-relaxed text-emerald-100/85">
              Six short steps. You name what you are reaching for, notice what is alive in you about it, and try one small
              move with that feeling. At the end you keep a card of what you found, and you can bring it to a session with me.
            </p>
            <p className="text-base leading-relaxed text-emerald-100/75">
              You can pass through any step without answering. Your card stays private unless you choose to send it to me.
            </p>
            <div className="flex flex-wrap items-center gap-5">
              <button type="button" onClick={() => go('goal')} className={go_on}>
                Walk in
              </button>
              <a href="/coaching#book" className={quiet}>
                I just want to book a time
              </a>
            </div>
          </div>
        )}

        {screen === 'goal' &&
          frame(
            1,
            'What are you reaching for right now?',
            'Pick the one closest to it, or put it in your own words.',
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
            goal ? `When you think about “${goal}”, what is alive in you right now?` : 'When you think about what you want, what is alive in you right now?',
            'Pick as many as are true. Hard feelings and good ones both count.',
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {DISSATISFACTIONS.map((d) => (
                  <button key={d.state} type="button" aria-pressed={walk.alive.includes(d.state)} onClick={() => set({ alive: toggle(walk.alive, d.state), aliveNotSure: false })} className={chip(walk.alive.includes(d.state))}>
                    {d.state}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {ALIVE_GOOD.map((s) => (
                  <button key={s.state} type="button" aria-pressed={walk.alive.includes(s.state)} onClick={() => set({ alive: toggle(walk.alive, s.state), aliveNotSure: false })} className={chip(walk.alive.includes(s.state))}>
                    {s.state}
                  </button>
                ))}
              </div>
              <button type="button" aria-pressed={walk.aliveNotSure} onClick={() => set({ alive: [], aliveNotSure: !walk.aliveNotSure })} className={chip(walk.aliveNotSure)}>
                I’m not sure what I feel
              </button>
            </div>,
            walk.alive.length > 0,
          )}

        {screen === 'want' &&
          frame(
            3,
            'How do you want it to feel?',
            'Pick the one you want most. The light ahead will take its colour.',
            <div className="space-y-3">
              {SATISFACTIONS.map((s) => (
                <button key={s.channel} type="button" aria-pressed={walk.want === s.channel} onClick={() => set({ want: walk.want === s.channel ? null : s.channel })} className={card(walk.want === s.channel)}>
                  <span className="block text-lg font-semibold capitalize text-emerald-50">{s.state}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-emerald-100/80">{s.means}</span>
                </button>
              ))}
            </div>,
            !!walk.want,
          )}

        {screen === 'bramble' &&
          frame(
            4,
            'Is anything in the way?',
            'Both of these are optional. Say what the feeling is about, and pick any thought that holds you back.',
            <div className="space-y-4">
              <label className="block space-y-2">
                <span className="text-sm text-emerald-100/80">What it is about, in a few words</span>
                <input className={field} maxLength={120} value={walk.about} onChange={(e) => set({ about: e.target.value })} placeholder="The talk I keep putting off…" />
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
            'Try one small move with it.',
            offered.suggestion
              ? 'This move starts from what is alive in you and heads toward what you want. Sit with its question for a minute. You can pick a different move, or leave it for today.'
              : 'Pick one move and sit with its question for a minute, or leave it for today.',
            <div className="space-y-3">
              {offered.suggestion && (
                <button type="button" aria-pressed={walk.move === offered.suggestion.id} onClick={() => set({ move: offered.suggestion!.id })} className={card(walk.move === offered.suggestion.id)}>
                  <span className="block text-xs uppercase tracking-[0.2em] text-amber-100/80">Suggested</span>
                  <span className="mt-1 block text-lg font-semibold text-emerald-50">{offered.suggestion.name}</span>
                  <span className="mt-1 block text-base leading-relaxed text-emerald-100/85">{offered.suggestion.prompt}</span>
                </button>
              )}
              <details className="rounded-2xl border border-emerald-200/20 bg-black/40 px-4 py-3" open={!offered.suggestion}>
                <summary className="min-h-11 cursor-pointer py-2 text-base text-emerald-50">{offered.suggestion ? 'A different move' : 'The moves'}</summary>
                <div className="mt-3 space-y-2">
                  {offered.others.map((m) => (
                    <button key={m.id} type="button" aria-pressed={walk.move === m.id} onClick={() => set({ move: m.id })} className={card(walk.move === m.id)}>
                      <span className="block text-base font-semibold text-emerald-50">{m.name}</span>
                      <span className="mt-1 block text-sm leading-relaxed text-emerald-100/80">{m.prompt}</span>
                    </button>
                  ))}
                </div>
              </details>
              <button type="button" aria-pressed={walk.move === 'not-today'} onClick={() => set({ move: 'not-today', outcome: '' })} className={chip(walk.move === 'not-today')}>
                Not today
              </button>
            </div>,
            !!walk.move,
          )}

        {screen === 'moved' &&
          (walk.move && walk.move !== 'not-today'
            ? frame(
                6,
                'Did anything move?',
                'There is no wrong answer. Nothing moving is worth knowing too.',
                <div className="space-y-2">
                  {OUTCOMES.map((o) => (
                    <button key={o.id} type="button" aria-pressed={walk.outcome === o.id} onClick={() => set({ outcome: o.id })} className={card(walk.outcome === o.id)}>
                      <span className="text-base text-emerald-50">{o.says}</span>
                    </button>
                  ))}
                </div>,
                !!walk.outcome,
                'To the fire',
              )
            : frame(6, 'That is fine. The fire is just ahead.', 'You can come back to a move any time.', null, true, 'To the fire'))}

        {screen === 'fire' && (
          <div className="space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-emerald-200/75">The fire</p>
              <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold leading-snug text-emerald-50 outline-none sm:text-3xl">
                Here is what you carried in.
              </h2>
            </div>
            <div className="space-y-3 rounded-2xl border bg-black/60 p-5 backdrop-blur-sm" style={{ borderColor: glow }}>
              {cardLines(walk).map((l) => (
                <p key={l.label} className="text-base leading-relaxed text-emerald-50">
                  <span className="block text-xs uppercase tracking-[0.2em] text-emerald-200/75">{l.label}</span>
                  {l.text}
                </p>
              ))}
            </div>

            {saving !== 'saved' ? (
              <div className="space-y-3">
                <button type="button" onClick={keep} disabled={saving === 'saving'} className={go_on}>
                  {saving === 'saving' ? 'Keeping your card…' : 'Keep my card'}
                </button>
                <p className="text-sm leading-relaxed text-emerald-100/75">
                  Your card is kept on a private link in this browser. No account, and nobody else sees it unless you send it.
                </p>
                {saving === 'failed' && (
                  <p role="status" className="text-sm leading-relaxed text-amber-100">
                    I couldn’t keep your card just now.{' '}
                    <button type="button" onClick={copy} className="underline underline-offset-4">
                      {copied ? 'Copied' : 'Copy it instead'}
                    </button>
                    , and you can still book below.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2" role="status">
                <p className="text-base text-emerald-50">Your card is kept.</p>
                <p className="text-sm leading-relaxed text-emerald-100/80">
                  This private link brings it back on any device: <span className="break-all text-amber-100">{link}</span>
                </p>
              </div>
            )}

            <div className="space-y-4 rounded-2xl border border-emerald-200/20 bg-black/50 p-5 backdrop-blur-sm">
              <h3 className="text-xl font-semibold text-emerald-50">Bring it to a session with me</h3>
              <p className="text-base leading-relaxed text-emerald-100/85">
                We start from what is on your card. Every session is the same hour; pick the price that works for you. Each one counts toward my 100 Hours of Cultivation.
              </p>
              {saving === 'saved' && (
                <label className="flex min-h-11 items-start gap-3 text-base text-emerald-50">
                  <input type="checkbox" className="mt-1 h-5 w-5" checked={share} onChange={(e) => setShare(e.target.checked)} />
                  <span>Send my card to Wendell with my booking.</span>
                </label>
              )}
              <div className="grid grid-cols-2 gap-3">
                {CAMPAIGN_TIERS.map((t) => (
                  <a key={t.href} href={hrefFor(t.href)} target="_blank" rel="noopener noreferrer" className={`${card(false)} text-center text-base font-semibold text-emerald-50`}>
                    {t.price}
                  </a>
                ))}
              </div>
            </div>
            <p className="text-sm leading-relaxed text-emerald-100/75">
              Not ready to book? Your card waits for you. Come back to it when you want to.
            </p>
          </div>
        )}

        {screen === 'kept' && (
          <div className="space-y-6">
            <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold leading-snug text-emerald-50 outline-none sm:text-3xl">
              Your cards from the forest
            </h2>
            {kept === null && <p className="text-base text-emerald-100/80">Finding your cards…</p>}
            {kept && kept.length === 0 && <p className="text-base text-emerald-100/80">There are no cards on this link yet.</p>}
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
                Walk again
              </button>
              <a href="/coaching#book" className={quiet}>
                Book a time
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
