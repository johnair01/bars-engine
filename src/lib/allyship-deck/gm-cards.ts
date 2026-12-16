import type { MoveCard } from './types'

/** Candidate GM edition: selection is not an authority grant. No player journal mutations. */
export const GM_CARDS: readonly MoveCard[] = [{
  id: 'GM-SHOW-SO-REGENT-ASSEMBLE-PARTY',
  num: '001', kind: 'move', move: 'show_up', operation: 'regent',
  domain: 'SKILLFUL_ORGANIZING', outputBar: 'artifact',
  title: 'Assemble the Party',
  submovePrompt: 'Create stewardship for a shared undertaking.',
  primaryQuestion: 'What conditions allow complementary agents to contribute independently?',
  campaignQuestion: 'What party does this milestone need?',
  defaultSubject: 'collective',
  optimizesFor: 'Independent agency, consent, attributable contributions and a shared center.',
  forbiddenMoves: ['Fabricate consent or independent execution', 'Grant authority through card selection', 'Merge contributions before receipts'],
  failureModes: ['One executor impersonates multiple independent agents', 'Overlapping write scopes', 'Integration without evidence'],
  remediation: 'Recover capacity and authority; isolate work scopes; obtain distinct execution receipts before integration.',
  action: 'Invite participants, establish a shared milestone and separate scopes, then verify capacity and acceptance.',
  capabilities: ['agency', 'connection', 'participation'],
  status: 'authored',
}]

/** A consultation artifact, not an execution receipt or native quest mutation. */
export function preparePartyAgreement(milestone: string, participants: readonly string[]) {
  const names = participants.map(p => p.trim()).filter(Boolean)
  if (!milestone.trim() || names.length < 2 || new Set(names).size !== names.length) return null
  return { cardId: GM_CARDS[0].id, milestone: milestone.trim(), participants: names.map(name => ({ name, acceptance: 'unverified' as const, execution: 'not_started' as const })), status: 'proposal' as const, authorityGranted: false, integrationReady: false }
}
