import assert from 'node:assert'
import { it } from 'vitest'
import {
  attestAuthor,
  convenePerspective,
  qualifyInheritance,
  resolveConvening,
  type PerspectiveReport,
} from '../index'

it('convenes one face, keeps dissent and provenance, never mints', () => {
  // Fixture: Challenger challenged GROW-SO-ARCHITECT because integration capacity was already demonstrated;
  // the author agreed to Show Up instead.
  const inv = convenePerspective({
    proposedCardId: 'GROW-SO-ARCHITECT',
    proposedAction: 'Build more integration capacity before the next cycle.',
    missingFace: 'challenger',
    missingBecause: 'The proposal assumes integration capacity is lacking; nobody has tested that.',
  })
  assert.deepStrictEqual(inv.invited, ['challenger'], 'one face, never the full council')
  assert.strictEqual(inv.proposedCardTitle, 'Strengthen the System')

  assert.throws(
    () => convenePerspective({ proposedCardId: 'GROW-SO-ARCHITECT', proposedAction: 'x', missingFace: 'architect', missingBecause: 'y' }),
    /already holds/,
  )
  assert.throws(() => convenePerspective({ proposedCardId: 'NOPE', proposedAction: 'x', missingFace: 'sage', missingBecause: 'y' }), /unknown/)

  const report: PerspectiveReport = {
    face: 'challenger',
    provenance: 'roleplayed',
    stance: 'challenge',
    reasoning: 'Integration capacity is already demonstrated; strengthening it again is growth without leverage.',
  }
  const choice = { chosenCardId: 'SHOW-SO-ARCHITECT', because: 'The capacity exists; use it.' }

  const unsigned = resolveConvening(inv, report, choice)
  assert.strictEqual(unsigned.minted, false)
  assert.strictEqual(unsigned.status, 'draft')
  assert.strictEqual(unsigned.changedCourse, true)
  assert.strictEqual(unsigned.dissent, report.reasoning, 'dissent kept verbatim')
  assert.strictEqual(unsigned.signature, null, 'no simulated signature')
  assert.ok(!qualifyInheritance(unsigned).ok, 'unsigned draft does not qualify')

  const signed = resolveConvening(inv, report, choice, attestAuthor(new Date('2026-12-11T00:00:00Z')))
  assert.deepStrictEqual(qualifyInheritance(signed), { ok: true, missing: [] })

  // provenance is never blurred
  assert.throws(() => resolveConvening(inv, { ...report, provenance: 'independent_agent' }, choice), /receipt/)
  assert.throws(() => resolveConvening(inv, { ...report, receiptId: 'r1' }, choice), /roleplayed/)
  const agent = resolveConvening(inv, { ...report, provenance: 'independent_agent', receiptId: 'run-1' }, choice)
  assert.deepStrictEqual(agent.receipts, ['run-1'])
  assert.throws(() => resolveConvening(inv, { ...report, face: 'regent' }, choice), /invited/)
  assert.throws(() => resolveConvening(inv, report, { ...choice, because: ' ' }), /reason/)

  // an endorsement leaves no dissent; keeping the card is not a change of course
  const endorse = resolveConvening(inv, { ...report, stance: 'endorse' }, { chosenCardId: 'GROW-SO-ARCHITECT', because: 'ok' })
  assert.strictEqual(endorse.dissent, null)
  assert.strictEqual(endorse.changedCourse, false)

})
