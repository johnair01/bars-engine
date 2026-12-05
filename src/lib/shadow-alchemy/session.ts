/**
 * The Guardian's Adventure reducer: compassionate questcraft as a pure, versioned, replayable state machine.
 * Spec: `.specify/specs/shadow-alchemy-inheritance-001/spec.md`. No I/O, no database, no mint, no altitude.
 * Event model follows the shared cultivation contract (see `./types.ts`): each event carries an id, a retried id
 * changes nothing, and a refused event leaves the session as it was and says why.
 */
import { ELEMENTS, OUTCOME_IDS, RESERVATION_IDS, STEPS } from './types'
import type { BarDraft, InhabitantFixture, Outcomes, ShadowEvent, ShadowSession, Step, StepName } from './types'

/** mulberry32, as in `src/lib/founder-demo/scripted-run.ts:123-126`: the same seed gives the same order. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seededOrder<T>(items: readonly T[], seed: number): T[] {
  const next = rng(seed)
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const NOT_REACHED: Outcomes = {
  recognition: 'not_reached',
  permission: 'not_asked',
  enactment: 'not_reached',
  outcome: 'not_reached',
  capacity: null,
  developmentalChange: 'not_assessed',
}

export function start(fixture: InhabitantFixture, seed: number): ShadowSession {
  return {
    v: 1,
    fixtureId: fixture.id,
    seed,
    at: 'encounter',
    ended: null,
    authored: {},
    outcomes: { ...NOT_REACHED },
    offered: seededOrder(fixture.compassion, seed).map((l) => l.id),
    barDraft: null,
    seen: [],
  }
}

function nextStep(at: StepName): StepName {
  return STEPS[STEPS.indexOf(at) + 1]
}

/** Apply one event. Pure: returns a new session. */
export function apply(fixture: InhabitantFixture, s: ShadowSession, ev: ShadowEvent): Step {
  if (s.seen.includes(ev.id)) return { ok: true, session: s }
  const no = (refusal: string): Step => ({ ok: false, session: s, refusal })
  const mark = (next: ShadowSession): Step => ({ ok: true, session: { ...next, seen: [...next.seen, ev.id] } })
  const advance = (patch: Partial<ShadowSession>): Step => mark({ ...s, ...patch, at: nextStep(s.at!) })

  if (s.ended) return no('This adventure has ended; start a new one.')
  // Voluntary stop is accepted at every step and harvests nothing (spec FR3).
  if (ev.type === 'stop') return mark({ ...s, at: null, ended: 'stopped', barDraft: null })
  if (ev.type !== stepEvent(s.at!)) return no(`The adventure is at "${s.at}"; that is not the next step.`)

  switch (ev.type) {
    case 'ask':
      return advance({})

    case 'permission':
      if (!ev.granted) {
        return mark({ ...s, at: null, ended: 'declined', outcomes: { ...s.outcomes, permission: 'refused' } })
      }
      return advance({ outcomes: { ...s.outcomes, permission: 'granted' } })

    case 'function':
      if (!ev.text.trim()) return no('Name its job in your own words.')
      return advance({ authored: { ...s.authored, function: ev.text }, outcomes: { ...s.outcomes, recognition: 'recognized' } })

    case 'desire':
      if (!ev.text.trim()) return no('Name what it wants, in your own words.')
      return advance({ authored: { ...s.authored, desire: ev.text } })

    case 'ecology':
      if (!ELEMENTS.includes(ev.element)) return no('Pick one of the five feelings.')
      return advance({ authored: { ...s.authored, ecology: { element: ev.element, state: ev.state } } })

    case 'compassion':
      if (!s.offered.includes(ev.lineId)) return no('Pick one of the offered lines.')
      return advance({ authored: { ...s.authored, compassionLineId: ev.lineId } })

    case 'reservation': {
      if (ev.reservations !== 'none' && ev.reservations.some((r) => !RESERVATION_IDS.includes(r))) {
        return no('That reservation is not one of the six.')
      }
      // A referent stays a candidate until the player confirms it; it can only point at a reservation they chose.
      if (ev.referent && (ev.reservations === 'none' || !ev.reservations.includes(ev.referent.id))) {
        return no('A referent must point at a reservation you chose.')
      }
      const reservations = ev.reservations === 'none' ? 'none' : [...new Set(ev.reservations)]
      return advance({ authored: { ...s.authored, reservations, referent: ev.referent } })
    }

    case 'evidence':
      if (!ev.text.trim()) return no('Name one thing you have actually seen, in your own words.')
      return advance({ authored: { ...s.authored, evidence: ev.text } })

    case 'choose_quest': {
      const q = fixture.quests.find((x) => x.id === ev.questId)
      if (!q) return no('Pick one of the offered quests.')
      return advance({ authored: { ...s.authored, questId: q.id }, outcomes: { ...s.outcomes, capacity: q.capacity } })
    }

    case 'enact':
      return advance({
        authored: { ...s.authored, enactNote: ev.note },
        outcomes: { ...s.outcomes, enactment: ev.done ? 'enacted' : 'not_enacted' },
      })

    case 'return':
      if (!OUTCOME_IDS.includes(ev.outcome)) return no('That outcome is not one of the four.')
      // Mixed, none and declined are all valid endings of the return (spec FR4).
      return advance({ outcomes: { ...s.outcomes, outcome: ev.outcome } })

    case 'harvest': {
      // No automatic mint: a draft exists only after an explicit confirmation, and nothing is written (spec FR6).
      const barDraft = ev.confirmBar ? draftFor(fixture, s) : null
      return mark({ ...s, at: null, ended: 'complete', barDraft })
    }
  }
}

function stepEvent(at: StepName): ShadowEvent['type'] {
  const map: Record<StepName, ShadowEvent['type']> = {
    encounter: 'ask',
    permission: 'permission',
    function: 'function',
    desire: 'desire',
    ecology: 'ecology',
    compassion: 'compassion',
    reservation: 'reservation',
    evidence: 'evidence',
    quest_choice: 'choose_quest',
    enact: 'enact',
    return: 'return',
    harvest: 'harvest',
  }
  return map[at]
}

function draftFor(fixture: InhabitantFixture, s: ShadowSession): BarDraft {
  const quest = fixture.quests.find((q) => q.id === s.authored.questId)
  return {
    title: `${fixture.name}: ${quest?.title ?? 'an adventure'}`,
    visibility: 'private',
    evidenceKind: 'self-named',
    keepPath: 'src/actions/ontology-claim.ts#keepOntologyClaims',
    strandMetadata: {
      strand: 'shadow-alchemy',
      registry: ['049', '050', '060'],
      fixture: fixture.id,
      seed: s.seed,
      outcome: s.outcomes.outcome as BarDraft['strandMetadata']['outcome'],
    },
  }
}

/** Apply events in order from a fresh start; stops at the first refusal. */
export function replay(fixture: InhabitantFixture, seed: number, events: ShadowEvent[]): Step {
  let step: Step = { ok: true, session: start(fixture, seed) }
  for (const ev of events) {
    step = apply(fixture, step.session, ev)
    if (!step.ok) return step
  }
  return step
}

/** What another surface, log or tool may see: steps, tags and outcome fields; never the player's words. */
export function publicView(fixture: InhabitantFixture, s: ShadowSession) {
  return {
    v: s.v,
    fixtureId: s.fixtureId,
    seed: s.seed,
    at: s.at,
    tag: s.at ? fixture.tags[s.at] : null,
    ended: s.ended,
    outcomes: s.outcomes,
    hasBarDraft: s.barDraft !== null,
  }
}
