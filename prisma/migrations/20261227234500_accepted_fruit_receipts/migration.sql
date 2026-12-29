CREATE TABLE "fruit_receipts" (
  "id" TEXT NOT NULL,
  "sourceKind" TEXT NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "ownerPlayerId" TEXT NOT NULL,
  "sourceBarId" TEXT NOT NULL,
  "material" JSONB NOT NULL,
  "materialSha256" TEXT NOT NULL,
  "acceptedByPlayerId" TEXT NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fruit_receipts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fruit_receipts_sourceKind_sourceKey_key"
  ON "fruit_receipts"("sourceKind", "sourceKey");
CREATE INDEX "fruit_receipts_ownerPlayerId_acceptedAt_idx"
  ON "fruit_receipts"("ownerPlayerId", "acceptedAt");
CREATE INDEX "fruit_receipts_sourceBarId_idx"
  ON "fruit_receipts"("sourceBarId");
