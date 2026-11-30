-- CreateTable
CREATE TABLE "wa_meeting_rooms" (
    "id" TEXT NOT NULL,
    "on" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "until" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "wa_meeting_rooms_pkey" PRIMARY KEY ("id")
);
