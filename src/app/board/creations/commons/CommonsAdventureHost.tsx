'use client'

import { useEffect, useRef } from 'react'
import { allowedCommonsRequest, commonsReport } from '@/lib/live/commons-account-bridge'

const scene = '/live/commons-shared-foundation-001/candidate/first-adventure.html?native=1'

export default function CommonsAdventureHost({ playtest = false }: { playtest?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const receive = async (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow ||
          (event.origin !== 'null' && event.origin !== window.location.origin) ||
          event.data?.kind !== 'commons-account-request-v1') return
      const { requestId, method, path, body } = event.data
      if (typeof requestId !== 'string' || requestId.length > 100) return
      let status = 400, reply: unknown = { error: 'Unsupported Commons action' }
      if (method === 'POST' && path === '/api/feedback/note') {
        const report = commonsReport(body, window.location.origin)
        if (report && window.confirm('Send this observation to the Council for repair?\n\n' + report.note)) {
          try {
            const res = await fetch('/api/feedback/note', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })
            const result = await res.json()
            status = res.status
            reply = result.ok ? { ok: true, ticket: { id: result.ticket.id, state: result.ticket.state } } : { error: result.error }
          } catch { status = 503; reply = { error: 'Check this object for a receipt before retrying.' } }
        } else { reply = { error: report ? 'Your draft stays here.' : 'Check the object and note.' } }
      } else if (allowedCommonsRequest(method, path)) {
        try {
          const response = await fetch(path, { method, cache: 'no-store', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
          status = response.status
          reply = await response.json()
        } catch { status = 503; reply = { error: 'The account connection is unavailable' } }
      }
      frame.current?.contentWindow?.postMessage({ kind: 'commons-account-response-v1', requestId, status, body: reply }, '*')
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  // @ui-bible ui-aesthetic-sheet003-material-b — keep the game above the site navigation.
  return <main style={{ position: 'fixed', inset: 0, zIndex: 51, background: 'var(--ui-lacquer, #1d2422)' }}>
    <iframe ref={frame} src={playtest ? `${scene}&playtest=1` : scene} title="Your Commons adventure" style={{ width: '100%', height: '100%', border: 0 }} />
  </main>
}
