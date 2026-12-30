'use client'

/**
 * What the people of a campaign shared, and a place to share your own words. Choosing a BAR only fills the box; nothing
 * leaves until Share is pressed.
 * @ui-bible ui-aesthetic-sheet003-material-b, ui-aesthetic-sheet003-controls-b
 * @ui-bible ui-aesthetic-sheet003-typography-composition-c
 * @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001 (choosing and sharing are two steps)
 * @ui-bible global-user-ui-bible-v0-1
 */
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { shareWithCampaign, takeBackFromCampaign } from '@/actions/campaign-share'
import type { OwnBar, SharedWords } from '@/lib/campaign/shared-words'

export function CampaignSharedWords({ slug, shared, own, max }: { slug: string; shared: SharedWords[]; own: OwnBar[]; max: number }) {
  const router = useRouter()
  const [words, setWords] = useState('')
  const [barId, setBarId] = useState('')
  const [said, setSaid] = useState('')
  const [busy, start] = useTransition()

  const run = (act: () => Promise<{ ok: true } | { error: string }>, done: string, after?: () => void) => start(async () => {
    const r = await act().catch(() => ({ error: 'The page lost its connection. Press the button again.' }))
    if ('error' in r) { setSaid(r.error); return }
    after?.()
    setSaid(done)
    router.refresh()
  })
  const pick = (id: string) => {
    setBarId(id)
    setWords(own.find((b) => b.id === id)?.words ?? '')
    setSaid('')
  }

  return (
    <section className="ub-panel" aria-labelledby="shared-words">
      <h2 id="shared-words" className="ub-title">Shared here</h2>
      <p className="ub-quiet">Everyone who joins this campaign can read these cards. Only you can read your BARs and game answers until you press Share.</p>
      {shared.length === 0 ? <p style={{ marginTop: 12 }}>No one has shared a card here yet. Write the first one below.</p> : (
        <ul className="flex flex-col gap-3 list-none p-0" style={{ margin: '16px 0 0' }}>
          {shared.map((s) => (
            <li key={s.id} className="ub-card" style={{ textAlign: 'left' }}>
              <p className="ub-quiet">{s.mine ? 'You' : s.by}</p>
              <p className="whitespace-pre-wrap break-words">{s.words}</p>
              {s.mine && (
                <button type="button" className="ub-button" style={{ marginTop: 12 }} disabled={busy}
                  onClick={() => run(() => takeBackFromCampaign({ slug, shareId: s.id }), 'Taken back. Only you can read those words now.')}>
                  Take it back
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <hr className="ub-rule" />
      {own.length > 0 && (
        <label className="block">
          Start from one of your BARs
          <select className="ub-field" value={barId} disabled={busy} onChange={(e) => pick(e.target.value)}>
            <option value="">Write something new</option>
            {own.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
          </select>
        </label>
      )}
      <label className="block">
        Your words
        <textarea className="ub-field" value={words} maxLength={max} disabled={busy} onChange={(e) => setWords(e.target.value)} />
      </label>
      <button type="button" className="ub-button primary" disabled={busy || !words.trim()}
        onClick={() => run(() => shareWithCampaign({ slug, words, barId: barId || undefined }), 'Shared with the campaign.', () => { setWords(''); setBarId('') })}>
        {busy ? 'One moment…' : 'Share with the campaign'}
      </button>
      <p role="status" style={{ marginTop: 8, minHeight: 22 }}>{said}</p>
    </section>
  )
}
