'use client'

import { useEffect, useRef } from 'react'
import { allowedCommonsRequest, commonsReport, commonsScene } from '@/lib/live/commons-account-bridge'

import { isHomesteadPortalEvent, ownedHomesteadPath } from '@/lib/live/commons-homestead-entrance'

// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001
// The pinned scene lets the character inspect and carry the same owned BAR separately.
export default function CommonsAdventureHost({ playtest = false, workbench = false, character = '' }: { playtest?: boolean; workbench?: boolean; character?: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  // The player walks the village in the character they made (sceneCharacter, built on the server).
  const scene = commonsScene({ playtest, workbench, character: new URLSearchParams(character) })
  useEffect(() => {
    // @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001
    // A private image enters the scene only after this host has read its authorized BAR.
    let photoIds = new Set<string>()
    const receive = async (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow ||
          (event.origin !== 'null' && event.origin !== window.location.origin) ||
          event.data?.kind !== 'commons-account-request-v1') return
      const { requestId, method, path, body } = event.data
      if (typeof requestId !== 'string' || requestId.length > 100) return
      const source = frame.current.contentWindow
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
      } else if (allowedCommonsRequest(method, path, body)) {
        try {
          const photoId = typeof path === 'string' && path.startsWith('/api/assets/private-photo?id=') ? path.split('=')[1] : null
          if (photoId && !photoIds.has(photoId)) {
            status = 403
            reply = { error: 'Choose a photo from this character’s satchel.' }
          } else {
            const response = await fetch(path, { method, cache: 'no-store', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
            status = response.status
            if (photoId && response.ok && /^image\/(jpeg|png|gif|webp)$/.test(response.headers.get('content-type') || '')) {
              const bytes = new Uint8Array(await response.arrayBuffer())
              let binary = ''
              for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
              reply = { ok: true, mimeType: response.headers.get('content-type'), base64: btoa(binary) }
            } else {
              reply = await response.json()
              if (path === '/api/creations/owned-bars' && response.ok) {
                const cards = (reply as { bars?: Array<{ media?: Array<{ id: string; url: string }> }> }).bars || []
                photoIds = new Set(cards.flatMap(card => card.media || []).filter(m =>
                  /^photo-[a-f0-9]{64}$/.test(m.id) && m.url === '/api/assets/private-photo?id=' + m.id
                ).map(m => m.id))
              }
            }
          }
        } catch { status = 503; reply = { error: 'The account connection is unavailable' } }
      }
      if (frame.current?.contentWindow === source) source?.postMessage({ kind: 'commons-account-response-v1', requestId, status, body: reply }, '*')
    }
    const enter = (event: MessageEvent) => {
      const child = frame.current
      if (!child || !isHomesteadPortalEvent(event, child.contentWindow, window.location.origin, child.getAttribute('src'), scene)) return
      window.location.assign(ownedHomesteadPath)
    }
    window.addEventListener('message', receive)
    window.addEventListener('message', enter)
    return () => {
      window.removeEventListener('message', receive)
      window.removeEventListener('message', enter)
    }
  }, [scene])
  // @ui-bible ui-aesthetic-sheet003-material-b — keep the game above the site navigation.
  return <main style={{ position: 'fixed', inset: 0, zIndex: 51, background: 'var(--ui-lacquer, #1d2422)' }}>
    <iframe ref={frame} src={scene} title="Your Commons adventure" style={{ width: '100%', height: '100%', border: 0 }} />
  </main>
}
