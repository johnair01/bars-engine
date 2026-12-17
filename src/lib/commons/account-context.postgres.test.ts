import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readCommonsAccountContext } from './account-context'

// Run only in a specifically opted-in, empty disposable runner-local database.
describe.skipIf(process.env.BARS_COMMONS_DB_TEST !== '1')('Commons account inheritance on PostgreSQL', () => {
  it('reads the same campaigns and different persisted story positions across independent clients', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['postgresql:', 'postgres:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/ci') {
      throw new Error('Requires a disposable local ci database')
    }
    const { PrismaClient } = await import('@prisma/client')
    const a = new PrismaClient(), b = new PrismaClient()
    const tag = randomUUID()
    const ids = ['a','b'].map(x => tag+'-'+x)
    const worlds = ['root','friend','ally','a-world','b-world'].map(x => tag+'-'+x)
    const adventures = ['shared','a-story','b-story'].map(x => tag+'-'+x)
    const campaignIds = ['live','draft','suspended'].map(x=>tag+'-'+x)
    try {
      if (await a.instance.count({where:{slug:{in:['commons-village','friendcraft','allyship']}}})) {
        throw new Error('Fixture requires absent Commons and game slugs')
      }
      await a.invite.create({data:{id:tag,token:tag}})
      await a.player.createMany({data:ids.map(id=>({
        id,name:'Synthetic Commons player',contactType:'email',contactValue:id+'@example.invalid',inviteId:tag,
      }))})
      await a.adventure.createMany({data:adventures.map(id=>({id,slug:id,title:'Synthetic story'}))})
      await a.instance.createMany({data:[
        {id:worlds[0],slug:'commons-village',name:'Shared Commons',domainType:'relational',portalAdventureId:adventures[0]},
        {id:worlds[1],slug:'friendcraft',name:'Friendcraft',domainType:'relational'},
        {id:worlds[2],slug:'allyship',name:'Allyship',domainType:'relational'},
        {id:worlds[3],slug:worlds[3],name:'A Commons',domainType:'relational',sourceInstanceId:worlds[0],portalAdventureId:adventures[1]},
        {id:worlds[4],slug:worlds[4],name:'B Commons',domainType:'relational',sourceInstanceId:worlds[0],portalAdventureId:adventures[2]},
      ]})
      await a.instanceMembership.createMany({data:[
        {playerId:ids[0],instanceId:worlds[1],roleKey:'member'},
        {playerId:ids[1],instanceId:worlds[2],roleKey:'member'},
        {playerId:ids[0],instanceId:worlds[3],roleKey:'owner'},
        {playerId:ids[1],instanceId:worlds[4],roleKey:'owner'},
        {playerId:ids[0],instanceId:worlds[4],roleKey:'visitor'},
      ]})
      await a.campaign.createMany({data:campaignIds.map((id,i)=>({
        id,slug:id,name:'Synthetic campaign '+i,instanceId:worlds[0],createdById:ids[0],
        status:i===1?'DRAFT':'LIVE',suspendedAt:i===2?new Date():null,
      }))})
      await a.campaignMembership.create({data:{playerId:ids[0],campaignId:campaignIds[0],role:'MEMBER'}})
      await a.playerAdventureProgress.createMany({data:[
        {playerId:ids[0],adventureId:adventures[0],currentNodeId:'a-shared',stateData:'private-a'},
        {playerId:ids[1],adventureId:adventures[0],currentNodeId:'b-shared',stateData:'private-b'},
        {playerId:ids[0],adventureId:adventures[1],currentNodeId:'a-personal',stateData:'private-a'},
        {playerId:ids[1],adventureId:adventures[2],currentNodeId:'b-personal',stateData:'private-b'},
        {playerId:ids[0],adventureId:adventures[2],currentNodeId:'stale-cross-copy',stateData:'private-a'},
      ]})
      const one=await readCommonsAccountContext(a,ids[0])
      const two=await readCommonsAccountContext(b,ids[1])
      expect(one.source.instanceId).toBe(worlds[0])
      expect(two.source).toEqual(one.source)
      expect(one.campaigns.map(c=>[c.id,c.enrolled])).toEqual([[campaignIds[0],true]])
      expect(two.campaigns.map(c=>[c.id,c.enrolled])).toEqual([[campaignIds[0],false]])
      expect(one.sharedGames.map(g=>[g.instanceId,g.enrolled])).toEqual([[worlds[1],true],[worlds[2],false]])
      expect(two.sharedGames.map(g=>[g.instanceId,g.enrolled])).toEqual([[worlds[1],false],[worlds[2],true]])
      expect(one.personalInstances.map(i=>i.id)).toEqual([worlds[3]])
      expect(two.personalInstances.map(i=>i.id)).toEqual([worlds[4]])
      expect(one.storyProgress.map(p=>p.currentNodeId).sort()).toEqual(['a-personal','a-shared'])
      expect(two.storyProgress.map(p=>p.currentNodeId).sort()).toEqual(['b-personal','b-shared'])
      expect(JSON.stringify(one)).not.toContain('private-a')
      expect(JSON.stringify(one)).not.toContain('stale-cross-copy')
      await a.playerAdventureProgress.update({where:{playerId_adventureId:{playerId:ids[0],adventureId:adventures[1]}},data:{currentNodeId:'a-next'}})
      expect((await readCommonsAccountContext(b,ids[0])).storyProgress.map(p=>p.currentNodeId).sort()).toEqual(['a-next','a-shared'])
      expect(await readCommonsAccountContext(a,ids[1])).toEqual(two)
      expect(await a.campaignMembership.count({where:{campaignId:campaignIds[0]}})).toBe(1)
      expect(await a.playerAdventureProgress.count({where:{playerId:{in:ids}}})).toBe(5)
    } finally {
      // Fixture-specific cleanup; never delete by shared slug.
      await a.playerAdventureProgress.deleteMany({where:{playerId:{in:ids}}})
      await a.campaignMembership.deleteMany({where:{playerId:{in:ids}}})
      await a.campaign.deleteMany({where:{id:{in:campaignIds}}})
      await a.instanceMembership.deleteMany({where:{playerId:{in:ids}}})
      await a.instance.deleteMany({where:{id:{in:worlds}}})
      await a.adventure.deleteMany({where:{id:{in:adventures}}})
      await a.player.deleteMany({where:{id:{in:ids}}})
      await a.invite.deleteMany({where:{id:tag}})
      await Promise.all([a.$disconnect(),b.$disconnect()])
    }
  }, 30_000)
})
