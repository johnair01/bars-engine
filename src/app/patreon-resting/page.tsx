import type { Metadata } from 'next'
import { LINKS } from '@/lib/founder-gate/content'

/**
 * @route GET /patreon-resting
 * @page /patreon-resting
 * @entity SYSTEM
 * @description What a visitor sees at /patreon and the live Patreon demo while PATREON_DEMO_PAUSED is on
 *   (src/proxy.ts rewrites to it). Names the pause, links Chapter 1 and the Patreon page.
 * @permissions public
 * @agentDiscoverable false
 */

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'The Patreon demo is resting',
  robots: { index: false },
}

export default function PatreonRestingPage() {
  return (
    <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-6 py-12">
      <div className="max-w-md w-full">
        <h1 className="text-2xl font-bold">The Patreon demo is resting.</h1>
        <p className="text-zinc-300 mt-4 leading-relaxed">
          Wendell paused the Patreon demo for now. Your saved progress stays safe. The walk opens again when he turns it back on.
        </p>
        <p className="text-zinc-300 mt-4 leading-relaxed">You can read Chapter 1 while you wait.</p>
        <div className="mt-8 flex flex-col gap-3">
          <a
            href="/mastering-allyship-chapter-1.pdf"
            className="block text-center rounded-lg bg-purple-600 hover:bg-purple-500 px-5 py-3 font-semibold"
          >
            Read Chapter 1
          </a>
          <a
            href={LINKS.patreon}
            className="block text-center rounded-lg border border-zinc-700 hover:border-zinc-500 px-5 py-3 font-semibold"
          >
            Open the Patreon page
          </a>
        </div>
      </div>
    </main>
  )
}
