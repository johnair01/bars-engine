'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'

type Creation = { id: string; label: string; barId?: string; recipe: Record<string, unknown>; recipeSha: string; collective: boolean; events?: { id: string }[] }
type Reply = { ok: boolean; creation?: Creation; creations?: Creation[]; error?: string }
const workshop = '/live/sigil-foundry-004/encounter.html?carried-atlas=1'

export default function CreationBook({ bars }: { bars: { id: string; title: string }[] }) {
  const [items, setItems] = useState<Creation[]>([]), [collective, setCollective] = useState<Creation[]>([]), [selected, select] = useState<Creation | null>(null)
  const [barId, setBarId] = useState(bars[0]?.id ?? ''), [open, setOpen] = useState(false), [status, setStatus] = useState('')
  const frame = useRef<HTMLIFrameElement>(null), selectedRef = useRef<Creation | null>(null), barRef = useRef(barId)
  useLayoutEffect(() => { selectedRef.current = selected; barRef.current = barId }, [selected, barId])
  const refresh = async () => {
    const [own, shared] = await Promise.all([fetch('/api/creations', { cache: 'no-store' }), fetch('/api/creations?scope=collective', { cache: 'no-store' })])
    const [a, b] = await Promise.all([own.json() as Promise<Reply>, shared.json() as Promise<Reply>])
    if (a.ok) setItems(a.creations ?? [])
    if (b.ok) setCollective(b.creations ?? [])
  }
  useEffect(() => { void refresh() }, [])
  useEffect(() => {
    const receive = async (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow || !event.data || event.data.source !== 'sigil-foundry-004') return
      if (event.origin !== 'null' && event.origin !== window.location.origin) return
      if (event.data.kind === 'ready' && selectedRef.current) frame.current.contentWindow?.postMessage({ source: 'carried-atlas', kind: 'restore', recipe: selectedRef.current.recipe }, '*')
      if (event.data.kind === 'recipe-kept') {
        if (!barRef.current || !event.data.recipe) { setStatus('Choose one of your BARs first.'); return }
        const r = await fetch('/api/creations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ barId: barRef.current, label: String(event.data.recipe.shape || 'Creation'), recipe: event.data.recipe }) })
        const d = await r.json() as Reply
        if (!d.ok || !d.creation) { setStatus(d.error || 'Try keeping your creation again.'); return }
        select(d.creation); setStatus('Kept in your inventory.'); await refresh()
      }
      if (event.data.kind === 'act' && selectedRef.current && typeof event.data.eventId === 'string') {
        const r = await fetch(`/api/creations/${encodeURIComponent(selectedRef.current.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'act', eventId: event.data.eventId }) })
        const d = await r.json() as Reply
        if (d.ok && d.creation) { select(d.creation); setStatus('Your creation remembers that act.'); await refresh() }
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [])
  const toggleShare = async (item: Creation) => {
    if (!item.collective && !window.confirm(`Add “${item.label}” to the collective inventory? Its full recipe, including any words on its faces, will be visible to other players. Your BAR and activity stay private.`)) return
    const r = await fetch(`/api/creations/${encodeURIComponent(item.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'collective', shared: !item.collective }) })
    const d = await r.json() as Reply
    if (d.ok && d.creation) { select(d.creation); setStatus(item.collective ? 'Returned to your private inventory.' : 'Added to the collective inventory.'); await refresh() }
  }
  const reopen = (item: Creation) => { select(item); setOpen(true); setStatus(`Reopening ${item.label}.`) }
  return <main className="atlas"><style>{`
    .atlas{min-height:100dvh;background:#23352f;color:#f4e7c9;font:17px/1.5 Georgia,serif;padding:clamp(12px,4vw,36px)}
    .atlas .book{max-width:980px;margin:auto;background:#eadfc1;color:#342b22;border:12px solid #314d69;border-radius:14px;box-shadow:0 15px 35px #101b18;padding:clamp(16px,4vw,38px)}
    .atlas header{border-bottom:1px solid #a79269;margin-bottom:20px}.atlas h1{font-size:clamp(27px,6vw,42px);margin:0}.atlas h2{font-size:23px}
    .atlas button,.atlas select{font:inherit;min-height:44px;padding:8px 12px}.atlas button{background:#355047;color:#fff0ce;border:0;border-radius:5px;cursor:pointer}.atlas button.secondary{background:transparent;color:#26453e;border:1px solid #8a7654}
    .atlas .shelf{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}.atlas .leaf{border:1px solid #af9b72;padding:15px;background:#f5ebd2}.atlas .leaf small{display:block;color:#5a6557}.atlas .controls{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.atlas iframe{width:100%;height:690px;border:2px solid #84714d;background:#12211d}.atlas .status{min-height:28px}
  `}</style><div className="book">
    <header><small>THE COMMONS · CARRIED ATLAS</small><h1>Your creations</h1><p>The objects you keep stay yours. You choose what enters the collective inventory.</p></header>
    <section><h2>Personal inventory</h2>{items.length ? <div className="shelf">{items.map(item => <article className="leaf" key={item.id}><strong>{item.label}</strong><small>{item.id}</small><small>{item.collective ? 'In collective inventory' : 'Private'}</small><div className="controls"><button onClick={() => reopen(item)}>Open and use</button><button className="secondary" onClick={() => toggleShare(item)}>{item.collective ? 'Remove from collective' : 'Add to collective'}</button></div></article>)}</div> : <p>No creation kept yet. The workbench can make your first one.</p>}</section>
    <section><h2>Collective inventory</h2>{collective.length ? <div className="shelf">{collective.map(item => <article className="leaf" key={item.id}><strong>{item.label}</strong><small>{item.id}</small><p>Shared by its maker · collective inventory.</p><small>{String(item.recipe.shape)} · {String(item.recipe.material)}</small></article>)}</div> : <p>No one has added a creation yet.</p>}</section>
    <section><h2>Sigil workbench</h2>{bars.length ? <label>BAR to carry with this object <select value={barId} onChange={e => setBarId(e.target.value)}>{bars.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}</select></label> : <p>A BAR is needed before you can keep a new object. You can still explore a sample on the bench.</p>}
      <div className="controls"><button onClick={() => { select(null); setOpen(true) }}>Make an object</button>{open && <button className="secondary" onClick={() => { setOpen(false); select(null); void refresh() }}>Return to inventory</button>}</div>
      <p className="status" role="status">{status}</p>{open && <iframe ref={frame} title="Sigil Foundry workbench" src={workshop} />}
    </section><footer><a href="/live/commons-shared-foundation-001/index.html">Return to the Commons</a></footer>
  </div></main>
}
