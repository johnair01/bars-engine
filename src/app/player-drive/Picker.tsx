'use client'

import Script from 'next/script'
import { useState } from 'react'

export default function Picker({ bars }: { bars: { id: string; title: string }[] }) {
  const [barId, select] = useState('')
  const [capture, mark] = useState(false)
  const [ready, enable] = useState(false)
  const [status, report] = useState('')
  const [busy, lock] = useState(false)
  // Google loads these namespaces at runtime.
  const sdk = () => window as unknown as { gapi: { load: (name: string, done: () => void) => void }, google: { picker: any } }

  async function pick() {
    lock(true)
    report('Opening Google Picker…')
    try {
      const r = await fetch('/api/player-drive/picker', { method: 'POST', headers: { 'x-picker': '1' } })
      if (!r.ok) throw new Error()
      const { key, appId, token } = await r.json()
      const p = sdk().google.picker
      new p.PickerBuilder().setAppId(appId).setDeveloperKey(key).setOAuthToken(token)
        .addView(new p.DocsView().setMimeTypes('image/png'))
        .addView(new p.DocsUploadView()).setSelectableMimeTypes('image/png')
        .setCallback(async (event: { action: string; docs?: {id:string}[] }) => {
          if (event.action === p.Action.CANCEL) { lock(false); report(''); return }
          if (event.action !== p.Action.PICKED) return
          report('Verifying the original…')
          try {
            const response = await fetch('/api/player-drive/attach', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ barId, fileId: event.docs?.[0]?.id, capture }),
            })
            const result = await response.json()
            if (!response.ok) report(result.error)
            else window.location.reload()
          } catch { report('Check your BAR before retrying.') }
          finally { lock(false) }
        }).build().setVisible(true)
    } catch { report('Check Picker configuration or reconnect Drive.'); lock(false) }
  }

  return <div className="space-y-4">
    <Script src="https://apis.google.com/js/api.js" onReady={() => sdk().gapi.load('picker', () => enable(true))}
      onError={() => report('Google Picker could not load.')} />
    <select className="block w-full bg-neutral-900 text-white p-3" disabled={busy} value={barId} onChange={e => select(e.target.value)}>
      <option value="">{bars.length ? 'Choose your BAR' : 'Create a BAR first'}</option>
      {bars.map(b => <option key={b.id} value={b.id}>{b.title} · {b.id.slice(-6)}</option>)}
    </select>
    <label><input type="checkbox" checked={capture} disabled={busy} onChange={e => mark(e.target.checked)} /> This is my original Deterministic Pixel V-07 download</label>
    <button className="block rounded bg-amber-200 text-black p-3 disabled:opacity-50" disabled={!ready || !barId || busy} onClick={pick}>Choose PNG</button>
    <p role="status">{status}</p>
    <button disabled={busy} onClick={async () => {
      const r = await fetch('/api/player-drive/revoke', { method: 'POST' }).catch(() => null)
      if (r?.ok) window.location.reload()
      else report('Could not confirm disconnection.')
    }}>Disconnect Drive</button>
  </div>
}
