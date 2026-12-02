import Link from 'next/link'
import { getCurrentPlayer } from '@/lib/auth'
import { isBoardOwner } from '@/lib/board/owner'
import { FoundryUpload } from './upload'

export const dynamic = 'force-dynamic'

export default async function FoundryUploadPage() {
  const owner = await isBoardOwner()
  const showSignIn = !owner && !(await getCurrentPlayer())
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="mb-4 text-3xl font-semibold">Ingest Foundry evidence</h1>
      <p className="mb-4 text-sm">
        One evidence package per upload: the original images and GLB models, each verified against its own SHA-256 and linked
        to the research record it belongs to.
      </p>
      <p className="mb-4 text-sm">
        The brief for an agent that ingests the package, with each specimen&apos;s hash and the gates that prove the work,
        is <code className="break-all">.specify/specs/character-foundry-evidence-package/handoff.md</code> in this repo;
        pipeline_status names it too, as <code className="break-all">handoff:</code>.
      </p>
      <p className="mb-4 text-sm">
        Where the work stands, what is not done and the one line CI waits for is in the{' '}
        <Link className="underline" href="/board/handover">
          handover notes
        </Link>
        .
      </p>
      {owner ? <FoundryUpload /> : (
        <p>
          Access is reserved for the Council Board owner.{' '}
          {showSignIn && <Link className="underline" href="/login?returnTo=%2Fboard%2Ffoundry-upload">Sign in</Link>}
        </p>
      )}
    </main>
  )
}
