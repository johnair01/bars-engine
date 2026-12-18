'use client'
import { useEffect, useRef, useState } from 'react'
import type { CommonsAccountContext } from '@/lib/commons/account-context'
import { keepCultivatedBar, readCultivatedBars } from '@/actions/capture-bar'
import { keepsakeInput, type KeepsakeInput, type NativeKeepsake } from '@/lib/commons/keepsake-contract'
import { seedKeeperAssignment, type SharedExhibit } from '@/lib/commons/seed-keeper-client'
type SharedFacts = { signedIn: boolean; context?: CommonsAccountContext; exhibits: SharedExhibit[] }
const WORLD='/live/commons-shared-foundation-001/index.html'

// The live kernel is opaque-origin. No account credential or stored private BAR text
// crosses into the sandbox; explicit current reflection requests require host confirmation.
export function SharedExhibitHost() {
  const frame=useRef<HTMLIFrameElement>(null)
  const guideFrame=useRef<HTMLIFrameElement>(null)
  const [facts,setFacts]=useState<SharedFacts|null>(null)
  const [error,setError]=useState('')
  const [garden,setGarden]=useState(false)
  const [keepsakeMode,setKeepsakeMode]=useState<boolean|null>(null)
  const [keepsakes,setKeepsakes]=useState<NativeKeepsake[]>([])
  const [pending,setPending]=useState<KeepsakeInput|null>(null)
  const [reopen,setReopen]=useState<NativeKeepsake|null>(null)
  const [showOnly,setShowOnly]=useState(false)
  const [saving,setSaving]=useState(false)
  const [saveMessage,setSaveMessage]=useState('')
  useEffect(()=>{setKeepsakeMode(new URLSearchParams(window.location.search).get('keepsake')==='1')},[])
  useEffect(()=>{if(keepsakeMode)void readCultivatedBars().then(setKeepsakes).catch(()=>setSaveMessage('Could not retrieve your keepsakes.'))},[keepsakeMode])
  async function keep(){
    if(!pending||saving)return
    setSaving(true);setSaveMessage('')
    try {
      const r=await keepCultivatedBar(pending)
      if('error' in r){setSaveMessage(r.error);return}
      setSaveMessage('Kept in your private account.');setPending(null)
      guideFrame.current?.contentWindow?.postMessage({kind:'garden-native',action:'saved',reflectionId:pending.reflectionId},'*')
      setKeepsakes(await readCultivatedBars())
    } catch {setSaveMessage('Could not save. Try again.')} finally {setSaving(false)}
  }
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
      if(keepsakeMode && ev.source===guideFrame.current?.contentWindow && ev.origin==='null' && ev.data?.kind==='garden-008-view'){
        if(ev.data.action==='return'){setGarden(false);setPending(null);setReopen(null);return}
        if(ev.data.action==='request-native-keep'){
          const result=keepsakeInput.safeParse(ev.data.payload)
          if(current?.signedIn&&result.success){setPending(result.data);setSaveMessage('')}
          return
        }
      }
      if(ev.source===guideFrame.current?.contentWindow && ev.origin===window.location.origin &&
        ev.data?.source==='wa-guide' && ev.data?.type==='commons-completed'){report();return}
      if(ev.source!==frame.current?.contentWindow || ev.origin!=='null' || ev.data?.commons!==1) return
      if(ev.data.op==='seed-status'){report();return}
      if(ev.data.op==='seed-garden'){
        const exhibit=seedKeeperAssignment(current?.exhibits??[])
        if(keepsakeMode && current?.signedIn){setReopen(null);setPending(null);setSaveMessage('');setGarden(true)}
        else if(!keepsakeMode && exhibit && ['assigned','active'].includes(exhibit.status)) setGarden(true)
      }
    }
    window.addEventListener('message',onMessage)
    window.addEventListener('focus',report)
    report()
    return()=>{active=false;window.removeEventListener('message',onMessage);window.removeEventListener('focus',report)}
  },[keepsakeMode])
  const exhibit=seedKeeperAssignment(facts?.exhibits??[])
  return <main className="relative h-[100dvh] w-full overflow-hidden bg-stone-950 text-stone-100">
    {keepsakeMode!==null && <iframe ref={frame} title="3D Commons" src={keepsakeMode?"/live/commons-shared-foundation-001/candidate/keepsake-008.html?native=1":WORLD} className="absolute inset-0 h-full w-full border-0" />}
    {error && <p role="alert" className="absolute left-2 top-14 rounded bg-stone-900 p-2 text-sm">{error}</p>}
    {facts && !facts.signedIn && <p className="absolute left-2 top-14 rounded bg-stone-900 p-2 text-sm">Sign in to remember your encounters.</p>}
    {!keepsakeMode && exhibit && <details className="absolute right-2 top-2 max-w-[80vw] rounded-lg border border-amber-700 bg-stone-900/95 p-2 text-sm">
      <summary>Seed Keeper · {exhibit.status==='completed'?'Remembered':'Open encounter'}</summary>
      {exhibit.status!=='completed' && <button className="mt-2 min-h-11 rounded border border-amber-600 p-2" onClick={()=>setGarden(true)}>Visit the garden</button>}
    </details>}
    {facts?.signedIn && !!facts.context?.campaigns.length && <details className="absolute right-2 top-16 max-w-[80vw] rounded-lg border border-stone-700 bg-stone-900/95 p-2 text-xs"><summary>Shared campaigns</summary>{facts.context.campaigns.map(c=><p key={c.id}>{c.name}{c.enrolled?' · member':''}</p>)}</details>}
    {keepsakeMode && facts?.signedIn && !garden && <details className="absolute right-2 top-2 max-w-[80vw] rounded-lg border border-amber-700 bg-stone-900/95 p-2 text-sm"><summary>My keepsakes ({keepsakes.length})</summary>{keepsakes.map(k=><button key={k.barId} className="block min-h-11 p-2" onClick={()=>{setReopen(k);setShowOnly(false);setSaveMessage('');setGarden(true)}}>{k.title}</button>)}</details>}
    {garden && <section role="dialog" aria-label="Seed Keeper garden" className="absolute inset-x-2 bottom-2 flex h-[60dvh] flex-col overflow-hidden rounded-xl border border-amber-700 bg-stone-950 md:inset-x-auto md:right-3 md:top-3 md:bottom-3 md:h-auto md:w-[min(420px,45vw)]">
      <div className="flex items-center justify-between px-3 py-1"><span>Seed Keeper</span><button className="min-h-11 px-3" onClick={()=>{setGarden(false);setPending(null);setReopen(null);window.dispatchEvent(new Event('focus'))}}>Return to the village</button></div>
      <iframe key={reopen?.barId??'new'} ref={guideFrame} title="Garden guide" src={keepsakeMode?"/live/seed-keeper-garden-of-ideas-001/candidate/encounter.html?embedded=1&native=1"+(reopen?"&view=artifact":""):"/wa/guide?guide=garden"} className="min-h-0 flex-1 border-0" />
      {reopen && <div className="max-h-[35%] overflow-auto px-3 py-2">{!showOnly&&<article><h2>{reopen.title}</h2><p className="whitespace-pre-wrap break-words">{reopen.reflection}</p><p className="text-xs">Private BAR · {reopen.barId}</p></article>}<button className="min-h-11 px-2" onClick={()=>setShowOnly(!showOnly)}>{showOnly?'Return to private BAR':'Show only plant'}</button></div>}
      {pending && <div role="dialog" aria-label="Confirm private account keep" className="absolute inset-x-2 bottom-2 rounded-lg border border-amber-600 bg-stone-950 p-4"><h2>Keep this discovery in your account?</h2><p className="break-words">{pending.title}</p><p className="max-h-32 overflow-auto whitespace-pre-wrap break-words">{pending.reflection}</p><p>Only you can retrieve this private BAR. This does not complete a quest or mint a reward.</p><button disabled={saving} onClick={()=>void keep()} className="min-h-11 p-3">Confirm keep</button><button disabled={saving} onClick={()=>setPending(null)} className="min-h-11 p-3">Not now</button></div>}
      {saveMessage && <p role="status" className="px-3 py-1 text-sm">{saveMessage}</p>}
    </section>}
  </main>
}
