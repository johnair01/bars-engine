/** Authorized, read-only Surveyor run. Output is a receipt candidate for existing Council record review. */
import { db } from '../src/lib/db'
import { readSurveyorRun } from '../src/lib/board/surveyor-run'

const arg = (name: string) => {
  const at = process.argv.indexOf(name)
  return at < 0 ? '' : process.argv[at + 1] ?? ''
}
const date = (name: string) => {
  const value = new Date(arg(name))
  if (!Number.isFinite(value.getTime())) throw new Error(`${name} needs an ISO timestamp`)
  return value
}

async function main() {
  const ticket = arg('--ticket')
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(ticket)) throw new Error('--ticket needs a Council ticket id')
  const result = await readSurveyorRun(db, { ticket, since: date('--since'), until: date('--until'),
    lane: arg('--lane') || 'chatgpt' })
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  if (result.status !== 'bounded_complete') process.exitCode = 2
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 2
}).finally(() => db.$disconnect())
