import { describe, expect, it } from 'vitest'

import { validateManifest, assertionName, assertionNames, LIMITS, STEP_KINDS, VIEWPORTS } from '../lib/manifest.mjs'

/** A manifest that validates, which each test then breaks one way. */
const valid = () => ({
  manifestVersion: 1,
  operation: 'browser-verify',
  id: 'probe-1',
  ticketId: 'ticket-1',
  commit: 'a'.repeat(40),
  accounts: { owner: { playerId: 'test-admin' }, partner: { playerId: 'foundry-partner' } },
  journeys: [
    {
      name: 'owner-desktop',
      account: 'owner',
      viewport: 'desktop',
      steps: [
        { kind: 'goto', path: '/between/farm.html', expectStatus: 200 },
        { kind: 'fonts' },
        { kind: 'shot', label: 'farm' },
      ],
    },
  ],
})

const problemsOf = manifest => validateManifest(manifest).problems.join('\n')

describe('the browser-verify manifest', () => {
  it('accepts a small manifest and names its assertions in order', () => {
    const manifest = valid()
    expect(validateManifest(manifest)).toEqual({ ok: true, problems: [] })
    expect(assertionNames(manifest)).toEqual([
      'owner-desktop #1 goto',
      'owner-desktop #2 fonts',
      'owner-desktop #3 shot',
    ])
  })

  it('names an assertion after the step, and prefixes the journey when the step has a name', () => {
    expect(assertionName('owner-desktop', 0, { kind: 'goto' })).toBe('owner-desktop #1 goto')
    expect(assertionName('owner-desktop', 0, { kind: 'goto', name: 'the farm answers' })).toBe('owner-desktop/the farm answers')
  })

  it('refuses a step kind that is not in the closed set', () => {
    const manifest = valid()
    manifest.journeys[0].steps.push({ kind: 'evaluate', code: 'while (true) {}' })
    expect(validateManifest(manifest).ok).toBe(false)
    expect(problemsOf(manifest)).toContain("kind 'evaluate' is not one of")
  })

  it('refuses a field a step kind does not take, so nothing rides along unread', () => {
    const manifest = valid()
    manifest.journeys[0].steps[0].command = 'rm -rf /'
    expect(problemsOf(manifest)).toContain('command is not a field a goto step takes')
  })

  it('refuses a path that is a URL rather than a path on the base', () => {
    const manifest = valid()
    manifest.journeys[0].steps[0].path = 'https://example.com/elsewhere'
    expect(problemsOf(manifest)).toContain('must be a path on the base URL')
  })

  it('refuses a commit that is not a full 40 characters', () => {
    const manifest = valid()
    manifest.commit = 'abc123'
    expect(problemsOf(manifest)).toContain('commit must be the 40 characters')
  })

  it('accepts HEAD as the commit a registered run verifies, and nothing looser', () => {
    const manifest = valid()
    manifest.commit = 'HEAD'
    expect(validateManifest(manifest)).toEqual({ ok: true, problems: [] })
    manifest.commit = 'head'
    expect(problemsOf(manifest)).toContain('commit must be the 40 characters')
  })

  it('refuses a journey whose account or viewport is not declared', () => {
    const manifest = valid()
    manifest.journeys[0].account = 'stranger'
    manifest.journeys[0].viewport = 'tablet'
    const problems = problemsOf(manifest)
    expect(problems).toContain('account must name one of accounts')
    expect(problems).toContain('viewport must be one of desktop, mobile')
  })

  it('refuses two journeys or two steps with the same name', () => {
    const manifest = valid()
    manifest.journeys.push({ ...manifest.journeys[0], steps: [{ kind: 'fonts' }] })
    manifest.journeys[0].steps[1].name = 'same'
    manifest.journeys[0].steps[2].name = 'same'
    const problems = problemsOf(manifest)
    expect(problems).toContain("'owner-desktop' is used twice")
    expect(problems).toContain("'same' is used twice in owner-desktop")
  })

  it('refuses more assertions than the limit, and a journey with no steps', () => {
    const manifest = valid()
    manifest.journeys[0].steps = Array.from({ length: LIMITS.stepsPerJourney + 1 }, () => ({ kind: 'fonts' }))
    expect(problemsOf(manifest)).toContain(`the limit is ${LIMITS.stepsPerJourney}`)

    const empty = valid()
    empty.journeys[0].steps = []
    expect(problemsOf(empty)).toContain('steps must be a non-empty list')
  })

  it('refuses a wait longer than the ceiling and a timeout outside it', () => {
    const manifest = valid()
    manifest.journeys[0].steps.push({ kind: 'wait', ms: LIMITS.waitMs + 1 })
    manifest.journeys[0].steps.push({ kind: 'fonts', timeout: LIMITS.stepTimeoutMs + 1 })
    const problems = problemsOf(manifest)
    expect(problems).toContain(`ms must be whole milliseconds between 0 and ${LIMITS.waitMs}`)
    expect(problems).toContain(`timeout must be whole milliseconds between 1000 and ${LIMITS.stepTimeoutMs}`)
  })

  it('refuses a text step with nothing to check and a count step with no bound', () => {
    const manifest = valid()
    manifest.journeys[0].steps.push({ kind: 'text', selector: '#cap' })
    manifest.journeys[0].steps.push({ kind: 'count', selector: '#stage canvas' })
    const problems = problemsOf(manifest)
    expect(problems).toContain('must hold one of contains, excludes, equals or matches')
    expect(problems).toContain('must hold one of equals, min or max')
  })

  it('refuses an invalid regular expression rather than letting it throw at run time', () => {
    const manifest = valid()
    manifest.journeys[0].steps.push({ kind: 'url', matches: '(' })
    expect(problemsOf(manifest)).toContain('is not a valid regular expression')
  })

  it('names every problem at once, not the first one', () => {
    const manifest = valid()
    manifest.operation = 'something-else'
    manifest.journeys[0].steps.push({ kind: 'nope' })
    expect(validateManifest(manifest).problems.length).toBeGreaterThan(1)
  })

  it('keeps the closed set and the viewports small enough to read', () => {
    expect(Object.keys(VIEWPORTS)).toEqual(['desktop', 'mobile'])
    expect(VIEWPORTS.mobile).toMatchObject({ width: 390, height: 844, isMobile: true, hasTouch: true })
    expect(VIEWPORTS.desktop).toMatchObject({ width: 1280, height: 800, deviceScaleFactor: 2 })
    expect(Object.keys(STEP_KINDS)).not.toContain('evaluate')
    expect(Object.keys(STEP_KINDS)).not.toContain('exec')
  })
})
