-- Separate durable fencing authority from the resettable retry count (living-binding-work-loop-recovery-fence-regression-001).
-- Recovery (steer, unhold) resets "attempts" to 0; a claim's fencing token was "attempts", so a recovered ticket no longer
-- matched its own lapsed claim and work_begin refused it with 409 claim-lost. "fence" only ever increases.
ALTER TABLE "work_tickets" ADD COLUMN "fence" INTEGER NOT NULL DEFAULT 0;

-- Backfill: the fence starts at the highest token any claim on the ticket has held, so no token is ever reissued.
-- Sources: the retry count, every work-loop claim row, and the interactive lane session kept on the basis.
UPDATE "work_tickets" t SET "fence" = GREATEST(
  t."attempts",
  COALESCE((SELECT MAX(c."fencing_token") FROM "work_loop_claims" c WHERE c."ticket_id" = t."id"), 0),
  CASE WHEN jsonb_typeof(t."basis" #> '{laneSession,fencingToken}') = 'number'
    THEN (t."basis" #>> '{laneSession,fencingToken}')::numeric::integer ELSE 0 END
);
