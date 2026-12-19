-- Invite-only Council Board access and external sign-in identities.

CREATE TABLE "council_invites" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "secretHash" TEXT,
    "lanes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "invitedByPlayerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "acceptedByPlayerId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByPlayerId" TEXT,

    CONSTRAINT "council_invites_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "council_members" (
    "id" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "lanes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "invitedByPlayerId" TEXT,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedByPlayerId" TEXT,

    CONSTRAINT "council_members_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "oauth_identities" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_identities_pkey" PRIMARY KEY ("id")
);

-- Accounts created by email/password start unverified; OAuth sign-in sets this when the provider verifies the email.
ALTER TABLE "accounts" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

CREATE INDEX "council_invites_email_createdAt_idx" ON "council_invites"("email", "createdAt");
CREATE UNIQUE INDEX "council_invites_pending_email_key" ON "council_invites"("email") WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL;
CREATE UNIQUE INDEX "council_members_playerId_key" ON "council_members"("playerId");
CREATE INDEX "council_members_status_idx" ON "council_members"("status");
CREATE UNIQUE INDEX "oauth_identities_provider_providerAccountId_key" ON "oauth_identities"("provider", "providerAccountId");
CREATE UNIQUE INDEX "oauth_identities_accountId_provider_key" ON "oauth_identities"("accountId", "provider");
CREATE INDEX "oauth_identities_email_idx" ON "oauth_identities"("email");

ALTER TABLE "council_invites" ADD CONSTRAINT "council_invites_invitedByPlayerId_fkey" FOREIGN KEY ("invitedByPlayerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "council_invites" ADD CONSTRAINT "council_invites_acceptedByPlayerId_fkey" FOREIGN KEY ("acceptedByPlayerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "council_invites" ADD CONSTRAINT "council_invites_revokedByPlayerId_fkey" FOREIGN KEY ("revokedByPlayerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "council_members" ADD CONSTRAINT "council_members_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "council_members" ADD CONSTRAINT "council_members_invitedByPlayerId_fkey" FOREIGN KEY ("invitedByPlayerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "council_members" ADD CONSTRAINT "council_members_revokedByPlayerId_fkey" FOREIGN KEY ("revokedByPlayerId") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "oauth_identities" ADD CONSTRAINT "oauth_identities_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
