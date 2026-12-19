import './route.base'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { setBackend } from '@/lib/board/content-store'
import { memoryBackend } from '@/lib/board/__tests__/memory-backend'
import { POST } from '../route'

const KEY = 'test-council-key'
type Rpc = {
  result?: { content?: { type: string; text?: string }[]; isError?: boolean }
}

async function call(name: string, args: Record<string, unknown>): Promise<Rpc> {
  const req = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  return (await (await POST(req)).json()) as Rpc
}
const payload = (r: Rpc) => JSON.parse(r.result?.content?.[0]?.text ?? '{}') as Record<string, unknown>

describe('the work loop gate at the MCP boundary', () => {
  const gateLines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => String(c[0]))
    .filter((line) => line.startsWith('[work-loop-gate] '))
    .map((line) => JSON.parse(line.slice('[work-loop-gate] '.length)) as Record<string, unknown>)

  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    delete process.env.WORK_LOOP_GATE
    delete process.env.WORK_TOKEN_FREEBUFF
    setBackend(memoryBackend({}).backend)
  })

  it('off passes a gated call with no loop silently and writes the tool', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('put_content', { files: [{ path: 'council/callsheets/gate-off.md', text: '# off\n' }] })
      expect(r.result?.isError).toBe(false)
      expect((payload(r).results as { status: string }[])[0].status).toBe('written')
      expect(gateLines(warn)).toHaveLength(0)
    } finally { warn.mockRestore() }
  })

  it('log-only records a missing loop and still writes the tool', async () => {
    process.env.WORK_LOOP_GATE = 'log-only'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('put_content', { files: [{ path: 'council/callsheets/gate-missing.md', text: '# missing\n' }] })
      expect(r.result?.isError).toBe(false)
      expect((payload(r).results as { status: string }[])[0].status).toBe('written')
      const records = gateLines(warn)
      expect(records).toHaveLength(1)
      expect(records[0]).toMatchObject({
        event: 'work_loop_gate', mode: 'log-only', tool: 'put_content', category: 'work', unknownTool: false,
        stage: 'loop_missing', missing: ['loop'], next: 'work_begin', ticketId: null, sessionId: null,
      })
    } finally { warn.mockRestore() }
  })

  it('log-only passes a valid live loop with no record', async () => {
    process.env.WORK_LOOP_GATE = 'log-only'
    const claim = vi.spyOn(db.workLoopClaim, 'findUnique').mockResolvedValue({
      id: 'c1', ticketId: 't1', sessionId: 's1', fencingToken: 2, status: 'active',
      leaseUntil: new Date(Date.now() + 600_000),
    } as unknown as Awaited<ReturnType<typeof db.workLoopClaim.findUnique>>)
    type FindMove = (args: { where: { id: string } }) => Promise<unknown>
    const moves = db.workLoopMove as unknown as { findUnique?: FindMove }
    const originalMove = moves.findUnique
    moves.findUnique = async () => ({ id: 'm1', claimId: 'c1', ticketId: 't1', move: 'growUp', status: 'open' })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('put_content', { files: [{ path: 'council/callsheets/gate-valid.md', text: '# valid\n' }],
        loop: { ticketId: 't1', claimId: 'c1', fencingToken: 2, moveId: 'm1', move: 'growUp' } })
      expect(r.result?.isError).toBe(false)
      expect((payload(r).results as { status: string }[])[0].status).toBe('written')
      expect(gateLines(warn)).toHaveLength(0)
    } finally {
      warn.mockRestore(); claim.mockRestore()
      if (originalMove) moves.findUnique = originalMove
      else delete moves.findUnique
    }
  })

  it('log-only treats an unknown tool as work and records it', async () => {
    process.env.WORK_LOOP_GATE = 'log-only'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('not_a_real_tool', {})
      expect(r.result?.isError).toBe(true)
      expect(r.result?.content?.[0]?.text).toContain('unknown tool: not_a_real_tool')
      const records = gateLines(warn)
      expect(records).toHaveLength(1)
      expect(records[0]).toMatchObject({ tool: 'not_a_real_tool', category: 'work', unknownTool: true,
        stage: 'loop_missing', missing: ['loop'], next: 'work_begin' })
    } finally { warn.mockRestore() }
  })

  it('leaves read and loop control tools open without a loop', async () => {
    process.env.WORK_LOOP_GATE = 'refuse'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const listed = await call('list_tickets', {})
      expect(listed.result?.isError).toBe(false)
      const control = await call('work_release', {})
      expect(control.result?.isError).toBe(true)
      expect(control.result?.content?.[0]?.text).not.toContain('work loop gate refused')
      expect(gateLines(warn)).toHaveLength(0)
    } finally { warn.mockRestore() }
  })
})
