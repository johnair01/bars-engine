import Link from 'next/link'
import { isBoardOwner } from '@/lib/board/owner'
import { APPROVED_LAB, FIXTURE } from '@/lib/board/foundry-lab-bridge'

export const dynamic = 'force-dynamic'

// Owner-authenticated trusted host for the fixed character-package-001 lab (spec foundry-lab-artifact-bridge-001).
// HELD: no lab revision is pinned, so no iframe is embedded and nothing is written. The checks live in
// src/lib/board/foundry-lab-bridge.ts; the write path will reuse /api/board/foundry-files.
export default async function FoundryLabBridgePage() {
  if (!(await isBoardOwner())) {
    return <main className="mx-auto max-w-2xl px-5 py-10"><p>Access is reserved for the Council Board owner. <Link className="underline" href="/login?returnTo=%2Fboard%2Ffoundry-lab-bridge">Sign in</Link></p></main>
  }
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="mb-4 text-3xl font-semibold">Foundry lab artifact bridge</h1>
      <p className="mb-4 text-sm">Expected artifact: <code className="break-all">{FIXTURE.sha}</code>, {FIXTURE.bytes} bytes, destination research record <code className="break-all">{FIXTURE.researchId}</code>.</p>
      {APPROVED_LAB ? <p role="status">Lab pinned.</p> : (
        <p role="alert">Held: no lab source revision is approved and pinned, so the lab is not embedded and nothing can be written.</p>
      )}
    </main>
  )
}
