-- CreateTable
CREATE TABLE "remote_gpu_jobs" (
    "id" TEXT NOT NULL,
    "requester" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "open" BOOLEAN NOT NULL DEFAULT true,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "remote_gpu_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "remote_gpu_jobs_requester_idempotency_key_key" ON "remote_gpu_jobs"("requester", "idempotency_key");

-- CreateIndex
CREATE INDEX "remote_gpu_jobs_open_idx" ON "remote_gpu_jobs"("open");
