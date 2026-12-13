'use client'

import { useCallback, useEffect, useState } from 'react'

type Entry = { ref: string; kind: string; label: string; note: string | null; tags: string[]; revision: { sha: string; size: number | null }; preview: { url: string; type: 'image' | 'model' } | null }
type Pin = { ref: string; shared: boolean; label?: string; note?: string }
type Item = { preview?: Entry['preview']; id: string; ref: string; kind: string; label: string; scope: string; pinned: boolean; uses: string[]; usedBy: string[]; inRooms: string[]; pinnedIn: string[] }
type Version = { sha: string; at: string; by: string | null; current: boolean }
type Owner = { ok: true; exhibit: { pins: Pin[] }; sha: string | null; unresolved: string[]; published: { rev: number; at: string } | null; unpublished: boolean; versions: Version[]; visitorPreview: Entry[] }

const ink = '#f1ead8', gold = '#ffd98a', card = 'rgba(24,30,28,.95)'
const btn: React.CSSProperties = { background: 'transparent', color: gold, border: '1px solid #b89a5a', borderRadius: 8, padding: '3px 9px', font: '13px Georgia, serif', cursor: 'pointer' }

function Preview({ e }: { e: Entry }) {
  return (
    <div style={{ display: 'flex', gap: 10, padding: 8, border: '1px solid #4a5650', borderRadius: 10, marginBottom: 8 }}>
      {e.preview?.type === 'image' && <img src={e.preview.url} alt={e.label} width={88} height={88} style={{ objectFit: 'cover', borderRadius: 8 }} />}
      <div><b>{e.label}</b> <small>({e.kind})</small>{e.note && <div>{e.note}</div>}<small style={{ opacity: .6 }}>revision {e.revision.sha.slice(0, 12)}</small></div>
    </div>
  )
}

export function LedgerPanel({ room }: { room: string }) {
  const api = `/api/ledger/${room}`
  const [owner, setOwner] = useState<Owner | null>(null)
  const [visitor, setVisitor] = useState<Entry[] | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [scope, setScope] = useState(''), [q, setQ] = useState(''), [asVisitor, setAsVisitor] = useState(false), [sure, setSure] = useState(false)
  const [msg, setMsg] = useState('')
  const [receiptId, setReceiptId] = useState(''), [importing, setImporting] = useState(false)
  const [inspect, setInspect] = useState<Item | null>(null)

  const [access, setAccess] = useState<'loading' | 'owner' | 'signin' | 'visitor' | 'error'>('loading')
  const [accessError, setAccessError] = useState('')
  const load = useCallback(async () => {
    setAccessError('')
    try {
      const response = await fetch(`${api}?view=owner`, { cache: 'no-store' })
      const o = await response.json()
      if (response.ok && o?.ok) { setOwner(o); setVisitor(null); setAccess('owner'); return }
      setOwner(null); setItems([]); setInspect(null); setVisitor(null)
      if (response.status !== 401 && response.status !== 403) {
        setAccessError(`Owner view unavailable (HTTP ${response.status}): ${o?.error ?? 'Unexpected response'}`)
        setAccess('error'); return
      }
      const visitorResponse = await fetch(api, { cache: 'no-store' })
      const v = await visitorResponse.json()
      if (!visitorResponse.ok || !v?.ok || !Array.isArray(v.entries)) {
        setAccessError(`Exhibit unavailable (HTTP ${visitorResponse.status}): ${v?.error ?? 'Unexpected response'}`)
        setAccess('error'); return
      }
      setVisitor(v.entries)
      setAccess(response.status === 401 ? 'signin' : 'visitor')
    } catch {
      setOwner(null); setItems([]); setInspect(null); setVisitor(null)
      setAccessError('The ledger could not be loaded. Check your connection and retry.')
      setAccess('error')
    }
  }, [api])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (!owner) return
    const t = setTimeout(async () => {
      const r = await fetch(`${api}?catalog=1&scope=${scope}&q=${encodeURIComponent(q)}&limit=40`, { cache: 'no-store' }).then(x => x.json()).catch(() => null)
      setItems(r?.ok ? r.items : [])
    }, 200)
    return () => clearTimeout(t)
  }, [api, owner, scope, q])

  async function post(body: Record<string, unknown>) {
    const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json()).catch(e => ({ ok: false, error: String(e) }))
    setMsg(r.ok ? 'Saved.' : r.error ?? 'Refused.')
    await load()
    return r
  }
  const edit = (ops: unknown[]) => post({ op: 'edit', ops, base: owner?.sha ?? '' })

  const shell: React.CSSProperties = { minHeight: '100vh', background: '#1d2422', color: ink, font: '15px Georgia, serif', padding: 20, maxWidth: 760, margin: '0 auto' }
  if (access === 'error') return <div style={shell}><h1>Ledger unavailable</h1><p role="alert">{accessError}</p><button style={{ ...btn, minHeight: 44 }} onClick={load}>Retry</button></div>
  if (!owner && !visitor) return <div style={shell}>Opening the ledger…</div>
  if (!owner) return (
    <div style={shell}>
      <h1 style={{ fontSize: 22 }}>Exhibit</h1>
      {access === 'signin' ? <p>Private assets require the owner session. <a style={{ color: gold }} href={'/login?returnTo=' + encodeURIComponent('/worldsmith/' + room + '/ledger')}>Sign in to your account</a>.</p> : <p>You are viewing the shared exhibit. Private assets are available to the owner only.</p>}
      <button style={{ ...btn, minHeight: 44 }} onClick={load}>Retry access</button>
      {visitor!.length === 0 ? <p>Nothing is on show here yet.</p> : visitor!.map(e => <Preview key={e.ref} e={e} />)}
    </div>
  )
  const pins = owner.exhibit.pins
  const shared = pins.filter(p => p.shared)
  return (
    <div style={shell}>
      <h1 style={{ fontSize: 22 }}>Foundry ledger: {room}</h1>
      <p style={{ opacity: .8 }}>{owner.published ? `Published as revision ${owner.published.rev}.` : 'Not published yet.'} {owner.unpublished ? 'Changes are waiting to be published.' : ''}</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button style={btn} onClick={() => setAsVisitor(!asVisitor)}>{asVisitor ? 'Back to owner view' : 'Preview as visitor'}</button>
      </div>
      {asVisitor ? (owner.visitorPreview.length ? owner.visitorPreview.map(e => <Preview key={e.ref} e={e} />) : <p>A visitor would see nothing yet.</p>) : (
        <>
          <h2 style={{ fontSize: 17 }}>On show in this room</h2>
          {pins.length === 0 && <p>Nothing pinned. Add from the catalog below.</p>}
          {pins.map((p, i) => (
            <div key={p.ref} style={{ background: card, border: '1px solid #4a5650', borderRadius: 10, padding: 8, marginBottom: 6 }}>
              <div>{p.label ?? p.ref.slice(4, 40)} <small style={{ opacity: .6 }}>{p.shared ? 'shared with link viewers' : 'private'}</small></div>
              <button style={btn} onClick={() => edit([{ op: 'share', ref: p.ref, shared: !p.shared }])}>{p.shared ? 'Make private' : 'Share'}</button>{' '}
              <button style={btn} disabled={i === 0} onClick={() => edit([{ op: 'move', ref: p.ref, to: i - 1 }])}>Up</button>{' '}
              <button style={btn} disabled={i === pins.length - 1} onClick={() => edit([{ op: 'move', ref: p.ref, to: i + 1 }])}>Down</button>{' '}
              <button style={btn} onClick={() => edit([{ op: 'unpin', ref: p.ref }])}>Remove</button>
            </div>
          ))}
          <h2 style={{ fontSize: 17 }}>Publish</h2>
          <p>Anyone holding this room&apos;s link will see {shared.length} {shared.length === 1 ? 'item' : 'items'}: {shared.map(p => p.label ?? p.ref.slice(4, 30)).join(', ') || 'none'}.</p>
          <label><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} /> I confirm that audience.</label>{' '}
          <button style={btn} disabled={!sure} onClick={async () => { const r = await post({ op: 'publish', audience: 'link-viewers', sharedRefs: shared.map(p => p.ref) }); if (r.ok) setSure(false) }}>Publish</button>
          <h2 style={{ fontSize: 17 }}>Earlier published versions</h2>
          {owner.versions.length === 0 && <p>None yet.</p>}
          {owner.versions.map(v => (
            <div key={v.sha}>{v.at.slice(0, 16).replace('T', ' ')} {v.current ? '(live)' : <button style={btn} onClick={() => post({ op: 'rollback', sha: v.sha })}>Roll back to this</button>}</div>
          ))}
          <h2 style={{ fontSize: 17 }}>Catalog (only you see this)</h2>
          <form onSubmit={async e => { e.preventDefault(); if (importing) return; setImporting(true); try { const r = await post({ op: 'import-private-custody', receiptId: receiptId.trim() }); if (r.ok) { setQ(''); setMsg('Imported ' + r.count + ' private representations.'); } } finally { setImporting(false) } }}>
            <label>Import verified private Bible receipt <input value={receiptId} onChange={e => setReceiptId(e.target.value)} placeholder="Council custody receipt ID" required style={{ width: '100%', padding: 10 }} /></label>
            <button style={{ ...btn, minHeight: 44 }} disabled={importing || !receiptId.trim()}>{importing ? 'Verifying…' : 'Import privately'}</button>
          </form>
          {inspect && <section aria-label="Inspect asset" style={{ padding: 12, background: card }}><button style={{ ...btn, minHeight: 44 }} onClick={() => setInspect(null)}>Close</button><h3>{inspect.label}</h3>{inspect.preview?.type === 'image' && <img src={inspect.preview.url} alt={inspect.label} style={{ width: '100%', maxHeight: '60dvh', objectFit: 'contain' }} />}<p style={{ overflowWrap: 'anywhere' }}>{inspect.ref}</p></section>}
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search every asset kind" style={{ width: '60%', padding: 6 }} />{' '}
          <select value={scope} onChange={e => setScope(e.target.value)} style={{ padding: 6 }}>
            <option value="">This room, its environment, the Foundry</option><option value="room">This room</option><option value="environment">This environment</option><option value="foundry">The rest of the Foundry</option>
          </select>
          {items.map(i => (
            <div key={i.ref} style={{ padding: '6px 0', borderBottom: '1px solid #33403b' }}>
              {i.preview?.type === 'image' && <button onClick={() => setInspect(i)} style={{ ...btn, display: 'block', minHeight: 44, marginBottom: 6 }}><img src={i.preview.url} alt={i.label} style={{ width: 112, height: 80, objectFit: 'contain' }} /></button>}
              <b>{i.label}</b> <small>({i.kind}, {i.scope})</small>{' '}
              {i.pinned ? <small>pinned</small> : <button style={btn} onClick={() => edit([{ op: 'pin', ref: i.ref }])}>Pin</button>}
              <div style={{ fontSize: 12, opacity: .7 }}>
                {i.uses.length > 0 && <>builds from {i.uses.join(', ')}. </>}{i.usedBy.length > 0 && <>used by {i.usedBy.slice(0, 4).join(', ')}. </>}
                {i.inRooms.length > 0 && <>loaded in {i.inRooms.join(', ')}. </>}{i.pinnedIn.length > 0 && <>exhibited in {i.pinnedIn.join(', ')}.</>}
              </div>
            </div>
          ))}
        </>
      )}
      {msg && <p role="status" style={{ color: gold }}>{msg}</p>}
    </div>
  )
}
