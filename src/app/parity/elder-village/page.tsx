'use client'

import { useEffect, useRef, useState } from 'react'

/** Isolated integration candidate: the real village and the existing Elder panel
 * retain their own presentation; the panel talks to the canonical Elder API. */
export default function ElderVillageProof() {
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== panel.current?.contentWindow) return
      if (event.data?.source === 'ebq-panel' && event.data?.type === 'close') setOpen(false)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  return (
    <main style={{ position: 'fixed', inset: 0, background: '#141b1b' }}>
      <iframe title="Village court" src="/live/village-spatial-003/index.html" style={{ width: '100%', height: '100%', border: 0 }} />
      <button type="button" onClick={() => setOpen(true)} style={{ position: 'absolute', top: 'calc(60px + env(safe-area-inset-top, 0px))', right: 12, border: '1px solid #e7d6b8', borderRadius: 18, padding: '10px 14px', background: '#263b31', color: '#fff' }}>Elder practice</button>
      {open && <section aria-label="Elder practice" style={{ position: 'absolute', inset: 'max(8px, env(safe-area-inset-top, 0px)) 8px max(8px, env(safe-area-inset-bottom, 0px))', background: '#141b1b', borderRadius: 12, overflow: 'hidden' }}>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close Elder practice" style={{ position: 'absolute', zIndex: 1, right: 8, top: 8, padding: '8px 12px' }}>Close</button>
        <iframe ref={panel} title="Elder practice" src="/wa/elder-quest" style={{ width: '100%', height: '100%', border: 0 }} />
      </section>}
    </main>
  )
}
