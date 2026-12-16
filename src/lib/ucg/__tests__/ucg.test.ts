import { runChecks } from '../qualify'
const r = runChecks()
console.log(r.receipt())
if (r.checks.some((c) => !c.ok)) { process.exit(1) }
