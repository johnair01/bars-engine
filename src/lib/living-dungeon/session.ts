/**
 * The Living Dungeon run reducer (Step 1). Pure, versioned, replayable. It reuses the Step 0 reducer for the audience a
 * subdued owner opens and adds no runtime of its own. Event model as Step 0 and the shared cultivation contract: each
 * event carries an id, a retried id changes nothing, and a refused event leaves the session as it was and says why.
 * Combat is an abstract outcome here; Step 2 is where it is felt (spec "Purpose").
 */
import { rng } from '@/lib/shadow-alchemy/session'
import { apply as applyAudience, start as startAudience } from '@/lib/shadow-alchemy/session'
import { layout } from './layout'
import { ALLY_OPERATIONS, PLAYER_OPERATIONS, VERB_PATHS } from './types'
import type { CandidateBar, DungeonEvent, DungeonFixture, DungeonSession, DungeonStep, RunInputs } from './types'

export const START_INPUTS: RunInputs = { gateOpen: false, allyId: null }

export function start(fixture: DungeonFixture, seed: number, inputs: RunInputs = START_INPUTS): DungeonSession {
  return {
    v: 1,
    fixtureId: fixture.id,
    seed,
    inputs,
    chambers: layout(fixture, inputs),
    at: 0,
    phase: 'encounter',
    ended: null,
    log: [],
    ops: [],
    summon: null,
    satchel: [],
    pending: null,
    routes: [],
    audience: null,
    audienceAvailable: false,
    joined: false,
    seen: [],
  }
}

const refuse = (session: DungeonSession, refusal: string): DungeonStep => ({ ok: false, session, refusal })

/** The seed picks which authored title a monster drops; the same seed always picks the same one (spec FR10). */
function drop(fixture: DungeonFixture, s: DungeonSession, monsterId: string): CandidateBar {
  const m = fixture.monsters[monsterId]
  const chamber = s.chambers[s.at as number].id
  const pick = rng(s.seed + (s.at as number) * 7919)
  const title = m.drops[Math.floor(pick() * m.drops.length)]
  return {
    id: `${fixture.id}:${s.seed}:${chamber}`,
    title,
    status: 'seed',
    visibility: 'private',
    minted: false,
    strandMetadata: { strand: 'living-dungeon', registry: ['LD-005', 'LD-018'], fixture: fixture.id, seed: s.seed, chamber, monster: m.id },
  }
}

/** Leave the current chamber: the summon wears off by one chamber, and the run moves on or ends complete. */
function advance(s: DungeonSession): DungeonSession {
  const summon = s.summon && s.summon.chambersLeft > 1 ? { ...s.summon, chambersLeft: s.summon.chambersLeft - 1 } : null
  const next = (s.at as number) + 1
  if (next >= s.chambers.length) return { ...s, summon, ops: [], at: null, phase: null, ended: 'complete' }
  return { ...s, summon, ops: [], at: next, phase: 'encounter' }
}

function step(fixture: DungeonFixture, s: DungeonSession, ev: DungeonEvent): DungeonStep {
  if (ev.type === 'metabolize') {
    if (ev.verb === 'transmit') return refuse(s, 'Passing a BAR to someone else waits for an approval step this run does not have.')
    const bar = s.satchel.find((b) => b.id === ev.barId)
    if (!bar) return refuse(s, 'That BAR is not in the satchel.')
    return { ok: true, session: { ...s, routes: [...s.routes, { barId: bar.id, verb: ev.verb, path: VERB_PATHS[ev.verb] }] } }
  }
  if (ev.type === 'stop') {
    if (s.ended) return refuse(s, 'The run has already ended.')
    return { ok: true, session: { ...s, at: null, phase: null, ended: 'stopped', pending: null } }
  }
  if (s.ended || s.at === null) return refuse(s, 'The run has ended.')
  const chamber = s.chambers[s.at]
  const boss = chamber.monster === null

  switch (s.phase) {
    case 'encounter': {
      if (ev.type === 'summon') {
        if (!s.inputs.allyId) return refuse(s, 'No ally has joined yet.')
        if (s.summon) return refuse(s, 'The ally is already here.')
        return { ok: true, session: { ...s, summon: { allyId: s.inputs.allyId, chambersLeft: fixture.summonChambers } } }
      }
      if (ev.type === 'use') {
        const allowed = PLAYER_OPERATIONS.includes(ev.op) || (s.summon !== null && ALLY_OPERATIONS.includes(ev.op))
        if (!allowed) return refuse(s, `${ev.op} needs a summoned ally.`)
        return { ok: true, session: { ...s, ops: [...s.ops, ev.op] } }
      }
      if (ev.type !== 'resolve') return refuse(s, 'This chamber waits for the encounter to resolve.')
      const log = [...s.log, { chamber: chamber.id, result: ev.result, ops: s.ops, ally: s.summon !== null }]
      // Subdued never means killed (sprout/slice/fight.js:3). Victory opens an audience; it proves nothing (MC-013).
      if (boss) {
        if (ev.result === 'fled') return { ok: true, session: advance({ ...s, log }) }
        return { ok: true, session: { ...s, log, phase: 'audience_offer', audienceAvailable: true } }
      }
      if (ev.result === 'fled') return { ok: true, session: advance({ ...s, log }) }
      return { ok: true, session: { ...s, log, phase: 'loot', pending: drop(fixture, s, chamber.monster as string) } }
    }
    case 'loot': {
      if (ev.type === 'take_drop') return { ok: true, session: advance({ ...s, satchel: [...s.satchel, s.pending as CandidateBar], pending: null }) }
      if (ev.type === 'leave_drop') return { ok: true, session: advance({ ...s, pending: null }) }
      return refuse(s, 'Take the drop or leave it.')
    }
    case 'audience_offer': {
      if (ev.type !== 'audience') return refuse(s, 'Open the audience or skip it.')
      if (ev.choice === 'skip') return { ok: true, session: advance(s) }
      return { ok: true, session: { ...s, phase: 'audience', audience: startAudience(fixture.owner, s.seed) } }
    }
    case 'audience': {
      if (ev.type !== 'audience_event') return refuse(s, 'The audience is under way.')
      const r = applyAudience(fixture.owner, s.audience as NonNullable<DungeonSession['audience']>, ev.event)
      if (!r.ok) return refuse(s, r.refusal)
      const audience = r.session
      if (!audience.ended) return { ok: true, session: { ...s, audience } }
      // Only a completed audience can lead to joining; a declined or stopped one ends the run complete (spec FR6).
      if (audience.ended === 'complete') return { ok: true, session: { ...s, audience, phase: 'join_offer' } }
      return { ok: true, session: advance({ ...s, audience }) }
    }
    case 'join_offer': {
      if (ev.type !== 'join') return refuse(s, 'Ask the owner to join, or not now.')
      const joined = ev.choice === 'ask' && fixture.joins
      return { ok: true, session: advance({ ...s, joined }) }
    }
    default:
      return refuse(s, 'No step is waiting.')
  }
}

/** Apply one event. Pure: returns a new session. A repeated event id changes nothing. */
export function apply(fixture: DungeonFixture, s: DungeonSession, ev: DungeonEvent): DungeonStep {
  if (s.seen.includes(ev.id)) return { ok: true, session: s }
  const r = step(fixture, s, ev)
  return r.ok ? { ok: true, session: { ...r.session, seen: [...r.session.seen, ev.id] } } : r
}

/** The next run's inputs: joining opens the gate and makes the owner summonable (spec FR7, FR8). */
export function nextInputs(fixture: DungeonFixture, s: DungeonSession): RunInputs {
  const joined = s.joined || s.inputs.allyId !== null
  return { gateOpen: joined, allyId: joined ? fixture.owner.id : null }
}

export function replay(fixture: DungeonFixture, seed: number, events: DungeonEvent[], inputs: RunInputs = START_INPUTS): DungeonStep {
  let r: DungeonStep = { ok: true, session: start(fixture, seed, inputs) }
  for (const ev of events) {
    r = apply(fixture, r.session, ev)
    if (!r.ok) return r
  }
  return r
}

/** What a surface, log or tool may see: chambers, results and BAR titles; never the player's own words. */
export function publicView(s: DungeonSession) {
  return {
    v: s.v,
    fixtureId: s.fixtureId,
    seed: s.seed,
    chambers: s.chambers,
    at: s.at === null ? null : s.chambers[s.at].id,
    phase: s.phase,
    ended: s.ended,
    log: s.log,
    summon: s.summon,
    satchel: s.satchel.map((b) => ({ id: b.id, title: b.title, status: b.status, visibility: b.visibility, minted: b.minted })),
    routes: s.routes,
    audienceAvailable: s.audienceAvailable,
    audienceEnded: s.audience?.ended ?? null,
    joined: s.joined,
  }
}
