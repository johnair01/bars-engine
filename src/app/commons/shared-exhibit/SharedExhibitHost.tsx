'use client'
import { useEffect, useRef, useState } from 'react'
import type { CommonsAccountContext } from '@/lib/commons/account-context'
import { seedKeeperAssignment, type SharedExhibit } from '@/lib/commons/seed-keeper-client'
type SharedFacts = { signedIn: boolean; context?: CommonsAccountContext; exhibits: SharedExhibit[] }
const WORLD='/live/commons-shared-foundation-001/index.html'

// The live kernel is deliberately opaque-origin. Only two non-sensitive
// status bits cross the source-bound relay; the host never passes a token.
export function SharedExhibitHost() {
  const frame=useRef<HTMLIFrameElement>(null)
  const guideFrame=useRef<HTMLIFrameElement>(null)
  const [facts,setFacts]=useState<SharedFacts|null>(null)
  const [error,setError]=useState('')
  const [garden,setGarden]=useState(false)
  useEffect(()=>{
    let active=true, generation=0
    let current:SharedFacts|null=null
    function send(){
      const exhibit=seedKeeperAssignment(current?.exhibits??[])
      frame.current?.contentWindow?.postMessage({commons:1,type:'seed-status',bound:!!exhibit,completed:exhibit?.status==='completed'},'*')
    }
    async function read(){
      const ticket=++generation
      const response=await fetch('/api/commons/shared-exhibit',{cache:'no-store'})
      if(!response.ok && response.status!==401) throw Error('Could not read your Commons progress.')
      const data=await response.json() as SharedFacts
      if(active && ticket===generation){current=data;setFacts(data);setError('');send()}
    }
    const report=()=>void read().catch(e=>{if(active)setError(String(e))})
    const onMessage=(ev:MessageEvent)=>{
      if(ev.source===guideFrame.current?.contentWindow && ev.origin===window.location.origin &&
        ev.data?.source==='wa-guide' && ev.data?.type==='commons-completed'){report();return}
      if(ev.source!==frame.current?.contentWindow || ev.origin!=='null' || ev.data?.commons!==1) return
      if(ev.data.op==='seed-status'){report();return}
      if(ev.data.op==='seed-garden'){
        const exhibit=seedKeeperAssignment(current?.exhibits??[])
        if(exhibit && ['assigned','active'].includes(exhibit.status)) setGarden(true)
      }
    }
    window.addEventListener('message',onMessage)
    window.addEventListener('focus',report)
    report()
    return()=>{active=false;window.removeEventListener('message',onMessage);window.removeEventListener('focus',report)}
  },[])
  const exhibit=seedKeeperAssignment(facts?.exhibits??[])
  return <main className="relative h-[100dvh] w-full overflow-hidden bg-stone-950 text-stone-100">
    <iframe ref={frame} title="3D Commons" src={WORLD} className="absolute inset-0 h-full w-full border-0" />
    {error && <p role="alert" className="absolute left-2 top-14 rounded bg-stone-900 p-2 text-sm">{error}</p>}
    {facts && !facts.signedIn && <p className="absolute left-2 top-14 rounded bg-stone-900 p-2 text-sm">Sign in to remember your encounters.</p>}
    {exhibit && <details className="absolute right-2 top-2 max-w-[80vw] rounded-lg border border-amber-700 bg-stone-900/95 p-2 text-sm">
      <summary>Seed Keeper · {exhibit.status==='completed'?'Remembered':'Open encounter'}</summary>
      {exhibit.status!=='completed' && <button className="mt-2 min-h-11 rounded border border-amber-600 p-2" onClick={()=>setGarden(true)}>Visit the garden</button>}
    </details>}
    {facts?.signedIn && !!facts.context?.campaigns.length && <details className="absolute right-2 top-16 max-w-[80vw] rounded-lg border border-stone-700 bg-stone-900/95 p-2 text-xs"><summary>Shared campaigns</summary>{facts.context.campaigns.map(c=><p key={c.id}>{c.name}{c.enrolled?' · member':''}</p>)}</details>}
    {garden && <section role="dialog" aria-label="Seed Keeper garden" className="absolute inset-x-2 bottom-2 flex h-[60dvh] flex-col overflow-hidden rounded-xl border border-amber-700 bg-stone-950 md:inset-x-auto md:right-3 md:top-3 md:bottom-3 md:h-auto md:w-[min(420px,45vw)]">
      <div className="flex items-center justify-between px-3 py-1"><span>Seed Keeper</span><button className="min-h-11 px-3" onClick={()=>{setGarden(false);window.dispatchEvent(new Event('focus'))}}>Return to the village</button></div>
      <iframe ref={guideFrame} title="Garden guide" src="/wa/guide?guide=garden" className="min-h-0 flex-1 border-0" />
    </section>}
  </main>
}
