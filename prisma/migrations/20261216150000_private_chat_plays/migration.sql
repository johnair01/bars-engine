CREATE TABLE "private_chat_plays" (
  "playerId" TEXT NOT NULL,
  "game" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  "state" TEXT NOT NULL,
  CONSTRAINT "private_chat_plays_pkey" PRIMARY KEY ("playerId", "game"),
  CONSTRAINT "private_chat_plays_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
