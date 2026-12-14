import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import Picker from './Picker'

export default async function DrivePage() {
  const player = await getCurrentPlayer()
  if (!player) return <a href="/login">Sign in to connect Drive</a>
  const where = { creatorId: player.id }
  const bars = await db.customBar.findMany({ where, select: { id: true, title: true }, orderBy: { title: 'asc' } })
  const grant = await db.playerDriveGrant.findUnique({ where: { playerId: player.id }, select: { revokedAt: true } })
  const assets = await db.asset.findMany({
    where: { ownerId: player.id, type: 'player_drive_png' },
    select: { id: true, customBar: { select: { title: true } } }, orderBy: { createdAt: 'desc' },
  })
  return <main className="mx-auto max-w-xl p-6 space-y-5">
    <h1 className="text-2xl">Your Drive · Private originals</h1>
    <a className="underline" href="/live/deterministic-pixel-001/index.html?cam=V-07">Capture V-07</a>
    <p>Choose an existing BAR. In Google Picker, select a PNG or upload the downloaded original to your Drive.</p>
    {grant && !grant.revokedAt ? <>
      <Picker bars={bars} />
      {assets.map(a => <section key={a.id}>
        <strong>{a.customBar?.title}</strong> · {a.id.slice(-6)}
        <div>Open with {['courtyard','workshop'].map(place =>
          <a className="underline mr-4" key={place} href={'/worldsmith/worldsmith-proof-' + place + '?asset=' + encodeURIComponent(a.id)}>{place}</a>)}</div>
      </section>)}
    </> : <a className="block underline" href="/api/player-drive/authorize">Connect Google Drive</a>}
  </main>
}
