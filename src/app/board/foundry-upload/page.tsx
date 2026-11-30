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
      <h1 className="mb-4 text-3xl font-semibold">Publish Foundry references</h1>
      {owner ? <FoundryUpload /> : (
        <p>
          Access is reserved for the Council Board owner.{' '}
          {showSignIn && <Link className="underline" href="/login?returnTo=%2Fboard%2Ffoundry-upload">Sign in</Link>}
        </p>
      )}
    </main>
  )
}
