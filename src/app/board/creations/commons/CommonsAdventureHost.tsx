'use client'

import { useEffect, useRef } from 'react'
import { connectAccountScene } from '@/lib/live/account-bridge'
import { allowedCommonsRequest } from '@/lib/live/commons-account-bridge'
import { isHomesteadPortalEvent, ownedHomesteadPath } from '@/lib/live/commons-homestead-entrance'

const scene = '/live/commons-shared-foundation-001/candidate/first-adventure.html?native=1'

export default function CommonsAdventureHost() {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const child = frame.current
    if (!child) return
    const disconnect = connectAccountScene(child, 'commons', allowedCommonsRequest)
    // The native scene admits the actual portal click; its sandbox may have an opaque
    // origin. The parent accepts only its own frame and one fixed, authenticated route.
    // This is navigation, not a walk/plot/plant receipt.
    const enter = (event: MessageEvent) => {
      if (!isHomesteadPortalEvent(event, child.contentWindow, window.location.origin, child.getAttribute('src'), scene)) return
      window.location.assign(ownedHomesteadPath)
    }
    window.addEventListener('message', enter)
    return () => { window.removeEventListener('message', enter); disconnect() }
  }, [])
  return <main style={{ position: 'fixed', inset: 0, background: '#1d2422' }}>
    <iframe ref={frame} src={scene} title="Your Commons adventure" style={{ width: '100%', height: '100%', border: 0 }} />
  </main>
}
