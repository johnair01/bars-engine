-- Box execution gateway (spec box-execution-gateway). One new durable table; nothing else touched.

-- CreateTable
CREATE TABLE "execution_jobs" (
    "id" TEXT NOT NULL,
    "undertaking" TEXT,
    "profile" TEXT NOT NULL,
    "request" JSONB NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'queued',
    "submitted_by" TEXT NOT NULL,
    "claimed_by" TEXT,
    "lease_until" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "done_at" TIMESTAMP(3),
    "failure_class" TEXT,
    "receipt" JSONB,
    "cancel_requested" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "execution_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "execution_jobs_idempotency_key_key" ON "execution_jobs"("idempotency_key");

-- CreateIndex
CREATE INDEX "execution_jobs_state_created_at_idx" ON "execution_jobs"("state", "created_at");

-- CreateIndex
CREATE INDEX "execution_jobs_submitted_by_created_at_idx" ON "execution_jobs"("submitted_by", "created_at");
