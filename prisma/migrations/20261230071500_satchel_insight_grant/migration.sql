-- CreateTable
CREATE TABLE "satchel_insight_grants" (
    "includePrivatePhotos" BOOLEAN NOT NULL DEFAULT false,
    "id" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "barId" TEXT NOT NULL,
    "creatorId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "revision" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "satchel_insight_grants_pkey" PRIMARY KEY ("barId","creatorId","recipientId","revision")
);

-- CreateIndex
CREATE UNIQUE INDEX "satchel_insight_grants_id_key" ON "satchel_insight_grants"("id");

-- CreateIndex
CREATE INDEX "satchel_insight_grants_recipientId_revokedAt_idx" ON "satchel_insight_grants"("recipientId", "revokedAt");

-- AddForeignKey
ALTER TABLE "satchel_insight_grants" ADD CONSTRAINT "satchel_insight_grants_barId_fkey" FOREIGN KEY ("barId") REFERENCES "custom_bars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "satchel_insight_grants" ADD CONSTRAINT "satchel_insight_grants_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "satchel_insight_grants" ADD CONSTRAINT "satchel_insight_grants_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;
