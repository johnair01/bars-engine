'use client'
import { useEffect, useRef, useState } from 'react'
import type { CommonsAccountContext } from '@/lib/commons/account-context'
import { seedKeeperAssignment, seedKeeperStep, SEED_KEEPER_LOCAL_QUEST, type SharedExhibit } from '@/lib/commons/seed-keeper-client'

type SharedFacts = { signedIn: boolean; context?: CommonsAccountContext; exhibits: SharedExhibit[] }
type Kernel = {
  ready: boolean
  questOf: (id:string) => { steps:unknown[]; keep?:boolean } | undefined
  qprog: Record<string,number>
  journal: () => void
  saveProgress: () => void
  talking: () => string | null
  leaveTalk: () => void
  on: (kind:string,callback:(event:{quest:string; step:number; npc:string})=>void)=>void
}
const WORLD='/live/commons-shared-foundation-001/index.html'

// Attach to the existing same-origin environment kernel's event interface.
// Neither the kernel event nor the guide message is a completion receipt.
export function SharedExhibitHost() {
  const frame = useRef<HTMLIFrameElement>(null)
  const guideFrame = useRef<HTMLIFrameElement>(null)
  const [facts,setFacts] = useState<SharedFacts|null>(null)
  const [error,setError] = useState('')
  const [garden,setGarden] = useState(false)
  useEffect(()=>{
    let active=true
    let current:SharedFacts|null=null
    let kernel:Kernel|null=null
    let generation=0
    const read=async()=>{
      const ticket=++generation
      const response=await fetch('/api/commons/shared-exhibit',{cache:'no-store'})
      if (!response.ok && response.status!==401) throw Error('Could not read your Commons progress.')
      const data=await response.json() as SharedFacts
      if(active && ticket===generation){ current=data; setFacts(data); setError(''); sync() }
      return data
    }
    function sync(){
      if(!kernel || !current) return
      const q=kernel.questOf(SEED_KEEPER_LOCAL_QUEST)
      const exhibit=seedKeeperAssignment(current.exhibits)
      if(!q || !exhibit) return
      const before=kernel.qprog[SEED_KEEPER_LOCAL_QUEST] || 0
      const after=seedKeeperStep(before,q.steps.length,exhibit)
      q.keep=true
      if(after!==before){kernel.qprog[SEED_KEEPER_LOCAL_QUEST]=after;kernel.saveProgress()}
      kernel.journal()
    }
    const report=()=>void read().catch(e=>{if(active)setError(String(e))})
    function attach(){
      try {
        const win=frame.current?.contentWindow
        if(!win || win.location.origin!==window.location.origin || win.location.pathname!==WORLD) return
        const api=(win as Window & {__env?:Kernel}).__env
        if(!api?.ready || kernel===api) return
        kernel=api
        sync()
        api.on('quest',event=>{
          if(!active || kernel!==api || event.quest!==SEED_KEEPER_LOCAL_QUEST || event.npc!=='npc-seed') return
          const q=api.questOf(event.quest)
          const exhibit=seedKeeperAssignment(current?.exhibits??[])
          if(!q || event.step!==q.steps.length || !exhibit || exhibit.status==='completed') return
          // The existing kernel renders the dialogue action immediately after
          // emitting quest. Bind that exact action, preserve all five moves.
          queueMicrotask(()=>{
            if(!active || kernel!==api || api.talking()!=='npc-seed') return
            sync()
            const button=win.document.querySelector<HTMLButtonElement>('#talk [data-act="bar"]')
            if(!button) return
            button.textContent='Plant a BAR'
            button.onclick=()=>{api.leaveTalk();setGarden(true)}
          })
        })
      } catch { /* navigated frame is never trusted */ }
    }
    const onMessage=(ev:MessageEvent)=>{
      if(ev.origin!==window.location.origin) return
      if(ev.source===guideFrame.current?.contentWindow && ev.data?.source==='wa-guide' && ev.data?.type==='commons-completed') report()
      if(ev.source===frame.current?.contentWindow && ev.data?.commons===1 && ev.data?.op==='read'){
        const win=frame.current?.contentWindow
        if(win?.location.pathname!==WORLD) return
        void read().then(data=>win.postMessage({commons:1,re:ev.data.id,data:{signedIn:data.signedIn,exhibits:data.exhibits}},window.location.origin)).catch(()=>{})
      }
    }
    const timer=window.setInterval(attach,250)
    window.addEventListener('message',onMessage)
    window.addEventListener('focus',report)
    report()
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener('message',onMessage);window.removeEventListener('focus',report)}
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
