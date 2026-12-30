-- When a player joined through an invite. Additive and nullable: every row already here was written by the superpower quiz,
-- so it stays null and opens no board or shared words. An OWNER or STEWARD row counts by its role.
ALTER TABLE "campaign_memberships" ADD COLUMN "joinedAt" TIMESTAMP(3);
