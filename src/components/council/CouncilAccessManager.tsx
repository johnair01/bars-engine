'use client'

import { useState } from 'react'
import type { CouncilOverview } from '@/lib/council/access'

/** @ui-bible global-user-ui-bible-v0-1 (the helper form: 44px targets, a label on every field, plain words, results read aloud) */
type Props = {
  initial: CouncilOverview
  actorRole: 'owner' | 'steward'
  origin: string
  /** Open campaigns this person may invite helpers to. */
  campaigns?: Array<{ id: string; name: string }>
}

export function CouncilAccessManager({ initial, actorRole, origin, campaigns = [] }: Props) {
  const [overview, setOverview] = useState(initial)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState(actorRole === 'owner' ? 'contributor' : 'observer')
  const [lanes, setLanes] = useState('')
  const [personalTickets, setPersonalTickets] = useState(false)
  const [helperName, setHelperName] = useState('')
  const [helperRole, setHelperRole] = useState('contributor')
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function post(body: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch('/api/council/access', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = (await res.json()) as { error?: string; overview?: CouncilOverview; inviteUrl?: string }
      if (!res.ok) {
        setError(data.error ?? 'The request failed.')
        return
      }
      if (data.overview) setOverview(data.overview)
      if (body.action === 'invite') {
        setEmail('')
        setNotice(`Invite created. Send this link to the invited address: ${data.inviteUrl ?? `${origin}/connect/council`}`)
      } else if (body.action === 'helperLink') {
        setHelperName('')
        setNotice(`Send this link to ${String(body.name)} yourself. It works once, for 14 days: ${data.inviteUrl}`)
      } else {
        setNotice('Access updated.')
      }
    } catch {
      setError('The request failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-8">
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-300 break-all">{notice}</p>}

      {campaigns.length > 0 && (
        <form
          className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void post({ action: 'helperLink', name: helperName, role: helperRole, campaignId })
          }}
        >
          <h2 className="font-semibold">Invite a helper to a campaign</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm text-zinc-300">
              <span>Who is it for?</span>
              <input
                type="text"
                required
                maxLength={80}
                value={helperName}
                onChange={(e) => setHelperName(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-white outline-none focus:border-purple-500"
              />
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              <span>Campaign</span>
              <select
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-white"
              >
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-sm text-zinc-300">
              <span>What they can do</span>
              <select
                value={helperRole}
                onChange={(e) => setHelperRole(e.target.value)}
                className="min-h-11 w-full rounded-lg border border-zinc-700 bg-black px-3 py-2 text-white"
              >
                <option value="contributor">Contributor: play and send feedback</option>
                <option value="observer">Observer: play and look</option>
              </select>
            </label>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded-lg bg-purple-600 px-4 py-2 font-semibold hover:bg-purple-500 disabled:opacity-50"
          >
            Make their link
          </button>
          <p className="text-xs text-zinc-400">One link joins them to the campaign and makes them a helper. Nothing is sent until you send it.</p>
        </form>
      )}

      <form
        className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void post({
            action: 'invite',
            email,
            role,
            lanes: lanes.split(',').map((v) => v.trim()).filter(Boolean),
            permissions: personalTickets ? ['personal_tickets'] : [],
          })
        }}
      >
        <h2 className="font-semibold">Invite by email, to the Council Board only</h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="invited@example.com"
            className="rounded-lg border border-zinc-700 bg-black px-3 py-2 text-white outline-none focus:border-purple-500"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-black px-3 py-2 text-white"
          >
            <option value="observer">Observer</option>
            <option value="contributor">Contributor</option>
            {actorRole === 'owner' && <option value="steward">Steward</option>}
          </select>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-purple-600 px-4 py-2 font-semibold hover:bg-purple-500 disabled:opacity-50"
          >
            Create invite
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={lanes}
            onChange={(e) => setLanes(e.target.value)}
            placeholder="Ticket lanes, e.g. claude, freebuff"
            className="rounded-lg border border-zinc-700 bg-black px-3 py-2 text-white outline-none focus:border-purple-500"
          />
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={personalTickets}
              onChange={(e) => setPersonalTickets(e.target.checked)}
            />
            Allow personal tickets
          </label>
        </div>
        <p className="text-xs text-zinc-400">
          The invite link carries a secret sent to this address. A verified Google or GitHub email also accepts the
          invite on sign-in.
        </p>
      </form>

      <section className="space-y-3">
        <h2 className="font-semibold">Members</h2>
        {overview.members.length === 0 && <p className="text-sm text-zinc-400">No members yet.</p>}
        {overview.members.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="text-sm">
              <div className="font-semibold">{m.name} <span className="text-zinc-400">({m.role})</span></div>
              <div className="text-zinc-400">{m.email ?? m.playerId}</div>
              <div className="text-xs text-zinc-500">
                Lanes: {m.lanes.length ? m.lanes.join(', ') : 'none'} · Personal tickets: {m.permissions.includes('personal_tickets') ? 'yes' : 'no'}
              </div>
              <div className="text-xs text-zinc-500">Status: {m.status}{m.revokedAt ? ` · revoked ${m.revokedAt.slice(0, 10)}` : ''}</div>
            </div>
            <div className="flex gap-2">
              {m.status === 'active' && (actorRole === 'owner' || m.role !== 'steward') && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void post({
                    action: 'updateMember',
                    id: m.id,
                    permissions: m.permissions.includes('personal_tickets') ? [] : ['personal_tickets'],
                  })}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                >
                  {m.permissions.includes('personal_tickets') ? 'Remove personal tickets' : 'Allow personal tickets'}
                </button>
              )}
              {m.status === 'active' && (actorRole === 'owner' || m.role !== 'steward') ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void post({ action: 'revokeMember', id: m.id })}
                  className="rounded-lg border border-red-800 px-3 py-1.5 text-sm text-red-300 hover:bg-red-950 disabled:opacity-50"
                >
                  Revoke
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">Invites</h2>
        {overview.invites.length === 0 && <p className="text-sm text-zinc-400">No invites yet.</p>}
        {overview.invites.map((inv) => (
          <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="text-sm">
              <div className="font-semibold">{inv.email} <span className="text-zinc-400">({inv.role})</span></div>
              <div className="text-xs text-zinc-500">
                Lanes: {inv.lanes.length ? inv.lanes.join(', ') : 'none'} · Personal tickets: {inv.permissions.includes('personal_tickets') ? 'yes' : 'no'}
              </div>
              <div className="text-xs text-zinc-500">
                {inv.status} · expires {inv.expiresAt.slice(0, 10)}
              </div>
            </div>
            {inv.status === 'pending' && (actorRole === 'owner' || inv.role !== 'steward') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void post({ action: 'revokeInvite', id: inv.id })}
                className="rounded-lg border border-red-800 px-3 py-1.5 text-sm text-red-300 hover:bg-red-950 disabled:opacity-50"
              >
                Revoke
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  )
}
