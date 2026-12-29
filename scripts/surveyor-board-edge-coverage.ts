/** Read-only Surveyor probe for an authorized worker with Council database access. */
import { serverSubgraphReader } from '../src/lib/graph/subgraph-db'
import { runGraphCoverage } from '../src/lib/graph/surveyor-coverage'

const numberArg = (name: string, fallback: number) => {
  const at = process.argv.indexOf(name)
  return at < 0 ? fallback : Number(process.argv[at + 1])
}

async function main() {
  const receipt = await runGraphCoverage(serverSubgraphReader(), {
    pageSize: numberArg('--page-size', 100), maxPages: numberArg('--max-pages', 250),
  })
  process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`)
  if (receipt.status !== 'complete') process.exitCode = 2
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 2
})
