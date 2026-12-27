import registry from '../../../tools/foundry/box/registered-jobs.json'

type Job = { runtime: 'node'; title: string; argv: string[]; cwd: string; maxTimeout: number }
const jobs = registry.jobs as Record<string, Job>
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

export const registeredJobNames = () => Object.keys(jobs)

// Fixed arguments: a caller names a job, a commit and an idempotency key; argv, cwd and the time limit come from the registry.
export function expandRegisteredJob(name: unknown, commit: unknown, idempotencyKey: unknown) {
  const job = typeof name === 'string' && Object.hasOwn(jobs, name) ? jobs[name] : null
  if (!job) throw new Error('Unknown job')
  return { repository: 'johnair01/bars-engine', commit: commit as string, profile: 'development', argv: [...job.argv], cwd: job.cwd, timeout: job.maxTimeout, idempotencyKey: idempotencyKey as string }
}

// A Node request is valid only when it equals a registered job; mirrors tools/foundry/box/registered_jobs.py match().
export function isRegisteredNode(argv: string[], cwd: string, timeout: number) {
  return Object.values(jobs).some(j => same(argv, j.argv) && cwd === j.cwd && timeout <= j.maxTimeout)
}
