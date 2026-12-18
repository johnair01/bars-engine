import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { captureBar, plantBar } from '../wa/guide'
import { signJwt } from '../wa/jwt'
import { SEED_KEEPER_PROOF } from './seed-keeper-proof'

// Actual cookie-path handler, with only Next's ambient cookie store supplied
// by the test (no HTTP browser login is claimed).
const session = vi.hoisted(() => ({ playerId: '' }))
vi.mock('next/headers', async (original) => ({
  ...await original<typeof import('next/headers')>(),
  cookies: async () => ({ get: (name: string) => name === 'bars_player_id' && session.playerId ? { value: session.playerId } : undefined }),
}))
import { readCommonsAccountContext } from './account-context'
import { newTestAccount } from '../wa/test-accounts'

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
    const accounts = ids.map(() => newTestAccount())
    const accountIds = ids.map(id => id+'-account')
    const inviteIds = ids.map(id => id+'-invite')
    const worlds = ['root','friend','ally','a-world','b-world'].map(x => tag+'-'+x)
    const adventures = ['shared','a-story','b-story'].map(x => tag+'-'+x)
    const campaignIds = ['live','draft','suspended'].map(x=>tag+'-'+x)
    const questId = tag+'-seed-keeper'
    const originalSecret = process.env.WA_ROOM_TOKEN_SECRET
    try {
      if (await a.instance.count({where:{slug:{in:['commons-village','friendcraft','allyship']}}})) {
        throw new Error('Fixture requires absent Commons and game slugs')
      }
      await a.account.createMany({data:accounts.map((account,i)=>({id:accountIds[i],email:account.email}))})
      await a.invite.createMany({data:accounts.map((account,i)=>({id:inviteIds[i],token:account.inviteToken}))})
      await a.player.createMany({data:ids.map((id,i)=>({
        id,accountId:accountIds[i],name:accounts[i].name,contactType:'email',contactValue:accounts[i].email,inviteId:inviteIds[i],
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
      const playerA=await a.player.findFirstOrThrow({where:{accountId:accountIds[0]},select:{id:true}})
      const playerB=await b.player.findFirstOrThrow({where:{accountId:accountIds[1]},select:{id:true}})
      expect([playerA.id,playerB.id]).toEqual(ids)
      const one=await readCommonsAccountContext(a,playerA.id)
      const two=await readCommonsAccountContext(b,playerB.id)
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

      // Native guide action and the real shared route, with a fixture-only
      // system quest binding. Positive reward verifies one mint, not just a no-op.
      await a.customBar.create({data:{
        id:questId, creatorId:ids[0], title:'Plant something in the Commons',
        description:'Fixture-only Seed Keeper proof', type:'quest', isSystem:true,
        questSource:'commons_exhibit', successCondition:SEED_KEEPER_PROOF, reward:1,
      }})
      await a.playerQuest.createMany({data:ids.map(playerId=>({playerId,questId}))})
      const capture=await captureBar(a,ids[0],'Synthetic test seed, no real personal content')
      if (!capture.ok) throw Error(capture.error)
      const barId=capture.barId
      const { POST, GET }=await import('@/app/api/commons/shared-exhibit/route')
      const secret=randomUUID()
      process.env.WA_ROOM_TOKEN_SECRET=secret
      const jwt=(id:string)=>signJwt({sub:id,exp:Math.floor(Date.now()/1000)+120},secret)
      const routeUrl='http://localhost/api/commons/shared-exhibit'
      const request=(token?:string, id=questId)=>new Request(routeUrl,{method:'POST',
        headers:{'content-type':'application/json',origin:'http://localhost',...(token?{'x-wa-token':token}:{})},
        body:JSON.stringify({questId:id,barId,playerId:ids[1]})})
      expect((await POST(request('bad-token'))).status).toBe(401)
      expect((await POST(request(jwt(ids[0]),'unassigned'))).status).toBe(403)
      expect((await POST(request(jwt(ids[0])))).status).toBe(422) // not planted
      expect((await plantBar(a,ids[0],barId,'hours')).ok).toBe(true)
      const { completeQuestForPlayer }=await import('@/actions/quest-engine')
      expect(await completeQuestForPlayer(ids[0],questId,{barId},undefined,{skipRevalidate:true})).toEqual({error:'Use the authenticated Commons exhibit channel.'})
      expect((await POST(request(jwt(ids[1])))).status).toBe(422) // not owns proof
      session.playerId=ids[0]
      const outcomes=await Promise.all([POST(request(jwt(ids[0]))),POST(request())])
      expect(outcomes.map(r=>r.status)).toEqual([200,200])
      const receipts=await Promise.all(outcomes.map(r=>r.json()))
      expect(receipts.map(r=>r.duplicate).sort()).toEqual([false,true])
      expect(receipts.map(r=>r.reward).sort()).toEqual([0,1])
      const saved=await b.playerQuest.findUniqueOrThrow({where:{playerId_questId:{playerId:ids[0],questId}}})
      expect(saved.status).toBe('completed')
      expect(JSON.parse(saved.inputs!)).toEqual({barId})
      expect((await POST(request(jwt(ids[0])))).status).toBe(200)
      expect((await b.playerQuest.findUniqueOrThrow({where:{playerId_questId:{playerId:ids[0],questId}}})).completedAt).toEqual(saved.completedAt)
      expect(await b.vibulon.count({where:{ownerId:ids[0],originId:questId}})).toBe(1)
      expect(await b.vibulonEvent.count({where:{playerId:ids[0],questId}})).toBe(1)
      expect(await b.vibulonMark.count({where:{playerId:ids[0],originId:questId}})).toBe(1)
      const cookieRead=await (await GET(new Request(routeUrl))).json()
      const tokenRead=await (await GET(new Request(routeUrl,{headers:{'x-wa-token':jwt(ids[0])}}))).json()
      expect(cookieRead.exhibits).toEqual(tokenRead.exhibits)
      expect(cookieRead.exhibits[0].status).toBe('completed')
      expect(cookieRead.exhibits[0].completionKind).toBe('seed-keeper')
      const otherRead=await (await GET(new Request(routeUrl,{headers:{'x-wa-token':jwt(ids[1])}}))).json()
      expect(otherRead.exhibits[0].status).toBe('assigned')
      expect(JSON.stringify(otherRead)).not.toContain(barId)
      expect(await b.vibulon.count({where:{ownerId:ids[1],originId:questId}})).toBe(0)
    } finally {
      // Fixture-specific cleanup; never delete by shared slug.
      session.playerId=''
      if (originalSecret === undefined) delete process.env.WA_ROOM_TOKEN_SECRET
      else process.env.WA_ROOM_TOKEN_SECRET=originalSecret
      await a.vibulonMark.deleteMany({where:{playerId:{in:ids},originId:questId}})
      await a.vibulon.deleteMany({where:{ownerId:{in:ids},originId:questId}})
      await a.vibulonEvent.deleteMany({where:{playerId:{in:ids},questId}})
      await a.playerQuest.deleteMany({where:{playerId:{in:ids},questId}})
      await a.customBar.deleteMany({where:{creatorId:{in:ids}}})
      await a.playerAdventureProgress.deleteMany({where:{playerId:{in:ids}}})
      await a.campaignMembership.deleteMany({where:{playerId:{in:ids}}})
      await a.campaign.deleteMany({where:{id:{in:campaignIds}}})
      await a.instanceMembership.deleteMany({where:{playerId:{in:ids}}})
      await a.instance.deleteMany({where:{id:{in:worlds}}})
      await a.adventure.deleteMany({where:{id:{in:adventures}}})
      await a.player.deleteMany({where:{id:{in:ids}}})
      await a.invite.deleteMany({where:{id:{in:inviteIds}}})
      await a.account.deleteMany({where:{id:{in:accountIds}}})
      expect(await a.account.count({where:{id:{in:accountIds}}})).toBe(0)
      expect(await a.player.count({where:{id:{in:ids}}})).toBe(0)
      await Promise.all([a.$disconnect(),b.$disconnect()])
    }
  }, 30_000)
})
