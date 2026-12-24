/** `npx tsx scripts/sourcecred/score-public-bars.ts`: reads the database in DATABASE_URL and writes nothing. */
import { PrismaClient } from '@prisma/client'
import { scorePublicBars, type Reads } from './public-bars'

async function main() {
  const db = new PrismaClient()
  try {
    const { read, outcomes } = await scorePublicBars(db as unknown as Reads)
    console.log(`public BARs read: ${read}`)
    console.log(`outcomes found: ${outcomes.length}`)
    for (const o of outcomes) console.log(`- ${o.barId} ${o.title} (built on by ${o.builtOnBy.length}, charged by ${o.chargedBy.length})`)
  } finally {
    await db.$disconnect()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
