/** Real disposable PostgreSQL regression: frontier ranks without retrieving the ticket's entire history. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Prisma, PrismaClient } from '@prisma/client'
vi.mock('server-only', () => ({}))
const url = process.env.GRAPH_TEST_DATABASE_URL
const local = !!url && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname)

describe.skipIf(!local)('frontier selective retrieval on PostgreSQL', () => {
  const prefix = `frontier-${Date.now().toString(36)}`
  const ids = Array.from({length: 300}, (_, i) => `${prefix}-${String(i).padStart(3, '0')}`)
  const goal = `${prefix}-goal`
  let db: PrismaClient
  beforeAll(async () => {
    process.env.DATABASE_URL = url
    db = new PrismaClient({datasources:{db:{url}}})
    // Large history in every ticket. None of that history is needed to choose the frontier.
    for (let i=0; i<ids.length; i+=30) {
      await db.workTicket.createMany({data: ids.slice(i,i+30).map((id,j) => {
        const n=i+j
        const basis = { history: 'x'.repeat(24000), ...(n===0?{contract:{milestone:'  Contract name  '}}:n===1?{milestone:'Top level'}:n===2?{contract:{milestone:7}, milestone:'Ignored'}:n===3?{contract:{milestone:'  '},milestone:'Ignored'}:{}) }
        return {id,sourceKey:id,title:`Ticket ${n}`,state:'ready',lane:'claude',lanes:['claude'],basis,brief: n<4?'milestone: `Legacy name`':'No milestone'}
      })})
      await db.boardEdge.createMany({data:ids.slice(i,i+30).map(id=>({board:'council',fromNode:`ticket:${id}`,toNode:`goal:${goal}`,kind:'serves',source:'frontier-test'}))})
    }
  },30000)
  afterAll(async()=>{
    if (!db) return
    await db.boardEdge.deleteMany({where:{fromNode:{startsWith:`ticket:${prefix}`}}})
    await db.workTicket.deleteMany({where:{id:{startsWith:prefix}}})
    await db.$disconnect()
  })
  it('preserves ranking, legacy milestone semantics, and a bounded result despite >5 MB stored history',async()=>{
    const sizes=await db.$queryRaw<{full:bigint;ranked:bigint}[]>`
      SELECT sum(octet_length(basis::text)+octet_length(brief)) AS full,
             sum(octet_length(id)+octet_length(title)+octet_length(state)) AS ranked
      FROM work_tickets WHERE id IN (${Prisma.join(ids)})`
    expect(Number(sizes[0].full)).toBeGreaterThan(5_000_000)
    expect(Number(sizes[0].ranked)).toBeLessThan(50_000)
    const { goalFrontier } = await import('../edges-db')
    const f=await goalFrontier(goal,5,db)
    expect(f.served).toBe(300)
    expect(f.frontier.map(x=>x.node)).toEqual(ids.slice(0,5).map(id=>`ticket:${id}`))
    expect(f.frontier.map(x=>x.milestone)).toEqual(['Contract name','Top level','Legacy name','Legacy name',undefined])
    expect(f.milestones?.find(m=>m.milestone==='Legacy name')?.tickets).toEqual(ids.slice(2,4).map(id=>`ticket:${id}`))
    expect(JSON.stringify(f)).not.toContain('x'.repeat(100))
    const larger=await goalFrontier(goal,40,db)
    expect(larger.frontier.map(x=>x.node)).toEqual(ids.slice(0,40).map(id=>`ticket:${id}`))
    console.log(JSON.stringify({fullBytes:Number(sizes[0].full),rankBytes:Number(sizes[0].ranked),served:f.served,returned:f.frontier.length}))
  },30000)
})
