CREATE TABLE "fruit_move_witnesses" (
  "moveRecordId" TEXT NOT NULL,
  "boardSaveId" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "sourceBarId" TEXT NOT NULL,
  "ownerPlayerId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fruit_move_witnesses_pkey" PRIMARY KEY ("moveRecordId")
);

CREATE UNIQUE INDEX "fruit_move_witnesses_boardSaveId_key" ON "fruit_move_witnesses"("boardSaveId");
CREATE UNIQUE INDEX "fruit_move_witnesses_sourceBarId_key" ON "fruit_move_witnesses"("sourceBarId");
CREATE INDEX "fruit_move_witnesses_ownerPlayerId_sourceBarId_idx"
  ON "fruit_move_witnesses"("ownerPlayerId", "sourceBarId");
