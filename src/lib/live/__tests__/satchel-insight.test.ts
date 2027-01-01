import { createHash } from 'node:crypto'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET as readSatchel } from '@/app/api/creations/owned-bars/route'
import { GET as invites, POST } from '@/app/api/creations/insight-grants/route'
import { satchelPermission } from '@/lib/live/satchel-permission'
import { satchelCard } from '@/lib/live/satchel-insight'

const { session, grant, bar, player } = vi.hoisted(() => ({
  session: vi.fn(),
  grant: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), upsert: vi.fn() },
  bar: { findMany: vi.fn(), findFirst: vi.fn() }, player: { findUnique: vi.fn() },
}))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: session }))
vi.mock('@/lib/db', () => ({ db: { satchelInsightGrant: grant, customBar: bar, player } }))

const creatorId = 'test-admin', recipientId = 'cmq44arty0004cw1nd4vg9rme', barId = 'cmy35xo8z0s8i9o99w5ngrn1t'
const original = { creatorId, id: barId, title: 'Test title', description: 'Test only', type: 'insight', inputs: '[]',
  seedMetabolization: null, createdAt: new Date(0), assets: [] }
const revision = satchelCard(original).revision
const key = { barId, creatorId, recipientId, revision }
const origin = 'https://local.test'
const request = (body: object, from = origin) => POST(new Request(origin + '/api/creations/insight-grants', {
  method: 'POST', headers: { origin: from }, body: JSON.stringify({ scope: 'satchel-read', ...body }),
}))
const eligible = { creatorId, status: 'active', visibility: 'private', archivedAt: null,
  mergedIntoId: null, isSystem: false, claimedById: null, gardenId: null }
beforeEach(() => {
  vi.resetAllMocks()
  session.mockResolvedValue({ id: creatorId })
  bar.findFirst.mockImplementation(({where}) => where.creatorId === creatorId ? original : null)
  bar.findMany.mockResolvedValue([])
  player.findUnique.mockResolvedValue({ id: recipientId })
})
describe('private BAR satchel permission', () => {
  it('creates only an owner-authorized, recipient-bound, revision-pinned permission', async () => {
    grant.upsert.mockResolvedValue({ id: 'receipt', includePrivatePhotos: false })
    expect(await satchelPermission(creatorId, { ...key, scope: 'satchel-read', action: 'grant' })).toEqual({ ok: true, id: 'receipt', includePrivatePhotos: false, accepted: false })
    expect(bar.findFirst.mock.calls[0][0].where).toEqual({ id: barId, ...eligible })
    expect(grant.upsert.mock.calls[0][0].create).toEqual({ ...key, includePrivatePhotos: false })
    expect(grant.upsert.mock.calls[0][0].update).toEqual({})
  })
  // Observed native writer tags, sampled as otherwise eligible sources; never a production allowlist.
  it.each(['insight', 'quest', 'vibe', 'story', 'bar', 'promise_move', 'event_invite', 'charge_capture', 'appreciation', 'campaign_kernel', 'claim', 'doc', 'image', 'move', 'outer_news', 'select', 'self_report', 'text', 'textarea', 'tutorial'])('grants and accepts the exact %s source read-only, without changing type or owner', async (type) => {
    const source = { ...original, type }
    const revision = satchelCard(source).revision
    bar.findFirst.mockResolvedValue(source)
    grant.upsert.mockResolvedValue({ id: 'receipt', includePrivatePhotos: false })
    expect(await satchelPermission(creatorId, { ...key, revision, scope: 'satchel-read', action: 'grant' })).toMatchObject({ok:true})
    expect(bar.findFirst.mock.calls[0][0].where).toEqual({ id: barId, ...eligible })
    expect(grant.upsert.mock.calls[0][0].create).toEqual({ ...key, revision, includePrivatePhotos: false })
    session.mockResolvedValue({id:recipientId})
    grant.findFirst.mockResolvedValue({ creatorId, revision, bar: source })
    grant.updateMany.mockResolvedValue({count:1})
    expect((await request({action:'accept', id:'receipt'})).status).toBe(200)
    grant.findMany.mockResolvedValue([{ creatorId, revision, bar: source }])
    expect((await (await readSatchel()).json()).bars).toEqual([{ ...satchelCard(source), custody:'satchel-read' }])
    expect(await satchelPermission(creatorId, { ...key, revision, scope:'plant', action:'grant' })).toMatchObject({status:400})
  })
  it('honors an existing insight grant without reauthorization, but never after a type change', async () => {
    const priorRevision = createHash('sha256').update(JSON.stringify([
      original.id, original.title, original.description, original.createdAt.toISOString(),
      original.seedMetabolization, original.inputs, original.assets,
    ])).digest('hex')
    expect(revision).toBe(priorRevision)
    session.mockResolvedValue({id:recipientId})
    grant.findMany.mockResolvedValue([{ creatorId, revision:priorRevision, bar:original },
      { creatorId, revision:priorRevision, bar:{...original, type:'quest'} }])
    expect((await (await readSatchel()).json()).bars).toEqual([{...satchelCard(original),custody:'satchel-read'}])
    grant.findFirst.mockResolvedValue({creatorId,revision:priorRevision,bar:{...original,type:'quest'}})
    expect((await request({action:'accept',id:'receipt'})).status).toBe(409)
    expect(grant.updateMany).not.toHaveBeenCalled()
  })
  it('keeps non-type eligibility and type revision fences intact for quests', async () => {
    expect(satchelCard({...original, type:'quest'}).revision).not.toBe(revision)
    for (const disallowed of [{visibility:'public'}, {visibility:'campaign'}, {status:'draft'},
      {archivedAt:new Date(1)}, {mergedIntoId:'merged'}, {isSystem:true}, {claimedById:'other'},
      {gardenId:'personal:'+creatorId}, {creatorId:'other'}]) {
      const source = {...original, ...eligible, type:'quest', ...disallowed}
      bar.findFirst.mockImplementationOnce(({where}) => Object.entries(where).every(([k,v]) => Reflect.get(source,k) === v) ? source : null)
      expect(await satchelPermission(creatorId, { ...key, scope:'satchel-read', action:'preview' })).toMatchObject({status:409})
    }
    expect(grant.upsert).not.toHaveBeenCalled()
  })
  it('refuses cross-origin, unsigned, wrong principal and stale grants', async () => {
    const create = { ...key, action: 'grant' }
    expect((await request(create, 'https://other.test')).status).toBe(403)
    session.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'wrong-owner' })
    expect((await request(create)).status).toBe(401)
    expect((await request(create)).status).toBe(403)
    expect(await satchelPermission('wrong-owner', { ...create, scope:'satchel-read' })).toMatchObject({status:409})
    expect(await satchelPermission(creatorId, { ...create, scope:'satchel-read', revision:'a'.repeat(64) })).toMatchObject({status:409})
    expect(grant.upsert).not.toHaveBeenCalled()
  })
  it('exposes no private body in invitations and binds acceptance to authenticated recipient', async () => {
    session.mockResolvedValue({ id: recipientId })
    grant.findMany.mockResolvedValue([])
    await invites()
    expect(grant.findMany.mock.calls[0][0].select).toEqual({ id: true, createdAt: true, includePrivatePhotos: true })
    grant.findFirst.mockResolvedValue({ creatorId, revision, bar: original })
    grant.updateMany.mockResolvedValue({ count: 1 })
    expect((await request({ action: 'accept', id: 'receipt', recipientId: 'forged' })).status).toBe(200)
    expect(grant.updateMany.mock.calls[0][0].where).toEqual({ id: 'receipt', creatorId, includePrivatePhotos: false, recipientId, acceptedAt: null,
      revokedAt: null, revision, bar: eligible })
  })
  it('does not accept a missing, stale or revoked invitation', async () => {
    session.mockResolvedValue({ id: recipientId })
    grant.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ creatorId, revision, bar: { ...original, title: 'edited' } })
    for (let i=0;i<2;i++) expect((await request({ action: 'accept', id: 'receipt' })).status).toBe(409)
    expect(grant.updateMany).not.toHaveBeenCalled()
  })
  it('projects exactly the active accepted original and drops edited content', async () => {
    session.mockResolvedValue({ id: recipientId })
    grant.findMany.mockResolvedValue([{ creatorId:'wrong', bar:original, revision }, { creatorId, bar: original, revision }, { creatorId, bar: { ...original, inputs: '[1]' }, revision }, { creatorId, bar: { ...original, type:'quest' }, revision }])
    const response = await readSatchel()
    expect(grant.findMany.mock.calls[0][0].where).toMatchObject({ recipientId, acceptedAt: { not: null }, revokedAt: null, bar: { status: 'active', visibility: 'private' } })
    expect((await response.json()).bars).toEqual([{ ...satchelCard(original), custody: 'satchel-read' }])
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  })
  it('limits withdrawal to issuer or recipient and never revives a revoked grant', async () => {
    session.mockResolvedValueOnce({ id: 'other' })
    grant.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 })
    expect((await request({ action: 'revoke', id: 'receipt' })).status).toBe(404)
    expect(grant.updateMany.mock.calls[0][0].where.OR).toEqual([{creatorId:'other'},{recipientId:'other'}])
    expect((await request({ action: 'revoke', id: 'receipt' })).status).toBe(200)
    grant.upsert.mockResolvedValue({ id: 'receipt', revokedAt: new Date() })
    expect(await satchelPermission(creatorId, { ...key, scope:'satchel-read', action:'grant' })).toMatchObject({status:409})
  })
})

it('permits only an exact private image on the accepted revision and rejects changes or revocation', async () => {
  const { grantedPhotoOwner } = await import('@/lib/live/satchel-permission')
  const id = 'photo-' + 'a'.repeat(64)
  const photo = { id, url: '/api/assets/private-photo?id=' + id, mimeType: 'image/jpeg' }
  const withPhoto = { ...original, assets: [photo, { id: 'other', url: 'https://untrusted.test/x', mimeType: 'image/jpeg' }] }
  const active = { creatorId, includePrivatePhotos: true, bar: withPhoto, revision: satchelCard(withPhoto).revision }
  grant.findMany.mockResolvedValue([active])
  session.mockResolvedValue({id:recipientId})
  expect((await (await readSatchel()).json()).bars[0].media).toEqual([photo])
  expect(await grantedPhotoOwner(recipientId, id)).toBe(creatorId)
  expect(grant.findMany.mock.calls[1][0].where).toMatchObject({
    recipientId, revokedAt: null, acceptedAt: { not: null }, bar: { status:'active', visibility:'private',
      assets: { some: { id, type: 'bar_attachment' } } },
  })
  expect(await grantedPhotoOwner(recipientId, 'photo-' + 'b'.repeat(64))).toBeNull()
  grant.findMany.mockResolvedValueOnce([{ ...active, includePrivatePhotos: false }])
  expect(await grantedPhotoOwner(recipientId, id)).toBeNull()
  grant.findMany.mockResolvedValueOnce([{ ...active, revision }]).mockResolvedValueOnce([])
  expect(await grantedPhotoOwner(recipientId, id)).toBeNull()
  expect(await grantedPhotoOwner(recipientId, id)).toBeNull()
})

it('requires affirmative photo scope in both grant and acceptance, even with an existing card grant', async () => {
  grant.upsert.mockResolvedValue({ id: 'receipt', includePrivatePhotos: false })
  const create = { ...key, action: 'grant', includePrivatePhotos: true }
  expect(await satchelPermission(creatorId, { ...create, scope:'satchel-read' })).toMatchObject({status:409})
  grant.upsert.mockResolvedValue({ id: 'receipt', includePrivatePhotos: true })
  expect(await satchelPermission(creatorId, { ...create, scope:'satchel-read' })).toMatchObject({ok:true})
  expect(grant.upsert.mock.calls[1][0].create.includePrivatePhotos).toBe(true)
  session.mockResolvedValue({ id: recipientId })
  grant.findFirst.mockImplementation(({where}) => where.includePrivatePhotos === true ? { creatorId, revision, bar:original } : null)
  grant.updateMany.mockResolvedValue({ count:1 })
  const accept = { action:'accept', id:'receipt' }
  expect((await request(accept)).status).toBe(409)
  expect((await request({ ...accept, includePrivatePhotos:true })).status).toBe(200)
  expect(grant.updateMany.mock.calls[0][0].where.includePrivatePhotos).toBe(true)
})
