-- The Between's append-only event list (Manifestation store). One new table, nothing else touched.

-- CreateTable
CREATE TABLE "between_events" (
    "garden_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "by_id" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "between_events_pkey" PRIMARY KEY ("garden_id","seq")
);

-- AddForeignKey
ALTER TABLE "between_events" ADD CONSTRAINT "between_events_garden_id_fkey" FOREIGN KEY ("garden_id") REFERENCES "between_gardens"("id") ON DELETE CASCADE ON UPDATE CASCADE;
