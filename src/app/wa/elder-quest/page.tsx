import ElderQuestPanel from './ElderQuestPanel'

export const metadata = { title: 'The Elder’s practice' }

/** The panel the map opens over the Gate Court. ?from=elder or ?from=quests only changes the heading line: both
 *  entry points open the same state (spec FR-016). */
export default async function Page({ searchParams }: { searchParams: Promise<{ from?: string; elder?: string }> }) {
  const sp = await searchParams
  const from = sp.from === 'quests' ? 'quests' : 'elder'
  const elder = sp.elder === 'elder-shaman' || !sp.elder ? 'elder-shaman' : 'elder-shaman'
  return <ElderQuestPanel elder={elder} from={from} />
}
