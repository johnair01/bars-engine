-- CreateTable
CREATE TABLE "proof_claims" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "proofKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "barId" TEXT,
    "assetId" TEXT,
    "coinCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proof_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "proof_claims_playerId_kind_idx" ON "proof_claims"("playerId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "proof_claims_playerId_proofKey_key" ON "proof_claims"("playerId", "proofKey");

-- AddForeignKey
ALTER TABLE "proof_claims" ADD CONSTRAINT "proof_claims_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;
