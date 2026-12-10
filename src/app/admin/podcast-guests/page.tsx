import type { Metadata } from 'next'
import Link from 'next/link'
import { db } from '@/lib/db'
import { reviewPodcastGuest } from '@/actions/podcast-guest-review'
import { PODCAST_BOOKING_URL, bookingMailto } from '@/lib/podcast-guest/schema'

export const metadata: Metadata = { title: 'Podcast guests - Admin' }
export const dynamic = 'force-dynamic'

/**
 * @page /admin/podcast-guests
 * @entity SYSTEM
 * @description Owner review of /podcast guest requests. Private. Approving reveals the booking link; nothing books or sends automatically.
 * @permissions admin
 * @relationships reads PodcastGuestRequest rows written by the /podcast guest form
 * @dimensions WHO:admin, WHAT:guest review, WHERE:podcast, ENERGY:show_up
 * @example /admin/podcast-guests
 * @agentDiscoverable false
 */
export default async function AdminPodcastGuestsPage() {
  const rows = await db.podcastGuestRequest.findMany({ orderBy: { createdAt: 'desc' }, take: 200 })

  return (
    <main className="min-h-screen bg-black px-4 py-10 text-zinc-200 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <Link href="/admin" className="text-xs text-zinc-500 hover:text-zinc-300">
          ← Admin
        </Link>
        <header>
          <h1 className="text-2xl font-bold text-white">Podcast guest requests</h1>
          <p className="mt-2 text-sm text-zinc-500">
            Private to you. Approve a request to see the booking link, then send it yourself. Nothing is sent or booked for you.
          </p>
        </header>
        {rows.length === 0 ? (
          <p className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5 text-sm text-zinc-500">No requests yet.</p>
        ) : (
          <ul className="space-y-4">
            {rows.map((r) => (
              <li key={r.id} className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-5 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-bold text-white">
                    {r.name} {r.pronouns ? <span className="font-normal text-zinc-500">({r.pronouns})</span> : null}
                  </p>
                  <span className="text-xs uppercase tracking-wider text-amber-400">{r.status}</span>
                </div>
                <dl className="grid gap-1 text-zinc-300">
                  <div><dt className="inline text-zinc-500">Contact: </dt><dd className="inline">{r.contact}</dd></div>
                  <div><dt className="inline text-zinc-500">Work: </dt><dd className="inline">{r.work}</dd></div>
                  <div><dt className="inline text-zinc-500">Topics: </dt><dd className="inline whitespace-pre-wrap">{r.topics}</dd></div>
                  <div><dt className="inline text-zinc-500">Availability: </dt><dd className="inline">{r.availability}</dd></div>
                  <div><dt className="inline text-zinc-500">Consent: </dt><dd className="inline">{r.consent ? 'Yes' : 'No'}</dd></div>
                  {r.situation ? <div><dt className="inline text-zinc-500">Situation: </dt><dd className="inline whitespace-pre-wrap">{r.situation}</dd></div> : null}
                  {r.links ? <div><dt className="inline text-zinc-500">Links: </dt><dd className="inline whitespace-pre-wrap">{r.links}</dd></div> : null}
                </dl>
                <form action={reviewPodcastGuest} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={r.id} />
                  <button name="decision" value="approved" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white">Approve</button>
                  <button name="decision" value="declined" className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-bold text-zinc-300">Decline</button>
                  {r.status !== 'new' ? (
                    <button name="decision" value="new" className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-500">Back to new</button>
                  ) : null}
                </form>
                {r.status === 'approved' ? (
                  <p className="text-xs text-zinc-400">
                    Booking link: <a className="text-amber-200 underline" href={PODCAST_BOOKING_URL}>{PODCAST_BOOKING_URL}</a>{' '}
                    · <a className="text-amber-200 underline" href={bookingMailto(r.contact, r.name)}>Open an email to send it</a>
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}
