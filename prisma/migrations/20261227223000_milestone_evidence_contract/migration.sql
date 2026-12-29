ALTER TABLE "campaign_milestones"
  ADD COLUMN "milestoneKind" TEXT NOT NULL DEFAULT 'numeric',
  ADD COLUMN "conditionKey" TEXT,
  ADD COLUMN "custody" TEXT,
  ADD COLUMN "linkedMilestoneId" TEXT,
  ADD COLUMN "sourceBarId" TEXT,
  ADD COLUMN "lastFruitReceiptId" TEXT,
  ADD COLUMN "refusalReason" TEXT;

CREATE UNIQUE INDEX "campaign_milestones_campaignRef_conditionKey_key"
  ON "campaign_milestones"("campaignRef", "conditionKey");
