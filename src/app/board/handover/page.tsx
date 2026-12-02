/** The board's handover notes, /board/handover: the owner's view of docs/HANDOVER_FOUNDRY_AND_MCP_EVENTS.md, where the
 * Foundry evidence, the ChatGPT last mile and the events request stand, what was not done, and the three line numbers CI is
 * waiting for. The note is a repo doc, so no board store holds it and nothing is pushed: src/lib/board/handover.ts reads it
 * from the deployment and next.config.ts traces it into this page's function. No @page annotation on purpose, so the route
 * registry stays as it was: this door is the owner's, and an agent is offered no second copy of the note through it. */
import Link from 'next/link'
import ReactMarkdown from 'react-markdown'
import { getCurrentPlayer } from '@/lib/auth'
import { readHandover } from '@/lib/board/handover'
import { isBoardOwner } from '@/lib/board/owner'

export const dynamic = 'force-dynamic'

export default async function HandoverPage() {
  const owner = await isBoardOwner()
  if (!owner) return locked(!(await getCurrentPlayer()))
  const note = await readHandover()
  if (!note) return missing()
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <div className="mb-6 space-y-2">
        <Link className="text-sm text-zinc-500 hover:text-white" href="/board/foundry-upload">
          ← The Foundry upload door
        </Link>
        <p className="break-all text-xs text-zinc-500">
          {note.path} · {note.digest} · {note.size.toLocaleString()} bytes
        </p>
      </div>
      <article className="prose prose-invert max-w-none">
        <ReactMarkdown>{note.text}</ReactMarkdown>
      </article>
      <footer className="mt-10 border-t border-zinc-800 pt-4 text-xs text-zinc-500">
        <Link className="hover:text-zinc-300" href="/board/foundry-upload">
          Ingest Foundry evidence
        </Link>
        {' · '}
        <Link className="hover:text-zinc-300" href="/board/studio">
          The studio
        </Link>
        {' · '}
        <Link className="hover:text-zinc-300" href="/board/work">
          The work tickets
        </Link>
      </footer>
    </main>
  )
}

/** Not the owner: the same words as the Foundry door, with the sign-in link only when he is not signed in at all. */
function locked(showSignIn: boolean) {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="mb-4 text-3xl font-semibold">Handover notes</h1>
      <p className="text-sm">
        The notes are reserved for the Council Board owner.{' '}
        {showSignIn && (
          <Link className="underline" href="/login?returnTo=%2Fboard%2Fhandover">
            Sign in
          </Link>
        )}
      </p>
    </main>
  )
}

/** The file is not in this deployment: the build traces it only where next.config.ts lists it, so the page names the
 *  line rather than showing an empty note. */
function missing() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="mb-4 text-3xl font-semibold">Handover notes</h1>
      <p className="mb-4 text-sm">
        The notes are not in this deployment.{' '}
        <code className="break-all">docs/HANDOVER_FOUNDRY_AND_MCP_EVENTS.md</code> travels into this page only when{' '}
        <code>next.config.ts</code> traces it under <code>outputFileTracingIncludes</code>, so a build without that line
        has nothing to show here.
      </p>
      <Link className="text-sm underline" href="/board/foundry-upload">
        The Foundry upload door
      </Link>
    </main>
  )
}
