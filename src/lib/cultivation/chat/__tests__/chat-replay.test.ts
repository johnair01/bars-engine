import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// The ticket's contract (cmxp4cqax05szkv9nyci2but5): one recorded chat, replayed through POST /api/mcp by two
// different clients, gives byte-identical answers at every turn; a reply naming no offered move is refused with the
// list again. Each client starts on an empty store, as a fresh deployment would.
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: { boardSave: {} } }))
const docs = vi.hoisted(() => new Map<string, Record<string, unknown>>())
vi.mock('@/lib/board/store', () => ({
  latestDoc: async (_b: string, c: string, id: string) => docs.get(`${c}/${id}`) ?? null,
}))
vi.mock('@/lib/board/session-write', () => ({
  sessionWrite: async (_db: unknown, ds: { collection: string; docId: string; data: Record<string, unknown> }[]) => {
    for (const d of ds) docs.set(`${d.collection}/${d.docId}`, d.data)
    return { written: ds.map((d) => d.docId), same: 0, refused: [] }
  },
}))

import { POST } from '@/app/api/mcp/route'
import { createCode, exchangeCode } from '@/lib/mcp-oauth'

const ORIGIN = 'https://bars-engine.vercel.app'

/** The recorded chat: what the player said, and which tool the chatting model sent it to. */
const CHAT: { tool: 'play_read' | 'play_say'; text?: string; say?: string }[] = [
  { tool: 'play_read', text: "Hi, what's next? I'm frustrated with my week and I want some peace." },
  { tool: 'play_say', say: '1' },
  { tool: 'play_read', text: 'ok, what now?' },
  { tool: 'play_say', say: '1: a dinner where my neighbours finally meet' },
  { tool: 'play_say', say: '1: peace' },
  { tool: 'play_say', say: '2: frustrated' },
  { tool: 'play_say', say: 'I guess the integrating one?' },
  { tool: 'play_say', say: '5' },
  { tool: 'play_say', say: '1: my shoulders dropped when I listed what I already did' },
  { tool: 'play_say', say: '1' },
  { tool: 'play_read', text: "what's next?" },
]

type Client = { name: string; authorization: string }

async function replay(client: Client): Promise<string[]> {
  docs.clear()
  const seen: string[] = []
  let digest = ''
  for (const [i, turn] of CHAT.entries()) {
    const args = turn.tool === 'play_read' ? { game: 'dinner', text: turn.text } : { game: 'dinner', say: turn.say, digest }
    const res = await POST(new NextRequest(`${ORIGIN}/api/mcp`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: client.authorization },
      body: JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name: turn.tool, arguments: args } }),
    }))
    const body = await res.json() as { result: { content: { text: string }[]; isError: boolean } }
    const text = body.result.content[0].text
    seen.push(`${body.result.isError ? 'refused' : 'ok'} ${text}`)
    digest = (JSON.parse(text) as { digest: string }).digest
  }
  return seen
}

describe('the recorded chat on two clients', () => {
  let chatgpt: Client
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'menu'
    const verifier = 'v'.repeat(43)
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const req = { clientId: 'https://chatgpt.com/client', redirectUri: 'https://chatgpt.com/connector/oauth/cb', codeChallenge: challenge }
    const ex = exchangeCode(createCode(req, 'test-admin'), verifier, req.clientId, req.redirectUri)
    if (!ex.ok) throw new Error(ex.description)
    chatgpt = { name: 'chatgpt', authorization: `Bearer ${ex.tokens.access_token}` }
  })

  it('gives byte-identical move lists and digests, and refuses the unoffered reply with the list again', async () => {
    const claude = await replay({ name: 'claude (council token)', authorization: 'Bearer menu' })
    const gpt = await replay(chatgpt)
    expect(gpt).toEqual(claude)
    expect(claude).toHaveLength(CHAT.length)

    const at = (i: number) => JSON.parse(claude[i].slice(claude[i].indexOf(' ') + 1)) as { text: string; refused?: string; moves: { id: string }[]; phase: string }
    expect(at(0).text.split('\n')).toEqual([
      'BAR "dinner": not planted yet.',
      'I heard: you feel Frustration (fire); you want Peace (earth).',
      "What's next:",
      '1. Plant this BAR',
      'Reply with a number. If the move asks a question, put your answer after the number, like "1: my answer".',
      expect.stringMatching(/^State [0-9a-f]{12}\.$/),
    ])
    expect(claude[6].startsWith('refused ')).toBe(true)
    expect(at(6).refused).toBe('"I guess the integrating one?" names no move on the list. Pick one of the numbers below.')
    expect(at(6).moves.map((m) => m.id)).toEqual(at(5).moves.map((m) => m.id))
    expect(at(7).text).toContain('You chose Integrate Gains.')
    expect(at(9).phase).toBe('refined')
    expect(at(10).text).toContain('This BAR is finished. You said: Yes, something moved toward it.')
  })
})
