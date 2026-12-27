import { describe, expect, it } from 'vitest'
import { getOrCreateAgentPlayer, normalizeAgentName, type AgentPlayerClient } from '../agent-player'

type Row = {
  id: string
  name: string
  creatorType: string
  contactType: string
  contactValue: string
  inviteId: string
  onboardingComplete: boolean
}

const uniqueError = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })

function fakeDb(opts: { invites?: boolean } = {}) {
  const rows: Row[] = []
  let next = 0
  const client: AgentPlayerClient = {
    player: {
      async findUnique({ where }) {
        const { contactType, contactValue } = where.contactType_contactValue
        const row = rows.find((r) => r.contactType === contactType && r.contactValue === contactValue)
        return row ? { id: row.id } : null
      },
      async create({ data }) {
        if (rows.some((r) => r.contactType === data.contactType && r.contactValue === data.contactValue)) {
          throw uniqueError()
        }
        const row = { id: `p${++next}`, ...data }
        rows.push(row)
        return { id: row.id }
      },
    },
    invite: {
      async findFirst() {
        return opts.invites === false ? null : { id: 'inv1' }
      },
    },
  }
  return { client, rows }
}

describe('getOrCreateAgentPlayer', () => {
  it('gives the same name the same player twice', async () => {
    const { client, rows } = fakeDb()
    const first = await getOrCreateAgentPlayer('freebuff', client)
    const second = await getOrCreateAgentPlayer('freebuff', client)

    expect(first.created).toBe(true)
    expect(second).toEqual({ id: first.id, created: false })
    expect(rows).toHaveLength(1)
  })

  it('treats case and surrounding space as the same name', async () => {
    const { client, rows } = fakeDb()
    const first = await getOrCreateAgentPlayer('FreeBuff', client)
    const second = await getOrCreateAgentPlayer('  freebuff  ', client)

    expect(second.id).toBe(first.id)
    expect(rows).toHaveLength(1)
  })

  it('gives different names different players', async () => {
    const { client } = fakeDb()
    const a = await getOrCreateAgentPlayer('freebuff', client)
    const b = await getOrCreateAgentPlayer('claude/thread-x', client)

    expect(a.id).not.toBe(b.id)
    expect(b.created).toBe(true)
  })

  it("creates the row as an agent's own player", async () => {
    const { client, rows } = fakeDb()
    await getOrCreateAgentPlayer('Claude/Thread-X', client)

    expect(rows[0]).toMatchObject({
      name: 'claude/thread-x',
      creatorType: 'agent',
      contactType: 'agent',
      contactValue: 'claude/thread-x',
      inviteId: 'inv1',
      onboardingComplete: true,
    })
  })

  it('ends two racing calls with one player', async () => {
    const { client, rows } = fakeDb()
    const [a, b] = await Promise.all([
      getOrCreateAgentPlayer('freebuff', client),
      getOrCreateAgentPlayer('freebuff', client),
    ])

    expect(a.id).toBe(b.id)
    expect([a.created, b.created].filter(Boolean)).toHaveLength(1)
    expect(rows).toHaveLength(1)
  })

  it('refuses when the board has no invite to join through', async () => {
    const { client } = fakeDb({ invites: false })
    await expect(getOrCreateAgentPlayer('freebuff', client)).rejects.toThrow(/invite/i)
  })

  it('refuses an empty name', async () => {
    const { client } = fakeDb()
    await expect(getOrCreateAgentPlayer('   ', client)).rejects.toThrow(/name/i)
  })
})

describe('normalizeAgentName', () => {
  it('lowercases and trims', () => {
    expect(normalizeAgentName(' Claude/Thread-X ')).toBe('claude/thread-x')
  })
})
