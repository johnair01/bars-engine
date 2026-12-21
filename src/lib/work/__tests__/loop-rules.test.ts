import { describe, expect, it } from 'vitest'
import {
  cleanExemptions, cleanSkips, closeEvidence, closeResult, exemptionsOf, hashSessionSecret, makeSessionSecret,
  parseSessionKey, planAfter, sessionKeyOf, sessionSecretMatches, type LoopExemption,
} from '../loop-rules'

describe('work loop rules', () => {
  it('opens Wake Up, Open Up and Show Up in order', () => {
    expect(planAfter('wakeUp', [], [])).toEqual({ ok: true, steps: [{ move: 'openUp', status: 'open' }] })
    expect(planAfter('openUp', [], [])).toEqual({ ok: true, steps: [{ move: 'cleanUp', status: 'open' }] })
    expect(planAfter('showUp', [], [])).toMatchObject({ ok: false })
  })

  it('skips Clean Up or Grow Up with a validated reason, and never Wake Up, Open Up or Show Up (Wendell, 2026-12-20)', () => {
    expect(planAfter('openUp', [], [{ move: 'cleanUp', reason: 'no clean up needed' }]))
      .toEqual({ ok: true, steps: [{ move: 'cleanUp', status: 'skipped', reason: 'no clean up needed' }, { move: 'growUp', status: 'open' }] })
    expect(cleanSkips([{ move: 'cleanUp', reason: '' }])).toMatch(/needs a reason/)
    expect(planAfter('growUp', [], [{ move: 'cleanUp', reason: 'behind' }])).toMatchObject({ ok: false, error: expect.stringMatching(/not ahead/) })
    expect(cleanSkips([{ move: 'showUp', reason: 'done' }])).toMatch(/cannot be skipped/)
    expect(cleanSkips([{ move: 'wakeUp', reason: 'done' }])).toMatch(/cannot be skipped/)
  })

  it('keeps an exemption recorded by Wake Up or Open Up on the skipped stage', () => {
    const exemptions: LoopExemption[] = [
      { move: 'cleanUp', by: 'openUp', reason: 'nothing blocks the work' },
      { move: 'growUp', by: 'openUp', reason: 'the change is one line' },
    ]
    expect(planAfter('openUp', exemptions, [
      { move: 'cleanUp', reason: 'nothing blocks the work' },
      { move: 'growUp', reason: 'the change is one line' },
    ])).toEqual({
      ok: true,
      steps: [
        { move: 'cleanUp', status: 'skipped', reason: 'nothing blocks the work', exemptionBy: 'openUp' },
        { move: 'growUp', status: 'skipped', reason: 'the change is one line', exemptionBy: 'openUp' },
        { move: 'showUp', status: 'open' },
      ],
    })
  })

  it('records only Wake Up or Open Up exemptions, and only for Clean Up or Grow Up', () => {
    expect(cleanExemptions([{ move: 'cleanUp', reason: 'ok' }], 'wakeUp'))
      .toEqual([{ move: 'cleanUp', reason: 'ok', by: 'wakeUp' }])
    expect(cleanExemptions([{ move: 'cleanUp', reason: 'ok' }], 'cleanUp')).toMatch(/only Wake Up or Open Up/)
    expect(cleanExemptions([{ move: 'showUp', reason: 'ok' }], 'openUp')).toMatch(/only Clean Up and Grow Up/)
    expect(cleanExemptions([{ move: 'growUp', reason: ' ' }], 'openUp')).toMatch(/needs a reason/)
  })

  it('ignores exemptions on skipped or non-mandatory records when building the list', () => {
    expect(exemptionsOf([
      { move: 'wakeUp', status: 'done', exemption: [{ move: 'cleanUp', reason: 'clear', by: 'wakeUp' }] },
      { move: 'openUp', status: 'skipped', exemption: [{ move: 'growUp', reason: 'no', by: 'openUp' }] },
      { move: 'cleanUp', status: 'done', exemption: [{ move: 'growUp', reason: 'bad', by: 'cleanUp' }] },
    ])).toEqual([{ move: 'cleanUp', reason: 'clear', by: 'wakeUp' }])
  })

  it('needs a check result or an https link to close', () => {
    expect(closeEvidence({})).toMatch(/needs a check command/)
    expect(closeEvidence({ check: { command: 'npm test', exit: 1 } })).toEqual({ check: { command: 'npm test', exit: 1 } })
    expect(closeEvidence({ url: 'http://example.com' })).toMatch(/https/)
    expect(closeEvidence({ url: 'https://github.com/johnair01/bars-engine/pull/1' }))
      .toEqual({ url: 'https://github.com/johnair01/bars-engine/pull/1' })
    expect(closeEvidence({ check: { command: 'x', exit: 1.5 } })).toMatch(/integer/)
    const evidence = { check: { command: 'npm test', exit: 1 } }
    expect(closeResult('Checked the branch.', evidence)).toContain('check: npm test (exit 1)')
  })

  it('makes an unguessable per-chat key and verifies only its hash', () => {
    const secret = makeSessionSecret()
    const hash = hashSessionSecret(secret)
    expect(sessionSecretMatches(secret, hash)).toBe(true)
    expect(sessionSecretMatches(secret + 'x', hash)).toBe(false)
    const key = sessionKeyOf('session-1234', secret)
    expect(parseSessionKey(key)).toEqual({ id: 'session-1234', secret })
    expect(parseSessionKey('bad')).toBeNull()
  })
})
