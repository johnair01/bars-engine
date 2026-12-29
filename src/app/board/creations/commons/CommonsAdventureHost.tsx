'use client'

import { useEffect, useRef } from 'react'
import { connectAccountScene } from '@/lib/live/account-bridge'
import { allowedCommonsRequest } from '@/lib/live/commons-account-bridge'

const scene = '/live/commons-shared-foundation-001/candidate/first-adventure.html?native=1'

export default function CommonsAdventureHost() {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    if (frame.current) return connectAccountScene(frame.current, 'commons', allowedCommonsRequest)
  }, [])
  return <main style={{ position: 'fixed', inset: 0, background: '#1d2422' }}>
    <iframe ref={frame} src={scene} title="Your Commons adventure" style={{ width: '100%', height: '100%', border: 0 }} />
  </main>
}
