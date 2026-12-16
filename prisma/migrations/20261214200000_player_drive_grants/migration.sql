-- CreateTable
CREATE TABLE "player_drive_grants" (
    "id" TEXT NOT NULL,
    "player_id" TEXT NOT NULL,
    "encrypted_refresh_token" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "player_drive_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "player_drive_grants_player_id_key" ON "player_drive_grants"("player_id");

-- AddForeignKey
ALTER TABLE "player_drive_grants" ADD CONSTRAINT "player_drive_grants_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;
