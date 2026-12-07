-- CreateTable
CREATE TABLE "patreon_demo_events" (
    "guest_hash" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patreon_demo_events_pkey" PRIMARY KEY ("guest_hash","step")
);

-- CreateIndex
CREATE INDEX "patreon_demo_events_step_created_at_idx" ON "patreon_demo_events"("step", "created_at");
