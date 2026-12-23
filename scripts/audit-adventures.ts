/**
 * Read-only audit of what the adventure type has to absorb (task T1, records/adventure-type-spec-001).
 * It counts adventures and quest threads, checks which campaignRef values resolve, and lists adventures whose quest
 * lists disagree. It writes nothing.
 *
 * Run: npx tsx scripts/with-env.ts "npx tsx scripts/audit-adventures.ts"
 */
import './require-db-env'
import { PrismaClient } from '@prisma/client'
import { adventureAudit } from '../src/lib/adventure-audit'

const db = new PrismaClient()

async function main() {
  console.log(JSON.stringify(await adventureAudit(db), null, 2))
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => db.$disconnect())
