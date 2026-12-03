/**
 * The MCP methods behind the events extension: `events/list`, `events/subscribe`, `events/unsubscribe`.
 *
 * The route answers them on the same endpoint as the tools, because a client subscribes where it read the catalog.
 * A subscription is taken only over webhook: ChatGPT opens no stream and answers no poll, so any other mode is
 * refused with a sentence rather than left to time out.
 */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import {
  EVENTS_EXTENSION, EVENT_CATALOG, argumentFault, callbackUrlFault, filtersFrom, secretFault, subscriptionFault,
} from './policy'
import { createSubscription, listSubscriptions, revokeSubscription, subscriptionIdentity, reserveVerification } from './store'
import { verifyCallback } from './deliver'

type RpcId = string | number | null | undefined
export type EventsCaller = { clientId: string; canWrite: boolean; authorizationExpiresAt: Date }

const NO_STORE = { 'Cache-Control': 'no-store' }

function rpcResult(id: RpcId, result: Record<string, unknown>) {
  return NextResponse.json({ jsonrpc: '2.0', id, result: { resultType: 'complete', ...result } }, { headers: NO_STORE })
}

function rpcError(id: RpcId, code: number, message: string, status: number, data?: Record<string, unknown>) {
  return NextResponse.json(
    { jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } },
    { status, headers: NO_STORE },
  )
}

function deliveryOf(params: Record<string, unknown>) {
  const raw = params.delivery
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
}

/** -32027 is SEP-3415's CallbackEndpointError; OpenAI's guide still shows -32015, so the data names both. */
const CALLBACK_ENDPOINT_ERROR = -32015

export async function eventsMethod(
  id: RpcId,
  method: string,
  params: Record<string, unknown>,
  missing: number,
  caller: EventsCaller,
  deps: {
    reserve?: typeof reserveVerification
    verify?: typeof verifyCallback
    listSubscriptions?: typeof listSubscriptions
    createSubscription?: typeof createSubscription
  } = {},
): Promise<NextResponse | null> {
  switch (method) {
    case 'events/list': {
      return rpcResult(id, {
        events: EVENT_CATALOG.map((e) => ({
          name: e.name,
          description: e.description,
          delivery: e.delivery,
          inputSchema: e.inputSchema,
          payloadSchema: e.payloadSchema,
        })),
        nextCursor: null,
        extensions: { [EVENTS_EXTENSION]: { delivery: ['webhook'] } },
      })
    }
    case 'events/subscribe': {
      if (!caller.canWrite) {
        return rpcError(id, -32003, 'events/subscribe needs a write grant; this connection is read-only', 403)
      }
      if (caller.authorizationExpiresAt.getTime() <= Date.now()) return rpcError(id, -32003, 'Authorization expired', 403)
      const fault = subscriptionFault({ name: params.name, delivery: params.delivery })
      if (fault) return rpcError(id, -32602, fault, missing)
      const name = params.name as string
      const argsFault = argumentFault(name, params.arguments)
      if (argsFault) return rpcError(id, -32602, argsFault, missing)
      const delivery = deliveryOf(params) as { mode: string; url: string; secret: string }
      const urlFault = callbackUrlFault(delivery.url)
      const keyFault = secretFault(delivery.secret)
      if (urlFault || keyFault) return rpcError(id, -32602, urlFault ?? keyFault ?? 'Bad delivery', missing)

      if (!(await (deps.reserve ?? reserveVerification)(db, caller.clientId))) return rpcError(id, -32000, 'Verification budget exhausted; retry next minute', 429)
      const subscriptionId = 'sub_' + subscriptionIdentity(caller.clientId, delivery.url, name, params.arguments).slice(0, 40)
      const check = await (deps.verify ?? verifyCallback)({ url: delivery.url, secret: delivery.secret, subscriptionId })
      if (!check.ok) {
        return rpcError(id, CALLBACK_ENDPOINT_ERROR, `CallbackEndpointError: ${check.reason}`, missing, {
          category: 'callback_endpoint_error',
          reason: 'challenge_failed',
        })
      }
      const subscription = await (deps.createSubscription ?? createSubscription)(db, {
        clientId: caller.clientId,
        name,
        callbackUrl: delivery.url,
        secret: delivery.secret,
        filter: filtersFrom(params.arguments),
        authorizationExpiresAt: caller.authorizationExpiresAt,
      })
      return rpcResult(id, {
        id: subscription.id,
        cursor: null,
        truncated: false,
        refreshBefore: subscription.expiresAt ? new Date(Math.max(Date.now(), subscription.expiresAt.getTime() - 300_000)).toISOString() : undefined,
      })
    }
    case 'events/unsubscribe': {
      if (!caller.canWrite) return rpcError(id, -32003, 'Write grant required', 403)
      const delivery = deliveryOf(params)
      const callbackUrl = typeof delivery?.url === 'string' ? delivery.url : undefined
      const subId = typeof params.subscriptionId === 'string' ? params.subscriptionId : undefined
      if (!callbackUrl && !subId) return rpcError(id, -32602, 'events/unsubscribe needs the subscription id or its callback url', missing)
      const revoked = await revokeSubscription(db, { clientId: caller.clientId, id: subId, callbackUrl })
      return rpcResult(id, { revoked })
    }
    case 'events/subscriptions': {
      // Not part of the extension: the receipts door a session or the owner's page reads. It never returns a secret.
      const subs = await (deps.listSubscriptions ?? listSubscriptions)(db, caller.clientId)
      return rpcResult(id, {
        subscriptions: subs.map((s) => ({
          id: s.id, eventTypes: s.eventTypes, callbackUrl: s.callbackUrl, filter: s.filter,
          state: s.state, createdAt: s.createdAt, expiresAt: s.expiresAt,
        })),
      })
    }
    default:
      return null
  }
}

/** A subscription id a fixture receipt can name, without making one. */
export function receiptId(): string {
  return `evt_${randomUUID().replace(/-/g, '').slice(0, 12)}`
}
