/**
 * @file The resolver's rules, versioned (spec .specify/specs/council-graph-aware-orchestration, plan step 1).
 * @description A policy is data, so a rule change is a new version and a diff, not a code path. The resolver reads
 * rules from here and nowhere else; the same snapshot, policy version and intent give the same answer.
 */

export type NodeState = 'open' | 'done' | 'unknown'
export type LaneMode = 'automatic' | 'manual'
export type Boundary = 'none' | 'human-approval' | 'release-gate'

/** What a move needs from the world, by the type of the node it acts on. */
export interface MoveRule {
  move: string
  owner: string
  expected: string
  validator: string
  lane: LaneMode
  boundary: Boundary
}

export interface ResolverPolicy {
  version: string
  /** A hard-dependency walk stops at this many edges from the start node. */
  maxDepth: number
  /** ... or after this many nodes have been visited, whichever comes first. */
  maxNodes: number
  /** An edge older than this many days at the snapshot's `asOf` counts as stale and is not followed. */
  staleDays: number
  /** Who may write an edge that the resolver follows. An edge by anyone else is returned as unauthorized. */
  trustedSources: readonly string[]
  /** Moves by node type. A type with no rule yields a blocker naming the missing rule. */
  moves: Record<string, MoveRule>
}

export const POLICY_V1: ResolverPolicy = {
  version: 'resolver-policy-1',
  maxDepth: 6,
  maxNodes: 200,
  staleDays: 60,
  trustedSources: ['session', 'ticket', 'backfill', 'mcp', 'council-token'],
  moves: {
    ticket: { move: 'claim-ticket', owner: 'Regent', expected: 'ticket state done with a result link',
      validator: 'work.py done recorded; PR carries four sections', lane: 'automatic', boundary: 'none' },
    row: { move: 'await-answer', owner: 'Diplomat', expected: 'his answer on the board row',
      validator: 'read_answers state is answered', lane: 'manual', boundary: 'human-approval' },
    record: { move: 'write-record', owner: 'Architect', expected: 'the record in the store',
      validator: 'find_records returns it', lane: 'automatic', boundary: 'none' },
    pr: { move: 'review-pr', owner: 'Regent', expected: 'pull request merged or labelled ship-next',
      validator: 'check.sh --build green; PR state', lane: 'manual', boundary: 'release-gate' },
    goal: { move: 'pick-frontier', owner: 'Sage', expected: 'a named frontier node',
      validator: 'frontier tool lists it', lane: 'automatic', boundary: 'none' },
    bar: { move: 'unpack-bar', owner: 'Shaman', expected: 'a quest from the bar',
      validator: 'quest row exists', lane: 'manual', boundary: 'human-approval' },
    quest: { move: 'work-quest', owner: 'Challenger', expected: 'quest done', validator: 'quest state done',
      lane: 'manual', boundary: 'human-approval' },
  },
}
