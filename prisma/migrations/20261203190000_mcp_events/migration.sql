-- The Summoning Bell: the MCP events extension (io.modelcontextprotocol/events).
--
-- Subscriptions live in bars-engine's own database, next to the work queue they announce. Nothing here is a second
-- queue: an outbox row is a receipt for one (subscription, event) pair, and the unique index is what makes a duplicate
-- delivery impossible to enqueue twice.
--
-- The models live in prisma/schema.prisma (McpEventSubscription, McpEventDelivery) and these statements are
-- what `prisma migrate diff` derives from them; src/lib/mcp-events/store.ts is the only writer. The list column
-- `event_types` is nullable at the database level because Prisma cannot declare NOT NULL on a scalar list, and the
-- two must agree or `migrate dev` reports drift.

CREATE TABLE "mcp_event_subscriptions" (
    "id" TEXT NOT NULL,
    "identity" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "event_types" TEXT[],
    "callback_url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "filter" JSONB NOT NULL DEFAULT '{}',
    "state" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),

    CONSTRAINT "mcp_event_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mcp_event_subscriptions_identity_key"
    ON "mcp_event_subscriptions" ("identity");

CREATE INDEX "mcp_event_subscriptions_state_idx"
    ON "mcp_event_subscriptions" ("state", "created_at");

CREATE TABLE "mcp_event_deliveries" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_status" INTEGER,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered_at" TIMESTAMP(3),
    "lease_token" TEXT,
    "lease_until" TIMESTAMP(3),

    CONSTRAINT "mcp_event_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mcp_event_deliveries_subscription_event_key"
    ON "mcp_event_deliveries" ("subscription_id", "event_id");

CREATE INDEX "mcp_event_deliveries_due_idx"
    ON "mcp_event_deliveries" ("state", "next_attempt_at");

ALTER TABLE "mcp_event_deliveries"
    ADD CONSTRAINT "mcp_event_deliveries_subscription_id_fkey"
    FOREIGN KEY ("subscription_id") REFERENCES "mcp_event_subscriptions"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "mcp_event_verification_budget" (
    "id" TEXT NOT NULL,
    "window_start" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,
    CONSTRAINT "mcp_event_verification_budget_pkey" PRIMARY KEY ("id")
);
