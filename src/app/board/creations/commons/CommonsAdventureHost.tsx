'use client'

import { useEffect, useRef } from 'react'
import { allowedCommonsRequest } from '@/lib/live/commons-account-bridge'

// @ui-bible global-user-ui-bible-living-hand-inheritance-01-hand-semantics-bar-001
// The pinned scene lets the character inspect and carry the same owned BAR separately.
const scene = '/live/commons-shared-foundation-001/candidate/first-adventure-owned-bars.html?native=1'

export default function CommonsAdventureHost({ playtest = false }: { playtest?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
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
      if (allowedCommonsRequest(method, path, body)) {
        try {
          const photoId = typeof path === 'string' && path.startsWith('/api/assets/private-photo?id=') ? path.split('=')[1] : null
          if (photoId && !photoIds.has(photoId)) {
            status = 403
            reply = { error: 'Photo is not in this character’s satchel' }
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
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  return <main style={{ position: 'fixed', inset: 0, background: '#1d2422' }}>
    <iframe ref={frame} src={playtest ? `${scene}&playtest=1` : scene} title="Your Commons adventure" style={{ width: '100%', height: '100%', border: 0 }} />
  </main>
}
