-- CreateTable
CREATE TABLE "guest_bars" (
    "id" TEXT NOT NULL,
    "guest_id" TEXT NOT NULL,
    "goal_id" INTEGER NOT NULL,
    "bar_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "canon" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "guest_bars_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "guest_bars_guest_id_goal_id_bar_id_key" ON "guest_bars"("guest_id", "goal_id", "bar_id");

-- CreateIndex
CREATE INDEX "guest_bars_guest_id_updated_at_idx" ON "guest_bars"("guest_id", "updated_at");
