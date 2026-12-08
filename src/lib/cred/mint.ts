/**
 * @file Mint a vibeulon amount per answered look, credited to a signed agent name (council ticket cmxd7yp12).
 * @description Same rule as the slice-1 test in six-faces-council (research-agent-cred-001): a plain yes on the first
 * option mints 3, a yes with a steering note mints 1, any other answer 0. A look's mint goes to the agent whose
 * server-signed name is on the row; an unsigned or forged name earns nothing. When a look supersedes an earlier one,
 * 25% of the mint flows to the earlier look's agent first, so the round that came before is paid forward.
 */
import { agentFromStamp } from '../board/agent-name'

export type LookAnswer = { decision?: string | null; steer?: string | null }
export type LookRow = { id: string; source?: string | null; firstOption?: string | null; supersedes?: string[] }

export const PRIOR_ROUND_SHARE = 0.25

/** 3 plain yes, 1 yes with a note, 0 anything else (or no answer). */
export function mintFor(firstOption: string | null | undefined, answer: LookAnswer | null | undefined): number {
  if (!answer || !firstOption || answer.decision !== firstOption) return 0
  return (answer.steer ?? '').trim() ? 1 : 3
}

/** Cred per signed agent name, from looks and his answers. Rows with no verifiable name mint nothing. */
export function mintLedger(looks: LookRow[], answers: Record<string, LookAnswer>, secret?: string): Record<string, number> {
  const byId = new Map(looks.map((l) => [l.id, l]))
  const out: Record<string, number> = {}
  const pay = (look: LookRow | undefined, amount: number) => {
    const name = look ? agentFromStamp(look.source, secret) : null
    if (name && amount > 0) out[name] = (out[name] ?? 0) + amount
  }
  for (const l of looks) {
    let amount = mintFor(l.firstOption, answers[l.id])
    const prior = (l.supersedes ?? []).map((id) => byId.get(id)).filter((p): p is LookRow => !!p)
    if (prior.length && amount) {
      for (const p of prior) pay(p, (amount * PRIOR_ROUND_SHARE) / prior.length)
      amount *= 1 - PRIOR_ROUND_SHARE
    }
    pay(l, amount)
  }
  return out
}
