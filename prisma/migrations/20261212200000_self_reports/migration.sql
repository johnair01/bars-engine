-- CreateTable
CREATE TABLE "self_reports" (
    "id" TEXT NOT NULL,
    "guest_id" TEXT NOT NULL,
    "sentence" TEXT NOT NULL,
    "move" TEXT NOT NULL,
    "parent" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "signal_kind" TEXT,
    "signal_ref" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "self_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "self_reports_guest_id_created_at_idx" ON "self_reports"("guest_id", "created_at");
