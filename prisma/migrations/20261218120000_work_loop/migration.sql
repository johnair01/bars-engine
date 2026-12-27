-- CreateTable
CREATE TABLE "work_loop_sessions" (
    "id" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "lane" TEXT NOT NULL,
    "identity_level" TEXT NOT NULL,
    "principal" TEXT NOT NULL,
    "principal_ref" TEXT,
    "player_id" TEXT NOT NULL,
    "secret_hash" TEXT NOT NULL,
    "ticket_id" TEXT,
    "claim_id" TEXT,
    "lease_until" TIMESTAMP(3),
    "end_reason" TEXT,
    "ended_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_loop_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_loop_claims" (
    "id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "player_id" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "lane" TEXT NOT NULL,
    "claimant" TEXT NOT NULL,
    "fencing_token" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "claimed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_until" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "end_reason" TEXT,

    CONSTRAINT "work_loop_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_loop_moves" (
    "id" TEXT NOT NULL,
    "claim_id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "move" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "exemption" JSONB,
    "summary" TEXT,
    "evidence" JSONB,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),

    CONSTRAINT "work_loop_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_loop_receipts" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "claim_id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "move_id" TEXT,
    "kind" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "summary" TEXT,
    "evidence" JSONB,
    "idempotency_key" TEXT,
    "payload_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_loop_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "work_loop_sessions_secret_hash_key" ON "work_loop_sessions"("secret_hash");

-- CreateIndex
CREATE INDEX "work_loop_sessions_player_id_idx" ON "work_loop_sessions"("player_id");

-- CreateIndex
CREATE INDEX "work_loop_claims_ticket_id_status_idx" ON "work_loop_claims"("ticket_id", "status");

-- CreateIndex
CREATE INDEX "work_loop_claims_session_id_status_idx" ON "work_loop_claims"("session_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "work_loop_moves_claim_id_move_key" ON "work_loop_moves"("claim_id", "move");

-- CreateIndex
CREATE INDEX "work_loop_moves_claim_id_status_idx" ON "work_loop_moves"("claim_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "work_loop_receipts_claim_id_idempotency_key_key" ON "work_loop_receipts"("claim_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "work_loop_receipts_ticket_id_created_at_idx" ON "work_loop_receipts"("ticket_id", "created_at");

-- One live claim per chat session and per ticket (partial unique indexes; Prisma cannot declare partial uniques).
CREATE UNIQUE INDEX "work_loop_claims_one_active_per_session_idx" ON "work_loop_claims"("session_id") WHERE "status" = 'active';
CREATE UNIQUE INDEX "work_loop_claims_one_active_per_ticket_idx" ON "work_loop_claims"("ticket_id") WHERE "status" = 'active';

-- Slot state reads live sessions and claims by lane, state and lease.
CREATE INDEX "work_loop_sessions_lane_ended_at_lease_until_idx" ON "work_loop_sessions"("lane", "ended_at", "lease_until");
CREATE INDEX "work_loop_claims_lane_status_lease_until_idx" ON "work_loop_claims"("lane", "status", "lease_until");
