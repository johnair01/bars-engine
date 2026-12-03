/**
 * The Summoning Bell's two tables, in bars-engine's own Postgres database.
 *
 * There is no second database and no second queue. A subscription is a callback URL and its signing secret; the
 * outbox is one row per (subscription, event) so the same event can never be delivered to the same receiver twice
 * under two ids. The tables come from `prisma/migrations/20261203190000_mcp_events`, and the queries here are plain
 * parameterized SQL, which keeps the Prisma schema untouched until that model is ruled on (spec: Decision 2).
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { randomUUID, createHash } from 'node:crypto'
import { filtersFrom, DEFAULT_TTL_MS, MAX_ATTEMPTS } from './policy'

export type EventsDb = PrismaClient | Prisma.TransactionClient

export type SubscriptionRow = {
  id: string
  clientId: string
  eventTypes: string[]
  callbackUrl: string
  secret: string
  filter: unknown
  state: string
  createdAt: Date
  expiresAt: Date | null
}

export type DeliveryRow = {
  id: string
  eventId: string
  subscriptionId: string
  type: string
  payload: unknown
  state: string
  attempts: number
  callbackUrl: string
  secret: string
  clientId: string
  leaseToken?: string
}

export function subscriptionIdentity(clientId: string, callbackUrl: string, name: string, filter: unknown): string {
  return createHash('sha256').update(JSON.stringify([clientId, callbackUrl, name, JSON.stringify(filtersFrom(filter))])).digest('hex')
}

/** Fixed-window database-backed budget; shared by all serverless instances. */
export async function reserveVerification(db: EventsDb, clientId: string): Promise<boolean> {
  const key = createHash('sha256').update(clientId).digest('hex')
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "mcp_event_verification_budget" ("id", "window_start", "count")
    VALUES (${key}, date_trunc('minute', now()), 1)
    ON CONFLICT ("id") DO UPDATE SET
      "count" = CASE WHEN "mcp_event_verification_budget"."window_start" = date_trunc('minute', now())
        THEN "mcp_event_verification_budget"."count" + 1 ELSE 1 END,
      "window_start" = date_trunc('minute', now())
    WHERE "mcp_event_verification_budget"."window_start" <> date_trunc('minute', now())
      OR "mcp_event_verification_budget"."count" < 6
    RETURNING "count"
  `
  return rows.length === 1
}

export async function createSubscription(db: EventsDb, input: {
  clientId: string
  name: string
  callbackUrl: string
  secret: string
  filter: unknown
  now?: Date
  authorizationExpiresAt?: Date
}): Promise<SubscriptionRow> {
  const identity = subscriptionIdentity(input.clientId, input.callbackUrl, input.name, input.filter)
  const id = 'sub_' + identity.slice(0, 40)
  const now = input.now ?? new Date()
  const expiresAt = new Date(Math.min(now.getTime() + DEFAULT_TTL_MS, input.authorizationExpiresAt?.getTime() ?? Infinity))
  if (expiresAt <= now) throw new Error('Authorization expired')
  const filter = JSON.stringify(filtersFrom(input.filter))
  const rows = await db.$queryRaw<SubscriptionRow[]>`
    INSERT INTO "mcp_event_subscriptions" ("id", "identity", "client_id", "event_types", "callback_url", "secret", "filter", "state", "created_at", "expires_at")
    VALUES (${id}, ${identity}, ${input.clientId}, ARRAY[${input.name}]::TEXT[], ${input.callbackUrl}, ${input.secret},
            ${filter}::jsonb, 'active', ${now}, ${expiresAt})
    ON CONFLICT ("identity") DO UPDATE
      SET "secret" = ${input.secret}, "state" = 'active', "expires_at" = ${expiresAt}
    RETURNING "id", "client_id" AS "clientId", "event_types" AS "eventTypes", "callback_url" AS "callbackUrl",
      "secret", "filter", "state", "created_at" AS "createdAt", "expires_at" AS "expiresAt"
  `
  const row = rows[0]
  if (!row) throw new Error('The subscription was not stored')
  return row
}

export async function listSubscriptions(db: EventsDb, clientId: string): Promise<SubscriptionRow[]> {
  return db.$queryRaw<SubscriptionRow[]>`
    SELECT "id", "client_id" AS "clientId", "event_types" AS "eventTypes", "callback_url" AS "callbackUrl",
      "secret", "filter", "state", "created_at" AS "createdAt", "expires_at" AS "expiresAt"
    FROM "mcp_event_subscriptions"
    WHERE "client_id" = ${clientId} AND "state" = 'active'
      AND ("expires_at" IS NULL OR "expires_at" > now())
    ORDER BY "created_at" DESC
  `
}

export async function revokeSubscription(db: EventsDb, input: {
  clientId: string
  id?: string
  callbackUrl?: string
}): Promise<number> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    UPDATE "mcp_event_subscriptions" SET "state" = 'revoked'
    WHERE "client_id" = ${input.clientId}
      AND (${input.id ?? null}::text IS NULL OR "id" = ${input.id ?? null})
      AND (${input.callbackUrl ?? null}::text IS NULL OR "callback_url" = ${input.callbackUrl ?? null})
    RETURNING "id"
  `
  return rows.length
}

/** The active subscriptions an event reaches, by type and by the lane filter the subscriber asked for. */
export async function subscriptionsFor(db: EventsDb, input: {
  type: string
  lanes: string[]
  ticketId?: string
}): Promise<SubscriptionRow[]> {
  const rows = await db.$queryRaw<SubscriptionRow[]>`
    SELECT "id", "client_id" AS "clientId", "event_types" AS "eventTypes", "callback_url" AS "callbackUrl",
      "secret", "filter", "state", "created_at" AS "createdAt", "expires_at" AS "expiresAt"
    FROM "mcp_event_subscriptions"
    WHERE "state" = 'active' AND ${input.type} = ANY("event_types")
      AND ("expires_at" IS NULL OR "expires_at" > now())
  `
  return rows.filter((s) => {
    const wanted = filtersFrom(s.filter)
    return (!wanted.ticketId || wanted.ticketId === input.ticketId) &&
      (wanted.lanes.length === 0 || input.lanes.some(lane => wanted.lanes.includes(lane)))
  })
}

/**
 * Fan one event out into the outbox. `ON CONFLICT DO NOTHING` on (subscription, event id) is the duplicate guard:
 * a replayed ticket transition or a retried request cannot make a second row, so no receiver can act twice.
 */
export async function queueDeliveries(db: EventsDb, event: {
  eventId: string
  type: string
  payload: unknown
  lanes: string[]
  ticketId?: string
}): Promise<number> {
  const subs = await subscriptionsFor(db, { type: event.type, lanes: event.lanes, ticketId: event.ticketId })
  let queued = 0
  for (const sub of subs) {
    const rows = await db.$queryRaw<{ id: string }[]>`
      INSERT INTO "mcp_event_deliveries" ("id", "event_id", "subscription_id", "type", "payload", "state",
        "attempts", "next_attempt_at", "created_at")
      VALUES (${`dlv_${randomUUID().replace(/-/g, '').slice(0, 24)}`}, ${event.eventId}, ${sub.id}, ${event.type},
        ${JSON.stringify(event.payload)}::jsonb, 'pending', 0, now(), now())
      ON CONFLICT ("subscription_id", "event_id") DO NOTHING
      RETURNING "id"
    `
    queued += rows.length
  }
  return queued
}

/** Claim one delivery immediately before sending; expired leases can be recovered.
 * At-least-once delivery: a crash after HTTP success may replay the same event id.
 */
export async function dueDeliveries(db: EventsDb, input: {
  now?: Date
  eventId?: string
  limit?: number
}): Promise<DeliveryRow[]> {
  const now = input.now ?? new Date()
  // An abandoned sixth claim is terminal, rather than an infinite crash retry.
  await db.$executeRaw`
    UPDATE "mcp_event_deliveries" SET "state" = 'failed', "last_error" = 'Delivery attempt budget exhausted',
      "lease_until" = NULL, "lease_token" = NULL
    WHERE "state" = 'pending' AND "attempts" >= ${MAX_ATTEMPTS}
      AND ("lease_until" IS NULL OR "lease_until" <= ${now})
  `
  const token = randomUUID()
  const until = new Date(now.getTime() + 120_000)
  return db.$queryRaw<DeliveryRow[]>`
    WITH candidate AS (
      SELECT d."id" FROM "mcp_event_deliveries" d
      JOIN "mcp_event_subscriptions" s ON s."id" = d."subscription_id"
      WHERE d."state" = 'pending' AND d."next_attempt_at" <= ${now} AND d."attempts" < ${MAX_ATTEMPTS}
        AND (d."lease_until" IS NULL OR d."lease_until" <= ${now})
        AND s."state" = 'active' AND s."expires_at" > ${now}
        AND (${input.eventId ?? null}::text IS NULL OR d."event_id" = ${input.eventId ?? null})
      ORDER BY d."next_attempt_at", d."id"
      LIMIT 1 FOR UPDATE OF d SKIP LOCKED
    ), claimed AS (
      UPDATE "mcp_event_deliveries" d SET "lease_token" = ${token}, "lease_until" = ${until}, "attempts" = d."attempts" + 1
      FROM candidate c WHERE d."id" = c."id" RETURNING d.*
    )
    SELECT d."id", d."event_id" AS "eventId", d."subscription_id" AS "subscriptionId", d."type",
      d."payload", d."state", d."attempts" - 1 AS "attempts", d."lease_token" AS "leaseToken",
      s."callback_url" AS "callbackUrl", s."secret", s."client_id" AS "clientId"
    FROM claimed d JOIN "mcp_event_subscriptions" s ON s."id" = d."subscription_id"
  `
}

export async function deliveryStillAuthorized(db: EventsDb, row: DeliveryRow): Promise<boolean> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT d."id" FROM "mcp_event_deliveries" d
    JOIN "mcp_event_subscriptions" s ON s."id" = d."subscription_id"
    WHERE d."id" = ${row.id} AND d."lease_token" = ${row.leaseToken ?? ''}
      AND d."lease_until" > now() AND s."state" = 'active' AND s."expires_at" > now()
      AND s."secret" = ${row.secret}
  `
  return rows.length === 1
}

export async function closeDelivery(db: EventsDb, input: {
  id: string
  leaseToken: string
  state: 'pending' | 'delivered' | 'failed'
  attempts: number
  status?: number | null
  error?: string | null
  nextAttemptAt?: Date | null
  now?: Date
}): Promise<boolean> {
  const now = input.now ?? new Date()
  const count = await db.$executeRaw`
    UPDATE "mcp_event_deliveries"
    SET "state" = ${input.state}, "attempts" = ${input.attempts}, "last_status" = ${input.status ?? null},
        "last_error" = ${input.error ? input.error.slice(0, 500) : null},
        "next_attempt_at" = ${input.nextAttemptAt ?? now},
        "delivered_at" = ${input.state === 'delivered' ? now : null}, "lease_token" = NULL, "lease_until" = NULL
    WHERE "id" = ${input.id} AND "lease_token" = ${input.leaseToken} AND "lease_until" > now()
  `
  return count === 1
}

/** The receipts a session reports: what is subscribed and what the outbox last did, secrets never included. */
export async function receiptSummary(db: EventsDb, limit = 20) {
  const subscriptions = await db.$queryRaw<{
    id: string; clientId: string; eventTypes: string[]; callbackUrl: string; state: string
  }[]>`
    SELECT "id", "client_id" AS "clientId", "event_types" AS "eventTypes", "callback_url" AS "callbackUrl", "state"
    FROM "mcp_event_subscriptions" ORDER BY "created_at" DESC LIMIT ${limit}
  `
  const deliveries = await db.$queryRaw<{
    id: string; eventId: string; subscriptionId: string; type: string; state: string; attempts: number
    lastStatus: number | null; lastError: string | null; nextAttemptAt: Date; createdAt: Date; deliveredAt: Date | null
  }[]>`
    SELECT "id", "event_id" AS "eventId", "subscription_id" AS "subscriptionId", "type", "state", "attempts",
      "last_status" AS "lastStatus", "last_error" AS "lastError", "next_attempt_at" AS "nextAttemptAt",
      "created_at" AS "createdAt", "delivered_at" AS "deliveredAt"
    FROM "mcp_event_deliveries" ORDER BY "created_at" DESC LIMIT ${limit}
  `
  return { subscriptions, deliveries }
}
