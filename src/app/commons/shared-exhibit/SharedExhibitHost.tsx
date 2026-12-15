'use client'
import { useEffect, useRef, useState } from 'react'

// Inherit WorldsmithHost's source-bound relay. No credential crosses the frame.
export function SharedExhibitHost() {
  const frame = useRef<HTMLIFrameElement>(null)
  const [facts, setFacts] = useState<unknown>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function read() {
      const response = await fetch('/api/wa/first-hour', { cache: 'no-store' })
      if (!response.ok) throw new Error('Progress read failed')
      const data = await response.json()
      if (active) { setFacts(data); setError('') }
      return data
    }
    function onMessage(ev: MessageEvent) {
      const win = frame.current?.contentWindow
      if (!win || ev.source !== win || ev.origin !== 'null' || ev.data?.commons !== 1 || ev.data?.op !== 'read') return
      const id = ev.data.id
      void read().then(data => win.postMessage({ commons: 1, re: id, data }, '*')).catch(() => win.postMessage({ commons: 1, re: id, error: 'Progress read failed' }, '*'))
    }
    window.addEventListener('message', onMessage)
    void read().catch(e => { if (active) setError(String(e)) })
    const refresh = () => { void read().catch(e => { if (active) setError(String(e)) }) }
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('message', onMessage); window.removeEventListener('focus', refresh) }
  }, [])
  return <main style={{display:'flex', flexDirection:'column', height:'100dvh'}}>
    <details open><summary>Shared Exhibit 001 — server progress read specimen</summary>
      <p>Read-only checkpoint. Complete a quest in WorkAdventure, then return to this page to refresh server facts.</p>
      {error && <p role="alert">{error}</p>}
      <pre style={{maxHeight:160,overflow:'auto'}}>{JSON.stringify(facts,null,2)}</pre>
    </details>
    <iframe ref={frame} title="3D Commons" src="/live/commons-shared-foundation-001/index.html" style={{flex:1,border:0,width:'100%'}} />
  </main>
}
