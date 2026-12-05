-- CreateTable
CREATE TABLE "patreon_demo_saves" (
    "guest_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "patreon_demo_saves_pkey" PRIMARY KEY ("guest_id")
);
