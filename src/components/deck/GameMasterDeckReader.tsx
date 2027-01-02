'use client'
import { useState } from 'react'
import Link from 'next/link'
import { AllyshipCard } from './AllyshipCard'
import { GM_CARDS, preparePartyAgreement } from '@/lib/allyship-deck/gm-cards'

export function GameMasterDeckReader() {
  const [selected, setSelected] = useState<string | null>(null)
  const [milestone, setMilestone] = useState('Living Timber — qualify the botanical library')
  const [participants, setParticipants] = useState('Seed Keeper\nTea Keeper')
  const [agreement, setAgreement] = useState<ReturnType<typeof preparePartyAgreement>>(null)
  const card = GM_CARDS.find(c => c.id === selected)
  return <main className="mx-auto max-w-3xl space-y-5 p-4 text-white">
    <Link href="/deck">← Player Edition</Link>
    <h1 className="text-2xl font-bold">Game Master Allyship Deck</h1>
    <p>Candidate edition. Consult a move to cultivate the conditions for play. Cards do not grant execution authority.</p>
    <nav className="flex flex-wrap gap-3">
      <button className="rounded border p-3" onClick={() => { setSelected(GM_CARDS[Math.floor(Math.random()*GM_CARDS.length)].id); setAgreement(null) }}>Draw</button>
      <button className="rounded border p-3" onClick={() => { setSelected(null); setAgreement(null) }}>Browse</button>
      <button className="rounded border p-3" onClick={() => { setSelected(GM_CARDS[0].id); setAgreement(null) }}>Consult: coordinate contributors</button>
    </nav>
    {card ? <section className="space-y-4">
      <div className="mx-auto max-w-sm"><AllyshipCard card={card} variant="full" subject="campaign" /></div>
      <h2 className="text-xl">Prepare a party agreement</h2>
      <label className="block">Shared milestone<input className="block w-full rounded border bg-transparent p-2" value={milestone} onChange={e=>{setMilestone(e.target.value);setAgreement(null)}} /></label>
      <label className="block">Invited participants (one per line)<textarea className="block w-full rounded border bg-transparent p-2" value={participants} onChange={e=>{setParticipants(e.target.value);setAgreement(null)}} /></label>
      <button className="rounded border p-3" onClick={()=>setAgreement(preparePartyAgreement(milestone,participants.split('\n')))}>Prepare proposal</button>
      {agreement ? <><p>Proposal only — acceptance, capacity and independent execution unverified.</p><pre className="whitespace-pre-wrap break-words">{JSON.stringify(agreement,null,2)}</pre></> : <p>Enter a milestone and at least two distinct participants.</p>}
    </section> : <div className="grid grid-cols-2 gap-3">{GM_CARDS.map(c=><AllyshipCard key={c.id} card={c} subject="campaign" onClick={()=>setSelected(c.id)} />)}</div>}
  </main>
}
