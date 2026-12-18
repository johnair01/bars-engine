/**
 * One Player row per agent name (NPG-1, .specify/specs/new-player-graph/spec.md).
 *
 * An agent that plays the graph needs a player to act as, the way a person does. The name it gives
 * ("freebuff", "claude/thread-x") is the whole identity: normalize it, look it up on the
 * @@unique([contactType, contactValue]) index, and create the row only when it is missing. Two
 * racing calls both create; the loser catches the unique error and reads the winner's row, so the
 * graph ends with one player per name rather than two.
 */
import { db } from '@/lib/db'

/** The slice of the Prisma client this module uses, so a test can hand it a fake. */
export interface AgentPlayerClient {
  player: {
    findUnique(args: {
      where: { contactType_contactValue: { contactType: string; contactValue: string } }
      select: { id: true }
    }): Promise<{ id: string } | null>
    create(args: {
      data: {
        name: string
        creatorType: string
        contactType: string
        contactValue: string
        inviteId: string
        onboardingComplete: boolean
      }
      select: { id: true }
    }): Promise<{ id: string }>
  }
  invite: {
    findFirst(args: { select: { id: true } }): Promise<{ id: string } | null>
  }
}

export type AgentPlayer = { id: string; created: boolean }

/** Lowercase and trim, so 'FreeBuff' and ' freebuff ' are the same player. */
export function normalizeAgentName(name: string): string {
  return name.trim().toLowerCase()
}

function isUniqueViolation(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { code?: string }).code === 'P2002'
}

function readByName(client: AgentPlayerClient, name: string) {
  return client.player.findUnique({
    where: { contactType_contactValue: { contactType: 'agent', contactValue: name } },
    select: { id: true },
  })
}

export async function getOrCreateAgentPlayer(
  rawName: string,
  client: AgentPlayerClient = db as unknown as AgentPlayerClient
): Promise<AgentPlayer> {
  const name = normalizeAgentName(rawName)
  if (!name) throw new Error('An agent player needs a name')

  const found = await readByName(client, name)
  if (found) return { id: found.id, created: false }

  // Player.inviteId is required, so an agent joins through the first invite on the books, the way
  // spawnArchetypeAgent does it (src/actions/archetype-agent-ecology.ts).
  const invite = await client.invite.findFirst({ select: { id: true } })
  if (!invite) throw new Error('No invite record available for agent player creation')

  try {
    const created = await client.player.create({
      data: {
        name,
        creatorType: 'agent',
        contactType: 'agent',
        contactValue: name,
        inviteId: invite.id,
        onboardingComplete: true,
      },
      select: { id: true },
    })
    return { id: created.id, created: true }
  } catch (e) {
    if (!isUniqueViolation(e)) throw e
    const raced = await readByName(client, name)
    if (!raced) throw e
    return { id: raced.id, created: false }
  }
}
