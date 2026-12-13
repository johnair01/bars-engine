-- Board doc heads: one small row per (board, collection, doc_id) holding the latest save's title, path, kind, status
-- and the first 4,000 characters of its body. find_records and the "did you mean" suggestions read this table instead
-- of detoasting every whole JSON document in board_saves on each call (read amplification, and the 6.24 MB answer that
-- Prisma Accelerate refused with P6009 on 2026-12-07). A trigger keeps it current for every writer, so no call site
-- changes. Idempotent. board_saves is not altered.

CREATE TABLE IF NOT EXISTS "board_doc_heads" (
  "board"       TEXT NOT NULL,
  "collection"  TEXT NOT NULL,
  "doc_id"      TEXT NOT NULL,
  "save_id"     TEXT NOT NULL,
  "title"       TEXT,
  "path"        TEXT,
  "kind"        TEXT,
  "status"      TEXT,
  "body_head"   TEXT,
  "received_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "board_doc_heads_pkey" PRIMARY KEY ("board", "collection", "doc_id")
);
CREATE INDEX IF NOT EXISTS "board_doc_heads_board_collection_received_at_save_id_idx"
  ON "board_doc_heads" ("board", "collection", "received_at", "save_id");

-- The newest save of a document wins, by (received_at, id), the same order latestDoc reads. A failure here must never
-- block a save, so it warns and lets the insert stand; the backfill below (and any rerun of it) repairs a missed head.
CREATE OR REPLACE FUNCTION board_doc_heads_upsert() RETURNS trigger AS $$
BEGIN
  INSERT INTO "board_doc_heads" ("board", "collection", "doc_id", "save_id", "title", "path", "kind", "status", "body_head", "received_at")
  VALUES (NEW."board", NEW."collection", NEW."doc_id", NEW."id", NEW."data"->>'title', NEW."data"->>'path',
          NEW."data"->>'kind', NEW."data"->>'status', left(NEW."data"->>'body', 4000), NEW."received_at")
  ON CONFLICT ("board", "collection", "doc_id") DO UPDATE SET
    "save_id" = EXCLUDED."save_id", "title" = EXCLUDED."title", "path" = EXCLUDED."path", "kind" = EXCLUDED."kind",
    "status" = EXCLUDED."status", "body_head" = EXCLUDED."body_head", "received_at" = EXCLUDED."received_at"
  WHERE ("board_doc_heads"."received_at", "board_doc_heads"."save_id") <= (EXCLUDED."received_at", EXCLUDED."save_id");
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'board_doc_heads_upsert failed for %/%: %', NEW."collection", NEW."doc_id", SQLERRM;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "board_saves_doc_heads" ON "board_saves";
CREATE TRIGGER "board_saves_doc_heads" AFTER INSERT ON "board_saves"
  FOR EACH ROW EXECUTE FUNCTION board_doc_heads_upsert();

-- Backfill the latest save of every document. The trigger is already live, so a save landing during this statement is
-- kept by the same newest-wins rule.
INSERT INTO "board_doc_heads" ("board", "collection", "doc_id", "save_id", "title", "path", "kind", "status", "body_head", "received_at")
SELECT DISTINCT ON ("board", "collection", "doc_id") "board", "collection", "doc_id", "id",
  "data"->>'title', "data"->>'path', "data"->>'kind', "data"->>'status', left("data"->>'body', 4000), "received_at"
FROM "board_saves"
ORDER BY "board", "collection", "doc_id", "received_at" DESC, "id" DESC
ON CONFLICT ("board", "collection", "doc_id") DO UPDATE SET
  "save_id" = EXCLUDED."save_id", "title" = EXCLUDED."title", "path" = EXCLUDED."path", "kind" = EXCLUDED."kind",
  "status" = EXCLUDED."status", "body_head" = EXCLUDED."body_head", "received_at" = EXCLUDED."received_at"
WHERE ("board_doc_heads"."received_at", "board_doc_heads"."save_id") <= (EXCLUDED."received_at", EXCLUDED."save_id");
