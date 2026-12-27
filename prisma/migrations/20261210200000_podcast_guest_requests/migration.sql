-- Podcast guest requests: private owner-review records for the /podcast guest form. Idempotent.
CREATE TABLE IF NOT EXISTS "podcast_guest_requests" (
  "id"           TEXT NOT NULL,
  "name"         TEXT NOT NULL,
  "pronouns"     TEXT,
  "contact"      TEXT NOT NULL,
  "work"         TEXT NOT NULL,
  "topics"       TEXT NOT NULL,
  "situation"    TEXT,
  "links"        TEXT,
  "availability" TEXT NOT NULL,
  "consent"      BOOLEAN NOT NULL,
  "status"       TEXT NOT NULL DEFAULT 'new',
  "reviewedAt"   TIMESTAMP(3),
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "podcast_guest_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "podcast_guest_requests_status_createdAt_idx" ON "podcast_guest_requests"("status", "createdAt");
