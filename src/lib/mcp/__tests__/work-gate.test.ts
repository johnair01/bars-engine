import { describe, expect, it } from 'vitest'
import { GATED_TOOLS, gateMode, toolCategory, workLoopGate, WORK_LOOP_GATE_ENV } from '@/lib/mcp/work-gate'

const lineOf = (lines: string[]) => {
  expect(lines).toHaveLength(1)
  expect(lines[0].startsWith('[work-loop-gate] ')).toBe(true)
  return JSON.parse(lines[0].slice('[work-loop-gate] '.length)) as Record<string, unknown>
}

describe('the work loop gate setting and tool table', () => {
  it('defaults to off, reads log-only and refuse from the env, and treats an unknown value as off', () => {
    expect(gateMode({})).toBe('off')
    expect(gateMode({ [WORK_LOOP_GATE_ENV]: 'log-only' })).toBe('log-only')
    expect(gateMode({ [WORK_LOOP_GATE_ENV]: 'refuse' })).toBe('refuse')
    expect(gateMode({ [WORK_LOOP_GATE_ENV]: 'anything' })).toBe('off')
  })

  it('puts the first gated set in work and treats an unknown name as work', () => {
    for (const name of GATED_TOOLS) expect(toolCategory(name)).toEqual({ category: 'work', known: true })
    expect(toolCategory('work_begin').category).toBe('loop-control')
    expect(toolCategory('list_tickets').category).toBe('read')
    expect(toolCategory('post_ticket').category).toBe('board-management')
    expect(toolCategory('not_a_real_tool')).toEqual({ category: 'work', known: false })
  })

  it('off passes a gated call silently with no loop and writes no record', async () => {
    let logged = 0
    const result = await workLoopGate({ name: 'put_content', args: {}, db: {}, env: {}, log: () => { logged += 1 } })
    expect(result).toBeNull()
    expect(logged).toBe(0)
  })

  it('passes a valid live loop with no record', async () => {
    const lines: string[] = []
    const result = await workLoopGate({
      name: 'put_content',
      args: { loop: { ticketId: 't1', claimId: 'c1', fencingToken: 2, moveId: 'm1', move: 'growUp' } },
      db: {
        workLoopClaim: { findUnique: async () => ({ id: 'c1', ticketId: 't1', sessionId: 's1', fencingToken: 2, status: 'active', leaseUntil: new Date(Date.now() + 600_000) }) },
        workLoopMove: { findUnique: async () => ({ id: 'm1', claimId: 'c1', ticketId: 't1', move: 'growUp', status: 'open' }) },
      },
      env: { [WORK_LOOP_GATE_ENV]: 'log-only' }, log: (line) => lines.push(line),
    })
    expect(result).toBeNull()
    expect(lines).toHaveLength(0)
  })

  it('treats an unknown tool as work and records it in log-only mode', async () => {
    const lines: string[] = []
    const result = await workLoopGate({
      name: 'not_a_real_tool', args: {}, db: {},
      env: { [WORK_LOOP_GATE_ENV]: 'log-only' }, log: (line) => lines.push(line),
    })
    expect(result).toBeNull()
    expect(lineOf(lines)).toMatchObject({ tool: 'not_a_real_tool', category: 'work', unknownTool: true,
      stage: 'loop_missing', missing: ['loop'], next: 'work_begin' })
  })

  it('log-only records a missing loop and never blocks, even when the store throws', async () => {
    const lines: string[] = []
    const result = await workLoopGate({
      name: 'put_content', args: {}, db: { workLoopClaim: { findUnique: async () => { throw new Error('db down') } } },
      env: { [WORK_LOOP_GATE_ENV]: 'log-only' }, log: (line) => lines.push(line),
    })
    expect(result).toBeNull()
    const rec = lineOf(lines)
    expect(rec).toMatchObject({
      event: 'work_loop_gate', mode: 'log-only', tool: 'put_content', category: 'work', unknownTool: false,
      stage: 'loop_missing', missing: ['loop'], next: 'work_begin', ticketId: null, sessionId: null,
    })
  })

  it('log-only records a malformed loop value and never blocks', async () => {
    const lines: string[] = []
    const result = await workLoopGate({
      name: 'post_rows', args: { loop: 'not-an-object' }, db: {},
      env: { [WORK_LOOP_GATE_ENV]: 'log-only' }, log: (line) => lines.push(line),
    })
    expect(result).toBeNull()
    expect(lineOf(lines)).toMatchObject({ stage: 'loop_invalid', missing: ['loop'], invalid: ['loop'], next: 'work_begin' })
  })

  it('refuse mode returns an MCP error naming the stage and next tool call', async () => {
    const lines: string[] = []
    const result = await workLoopGate({
      name: 'close_ticket', args: { id: 't1' }, db: {},
      env: { [WORK_LOOP_GATE_ENV]: 'refuse' }, log: (line) => lines.push(line),
    })
    expect(result?.isError).toBe(true)
    expect(result?.content[0].text).toMatch(/work loop gate refused close_ticket/)
    expect(result?.content[0].text).toMatch(/Call work_begin next/)
    expect(lineOf(lines)).toMatchObject({ tool: 'close_ticket', ticketId: 't1', mode: 'refuse', stage: 'loop_missing' })
  })

  it('lets read, loop control and board management tools through without a loop', async () => {
    for (const name of ['list_tickets', 'work_begin', 'post_ticket']) {
      const lines: string[] = []
      const result = await workLoopGate({
        name, args: {}, db: {}, env: { [WORK_LOOP_GATE_ENV]: 'refuse' }, log: (line) => lines.push(line),
      })
      expect(result).toBeNull()
      expect(lines).toHaveLength(0)
    }
  })
})
