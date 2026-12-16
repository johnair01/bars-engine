import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('@/lib/vault-limits',()=>({assertCanCreatePrivateDraft:async()=>({ok:true})}))
vi.mock('server-only', () => ({}))
const board = vi.hoisted(() => ({ latestDoc: vi.fn(), sessionWrite: vi.fn() }))
vi.mock('@/lib/board/store', () => ({ latestDoc: board.latestDoc }))
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: board.sessionWrite }))
const rows = vi.hoisted(() => new Map<string, {id:string;creatorId:string;rootId:string;type:string;visibility:string;inputs:string}>())
vi.mock('@/lib/economy/bar-mint',()=>({mintBarVibulon:vi.fn().mockResolvedValue('synthetic-coin')}))
vi.mock('@/lib/db', () => {
  const db = {
    customBar:{
      findUnique:async ({where:{id}}:any)=>rows.get(id)??null,
      findMany:async ({where}:any)=>[...rows.values()].filter(r=>r.creatorId===where.creatorId&&r.rootId===where.rootId&&r.id.startsWith(where.id.startsWith)),
      createMany:async ({data:[r]}:any)=>{if(rows.has(r.id))return {count:0};rows.set(r.id,r);return {count:1}},
      updateMany:async ({where,data}:any)=>{const r=rows.get(where.id);if(!r||r.creatorId!==where.creatorId||r.inputs!==where.inputs||r.visibility!==where.visibility)return {count:0};rows.set(r.id,{...r,...data});return {count:1}},
    },
    vibulonMark:{findFirst:async()=>null},
    $transaction:async (fn:(tx:unknown)=>Promise<unknown>)=>fn(db),
  }
  return {db}
})
import { POST } from '@/app/api/mcp/route'
import { createCode, exchangeCode } from '@/lib/mcp-oauth'
const ORIGIN='https://bars-engine.vercel.app'
function client(player: string, host: string) {
  const verifier='v'.repeat(43), challenge=createHash('sha256').update(verifier).digest('base64url')
  const req={clientId:'https://'+host+'/client',redirectUri:'https://'+host+'/callback',codeChallenge:challenge}
  const ex=exchangeCode(createCode(req,player),verifier,req.clientId,req.redirectUri)
  if (!ex.ok) throw new Error(ex.description)
  return 'Bearer '+ex.tokens.access_token
}
async function call(auth:string,name:string,args:Record<string,unknown>={}) {
  const res=await POST(new NextRequest(ORIGIN+'/api/mcp',{method:'POST',headers:{'content-type':'application/json',authorization:auth},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}))
  const body=await res.json()
  return {error:body.result?.isError, text:body.result?.content?.[0]?.text, status:res.status}
}
describe('private chat core loop over MCP',()=>{
  beforeEach(()=>{process.env.COUNCIL_MENU_TOKEN='menu';process.env.MCP_OAUTH_SECRET='synthetic-oauth-secret-32-characters';delete process.env.PLAYER_SESSION_SECRET;process.env.MCP_PRIVATE_BAR_KEY='ab'.repeat(32);rows.clear()})
  it('fails closed when OAuth signing falls back to the shared Council token',async()=>{
    delete process.env.MCP_OAUTH_SECRET
    const a=client('player-a','chatgpt.com')
    expect((await call(a,'play_read',{game:'synthetic'})).error).toBe(true)
    expect(rows.size).toBe(0)
  })
  it('resumes across two OAuth clients, isolates another player, refuses shared token and stale picks',async()=>{
    const a=client('player-a','chatgpt.com'), b=client('player-a','example.com'), c=client('player-b','chatgpt.com')
    const game='synthetic'
    const seed=JSON.parse((await call(a,'play_read',{game})).text)
    const planted=JSON.parse((await call(a,'play_say',{game,say:'plant',digest:seed.digest})).text)
    const resumed=JSON.parse((await call(b,'play_read',{game})).text)
    expect(resumed.digest).toBe(planted.digest)
    const saved=JSON.parse((await call(b,'play_say',{game,say:'q1: synthetic desire',digest:resumed.digest})).text)
    expect(JSON.parse((await call(a,'play_read',{game})).text).digest).toBe(saved.digest)
    expect(JSON.parse((await call(c,'play_read',{game})).text).digest).toBe(seed.digest)
    expect((await call(c,'play_say',{game,say:'q1: stolen',digest:saved.digest,playerId:'player-a'})).error).toBe(true)
    expect((await call('Bearer menu','play_read',{game})).error).toBe(true)
    expect((await call('Bearer menu','play_say',{game,say:'plant',digest:seed.digest})).error).toBe(true)
    expect((await call(a,'play_say',{game,say:'q1: replay',digest:resumed.digest})).error).toBe(true)
    expect(rows.size).toBe(1)
    expect(board.sessionWrite).not.toHaveBeenCalled()
    expect(board.latestDoc).not.toHaveBeenCalled()
  })
})
