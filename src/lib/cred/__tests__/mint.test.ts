import { describe, expect, it } from 'vitest'
import { agentFromStamp, signAgentName, verifyAgentName } from '../../board/agent-name'
import { authorStamp } from '../../board/author'
import { mintFor, mintLedger } from '../mint'

const S = 'test-secret'
const stamp = (by: string) => authorStamp({ via: 'council-token' }, by, S)

describe('signed agent name', () => {
  it('round-trips and rejects a changed name or secret', () => {
    const s = signAgentName('claude/tick worker', S)
    expect(verifyAgentName(s, S)).toBe('claude/tick worker')
    expect(verifyAgentName(s.replace('claude', 'codex'), S)).toBeNull()
    expect(verifyAgentName(s, 'other')).toBeNull()
    expect(verifyAgentName('plain-name', S)).toBeNull()
  })
  it('signs nothing and credits nothing without a secret', () => {
    expect(authorStamp({ via: 'council-token' }, 'zo', undefined)).toBe('mcp:council-token by zo')
    expect(agentFromStamp('mcp:council-token by zo', undefined)).toBeNull()
  })
  it('reads the name back from a stamp, never from an unsigned one', () => {
    expect(agentFromStamp(stamp('claude'), S)).toBe('claude')
    expect(agentFromStamp('mcp:council-token by claude', S)).toBeNull()
    expect(agentFromStamp('board', S)).toBeNull()
  })
})

describe('mint', () => {
  it('3 plain yes, 1 yes with note, 0 otherwise', () => {
    expect(mintFor('A', { decision: 'A' })).toBe(3)
    expect(mintFor('A', { decision: 'A', steer: ' x ' })).toBe(1)
    expect(mintFor('A', { decision: 'B' })).toBe(0)
    expect(mintFor('A', undefined)).toBe(0)
  })
  it('credits the signed agent and pays 25% forward to the superseded look', () => {
    const looks = [
      { id: 'l1', source: stamp('claude'), firstOption: 'A' },
      { id: 'l2', source: stamp('codex'), firstOption: 'A', supersedes: ['l1'] },
      { id: 'l3', source: 'mcp:council-token by forged', firstOption: 'A' },
    ]
    const r = mintLedger(looks, { l1: { decision: 'B' }, l2: { decision: 'A' }, l3: { decision: 'A' } }, S)
    expect(r).toEqual({ claude: 0.75, codex: 2.25 })
  })
})
