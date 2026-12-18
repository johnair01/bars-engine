import { describe, expect, it } from 'vitest'
import { seedKeeperAssignment, seedKeeperStep, eligiblePlant, type SharedExhibit } from './seed-keeper-client'
import { readCommonsAccountContext, type CommonsContextDb } from './account-context'

const instances = [
  { id: 'root', slug: 'commons-village', name: 'Shared Commons', sourceInstanceId: null, portalAdventureId: 'shared-story' },
  { id: 'friend', slug: 'friendcraft', name: 'Friendcraft', sourceInstanceId: null, portalAdventureId: null },
  { id: 'ally', slug: 'allyship', name: 'Allyship', sourceInstanceId: null, portalAdventureId: null },
  { id: 'a-world', slug: 'a-world', name: 'A world', sourceInstanceId: 'root', portalAdventureId: 'a-story' },
  { id: 'b-world', slug: 'b-world', name: 'B world', sourceInstanceId: 'root', portalAdventureId: 'b-story' },
  { id: 'unrelated', slug: 'unrelated', name: 'Unrelated', sourceInstanceId: null, portalAdventureId: 'other-story' },
]
const members = [{ playerId: 'a', instanceId: 'friend', roleKey: 'member' }, { playerId: 'b', instanceId: 'ally', roleKey: 'member' },
  { playerId: 'a', instanceId: 'a-world', roleKey: 'owner' }, { playerId: 'b', instanceId: 'b-world', roleKey: 'owner' },
  { playerId: 'a', instanceId: 'b-world', roleKey: 'visitor' }, { playerId: 'a', instanceId: 'unrelated', roleKey: 'owner' }]
const campaigns = [{ id: 'live-campaign', slug: 'live', name: 'Live', instanceId: 'root', status: 'LIVE', suspendedAt: null },
  { id: 'draft-campaign', slug: 'draft', name: 'Draft', instanceId: 'root', status: 'DRAFT', suspendedAt: null },
  { id: 'suspended', slug: 'suspended', name: 'Suspended', instanceId: 'root', status: 'LIVE', suspendedAt: new Date() }]
const progress = [
  { playerId: 'a', adventureId: 'shared-story', currentNodeId: 'a-start', updatedAt: new Date(0), stateData: 'secret-a' },
  { playerId: 'b', adventureId: 'shared-story', currentNodeId: 'b-start', updatedAt: new Date(0), stateData: 'secret-b' },
  { playerId: 'a', adventureId: 'a-story', currentNodeId: 'a-personal', updatedAt: new Date(0), stateData: 'secret-a' },
  { playerId: 'b', adventureId: 'b-story', currentNodeId: 'b-personal', updatedAt: new Date(0), stateData: 'secret-b' },
  { playerId: 'a', adventureId: 'b-story', currentNodeId: 'stale-cross-instance-row', updatedAt: new Date(0), stateData: 'private' },
  { playerId: 'a', adventureId: 'other-story', currentNodeId: 'unrelated', updatedAt: new Date(0), stateData: 'private' },
]
function fixture(root = true, rootIsCopy = false) {
  const calls: { op: string; args: any }[] = []
  const capture = (op: string, args: any) => { calls.push({ op, args }) }
  const db = {
    instance: {
      findUnique: async (q: any) => { capture('root', q); return root ? { ...instances[0], sourceInstanceId: rootIsCopy ? 'another-root' : null } : null },
      findMany: async (q: any) => { capture('games', q); return instances.filter(i => q.where.slug.in.includes(i.slug)).map(i => ({...i,
        memberships: members.filter(m => m.instanceId === i.id && m.playerId === q.select.memberships.where.playerId) })) },
    },
    campaign: { findMany: async (q: any) => { capture('campaigns', q); return campaigns.filter(c => c.instanceId === q.where.instanceId && c.status === q.where.status && c.suspendedAt === q.where.suspendedAt).map(c => ({
      ...c, memberships: q.select.memberships.where.playerId === 'a' ? [{id:'membership-a'}] : [],
    })) } },
    instanceMembership: { findMany: async (q: any) => { capture('owners', q); return members.filter(m => m.playerId === q.where.playerId && m.roleKey === q.where.roleKey)
      .map(m => instances.find(i => i.id === m.instanceId)!).filter(i => i.sourceInstanceId === q.where.instance.sourceInstanceId)
      .map(i => ({instance:{id:i.id, slug:i.slug, name:i.name, portalAdventureId:i.portalAdventureId}})) } },
    playerAdventureProgress: { findMany: async (q:any) => { capture('progress', q); return progress.filter(p => p.playerId === q.where.playerId && q.where.adventureId.in.includes(p.adventureId)) } },
  } as unknown as CommonsContextDb
  return { db, calls }
}

describe('Commons native account projection', () => {
  it('shares actual campaign identity across two accounts without auto-enrolling them', async () => {
    const { db } = fixture()
    const a = await readCommonsAccountContext(db, 'a')
    const b = await readCommonsAccountContext(db, 'b')
    expect(a.source).toEqual(b.source)
    expect(a.campaigns).toEqual([{id:'live-campaign',slug:'live',name:'Live',enrolled:true}])
    expect(b.campaigns).toEqual([{id:'live-campaign',slug:'live',name:'Live',enrolled:false}])
    expect(a.sharedGames.map(g=>[g.instanceId,g.enrolled])).toEqual([['friend',true],['ally',false]])
    expect(b.sharedGames.map(g=>[g.instanceId,g.enrolled])).toEqual([['friend',false],['ally',true]])
  })
  it('isolates personal copies and native adventure progress, withholding stateData', async () => {
    const { db, calls } = fixture()
    const a = await readCommonsAccountContext(db,'a')
    const b = await readCommonsAccountContext(db,'b')
    expect(a.personalInstances.map(i=>i.id)).toEqual(['a-world'])
    expect(b.personalInstances.map(i=>i.id)).toEqual(['b-world'])
    expect(a.storyProgress.map(p=>p.currentNodeId)).toEqual(['a-start','a-personal'])
    expect(b.storyProgress.map(p=>p.currentNodeId)).toEqual(['b-start','b-personal'])
    expect(JSON.stringify(a)).not.toContain('secret-a')
    expect(JSON.stringify(a)).not.toContain('stale-cross-instance-row')
    expect(calls.filter(c=>c.op==='progress').map(c=>c.args.where.playerId)).toEqual(['a','b'])
    expect(await readCommonsAccountContext(db,'a')).toEqual(a)
  })
  it('reports missing or copied root rather than manufacturing an instance or progress', async () => {
    for (const f of [fixture(false), fixture(true,true)]) {
      const result = await readCommonsAccountContext(f.db, 'a')
      expect(result.source).toEqual({placeId:'commons-village',status:'unbound',instanceId:null})
      expect(result.campaigns).toEqual([])
      expect(result.personalInstances).toEqual([])
      expect(result.storyProgress).toEqual([])
      expect(f.calls.map(c=>c.op)).toEqual(['root','games'])
    }
  })
})


describe('Seed Keeper contextual UI projection',()=>{
  const row:SharedExhibit={questId:'native-assignment',title:'Plant something',status:'assigned',assignedAt:'2026-12-17T10:00:00Z',completedAt:null,completionKind:'seed-keeper'}
  it('uses only the singular server binding and never turns a dialogue step into completion',()=>{
    expect(seedKeeperAssignment([row])).toEqual(row)
    expect(seedKeeperAssignment([row,{...row,questId:'another'}])).toBeNull()
    expect(seedKeeperStep(2,2,row)).toBe(1)
    expect(seedKeeperStep(0,2,{...row,status:'completed'})).toBe(2)
    expect(seedKeeperStep(1,2,null)).toBe(1)
  })
  it('only offers a planted BAR from after assignment, and does not offer on completed encounters',()=>{
    const bar={kind:'stuck',stage:1,plantedAt:'2026-12-17T10:01:00Z'}
    expect(eligiblePlant(row,bar)).toBe(true)
    expect(eligiblePlant(row,{...bar,stage:0})).toBe(false)
    expect(eligiblePlant(row,{...bar,plantedAt:'2026-12-17T09:59:00Z'})).toBe(false)
    expect(eligiblePlant({...row,status:'completed'},bar)).toBe(false)
  })
})
