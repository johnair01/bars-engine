'use client'
import { useEffect, useRef, useState } from 'react'
import type { CommonsAccountContext } from '@/lib/commons/account-context'

type SharedFacts = { signedIn: boolean; context?: CommonsAccountContext; exhibits: { questId: string; title: string; status: string; completedAt: string | null }[] }

// Inherit WorldsmithHost's source-bound relay. No credential crosses the frame.
export function SharedExhibitHost() {
  const frame = useRef<HTMLIFrameElement>(null)
  const [facts, setFacts] = useState<SharedFacts | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function read() {
      const response = await fetch('/api/commons/shared-exhibit', { cache: 'no-store' })
      if (!response.ok && response.status !== 401) throw new Error('Progress read failed')
      const data = await response.json() as SharedFacts
      if (active) { setFacts(data); setError('') }
      return data
    }
    function onMessage(ev: MessageEvent) {
      const win = frame.current?.contentWindow
      if (!win || ev.source !== win || ev.origin !== 'null' || ev.data?.commons !== 1 || ev.data?.op !== 'read') return
      const id = ev.data.id
      void read().then(data => win.postMessage({ commons: 1, re: id, data: { signedIn: data.signedIn, exhibits: data.exhibits } }, '*')).catch(() => win.postMessage({ commons: 1, re: id, error: 'Progress read failed' }, '*'))
    }
    window.addEventListener('message', onMessage)
    void read().catch(e => { if (active) setError(String(e)) })
    const refresh = () => { void read().catch(e => { if (active) setError(String(e)) }) }
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('message', onMessage); window.removeEventListener('focus', refresh) }
  }, [])
  return <main style={{display:'flex', flexDirection:'column', height:'100dvh'}}>
    <details open><summary>Shared Exhibit 001 — server progress read specimen</summary>
      <p>Your account remembers shared exhibit accomplishments.</p>
      {error && <p role="alert">{error}</p>}
      {facts && !facts.signedIn && <p>Sign in to see your exhibit progress.</p>}
      {facts?.signedIn && facts.context && <>
        <p>{facts.context.source.status === 'resolved' ? 'Shared Commons account source found.' : 'Shared Commons account source is not bound yet.'}</p>
        <ul>{facts.context.sharedGames.map(g => <li key={g.slug}>{g.name ?? g.slug} — {g.instanceId ? (g.enrolled ? 'Enrolled' : 'Not enrolled') : 'Source not registered'}</li>)}</ul>
        {facts.context.campaigns.map(c => <p key={c.id}>{c.name} — {c.enrolled ? 'Member' : 'Inherited campaign, not enrolled'}</p>)}
        <p>{facts.context.personalInstances.length} personal Commons instance(s) · {facts.context.storyProgress.length} saved story position(s)</p>
      </>}
      {facts?.signedIn && (facts.exhibits.length ? <ul>{facts.exhibits.map(e => <li key={e.questId}>{e.title} — {e.status === 'completed' ? 'Completed' : 'Not yet completed'}</li>)}</ul> : <p>No shared exhibits assigned yet.</p>)}
    </details>
    <iframe ref={frame} title="3D Commons" src="/live/commons-shared-foundation-001/index.html" style={{flex:1,border:0,width:'100%'}} />
  </main>
}
