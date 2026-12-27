/**
 * Headless runner for the Guardian's Adventure: `(fixture, seed, events)` in, transcript out. Deterministic: the same
 * triple gives a byte-identical transcript (spec FR2). Any surface (2D page, 3D scene, MCP read tool) can call it.
 */
import { apply, publicView, start } from './session'
import type { InhabitantFixture, ShadowEvent, ShadowSession, StepName, StepTag } from './types'

export interface TranscriptLine {
  step: StepName | null
  tag: StepTag | null
  event: ShadowEvent['type']
  /** The fixture's authored line, when the step has one. The system writes none of its own. */
  inhabitant?: string
  refused?: string
}

export interface Transcript {
  fixtureId: string
  seed: number
  offered: string[]
  lines: TranscriptLine[]
  final: ReturnType<typeof publicView>
  session: ShadowSession
}

function inhabitantLine(fixture: InhabitantFixture, at: StepName, ev: ShadowEvent): string | undefined {
  if (ev.type === 'ask') return fixture.greeting
  if (ev.type === 'permission' && !ev.granted) return fixture.refusal
  if (ev.type === 'compassion') return fixture.compassion.find((l) => l.id === ev.lineId)?.inhabitantAnswer
  return undefined
}

export function run(fixture: InhabitantFixture, seed: number, events: ShadowEvent[]): Transcript {
  let session = start(fixture, seed)
  const lines: TranscriptLine[] = []
  for (const ev of events) {
    const at = session.at
    const step = apply(fixture, session, ev)
    const line: TranscriptLine = { step: at, tag: at ? fixture.tags[at] : null, event: ev.type }
    if (step.ok && at) {
      const said = inhabitantLine(fixture, at, ev)
      if (said) line.inhabitant = said
    }
    if (!step.ok) line.refused = step.refusal
    lines.push(line)
    session = step.session
    if (!step.ok) break
  }
  return { fixtureId: fixture.id, seed, offered: session.offered, lines, final: publicView(fixture, session), session }
}
