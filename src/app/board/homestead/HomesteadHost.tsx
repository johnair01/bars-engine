'use client'

import { useEffect, useRef, useState } from 'react'
import { allowedHomesteadRequest, connectAccountScene } from '@/lib/live/account-bridge'

export default function HomesteadHost({ restoreBarId }: { restoreBarId?: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    if (!frame.current) return
    const disconnect = connectAccountScene(frame.current, 'homestead', allowedHomesteadRequest)
    setConnected(true)
    return disconnect
  }, [])
  return <main style={{ position: 'fixed', inset: 0, background: '#1d2422' }}>
    <iframe ref={frame} src={connected ? ('/live/village-homestead-002/candidate/home-authenticated-walk-recovery-001.html' + (restoreBarId ? '?barId=' + encodeURIComponent(restoreBarId) : '')) : 'about:blank'} title="Your Homestead" style={{ width: '100%', height: '100%', border: 0 }} />
  </main>
}
