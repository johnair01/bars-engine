/** Print the same fixed Surveyor fixture that authorized MCP clients can replay. */
import { fixtureSurveyorRun } from '../src/lib/board/surveyor-fixture'

fixtureSurveyorRun().then(run => process.stdout.write(`${JSON.stringify(run, null, 2)}\n`))
  .catch(error => { process.stderr.write(`${String(error)}\n`); process.exitCode = 1 })
