/**
 * Qualifies proposed "must" statements against the three existing authorities.
 * This is a read-only source check, not a new move gate. Exact text records a source match rather than semantic entailment. It prevents an
 * agent's paraphrase from quietly becoming an additional requirement.
 */
export type RequirementScope = 'move' | 'ticket' | 'work'
export type RequirementClaim = { scope: RequirementScope; text: string }
export type RequirementSource = {
  moveNeeds: readonly string[]
  ticketDone?: string | null
}
export type RequirementQualification = RequirementClaim & {
  supported: boolean
  source: 'next_move.needs' | 'ticket.contract.done' | 'work_finish.evidence' | null
  reason?: string
}

export const WORK_FINISH_EVIDENCE = ['A check result or an https link'] as const

/** A supported claim keeps its scope. It does not authorize work or settle a move. */
export function qualifyRequirementClaims(
  source: RequirementSource,
  claims: readonly RequirementClaim[],
): RequirementQualification[] {
  return claims.map(claim => {
    const text = typeof claim.text === 'string' ? claim.text.trim() : ''
    const scope = claim.scope
    const supported = scope === 'move'
      ? source.moveNeeds.includes(text)
      : scope === 'ticket'
        ? text.length >= 8 && !!source.ticketDone?.includes(text)
        : scope === 'work'
          ? WORK_FINISH_EVIDENCE.some(field => field === text)
          : false
    return {
      scope, text, supported,
      source: supported ? (scope === 'move' ? 'next_move.needs' : scope === 'ticket' ? 'ticket.contract.done' : 'work_finish.evidence') : null,
      ...(!supported ? { reason: 'No exact source in this scope; keep it as a proposal, not a required gate.' } : {}),
    }
  })
}
