import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
// Execute the versioned live-candidate source byte-for-byte, aside from its
// inherited renderer import. A mocked message relay is not a live player.
const source=readFileSync(new URL('../../../../public/homestead-walk-recovery/bridge-authenticated-walk-recovery-001.js',import.meta.url),'utf8')
  .replace(/^import .*;\s*$/m,'')
type Scene={session:string;map:string;pos:{x:number;z:number};tick:number;pending:null}
type Message={requestId:string;body:{op:string;session:string;expectedTick:number;direction?:string}}
const initial:Scene={session:'owner-session',map:'native-map',pos:{x:30,z:29},tick:66,pending:null}
function harness(){
  const origin='https://example.test', sent:Message[]=[], listeners=new Set<(e:unknown)=>void>(),timers=new Map<number,()=>void>()
  let n=0, time=1000
  const make=()=>({textContent:'',append(){},replaceChildren(){},style:{},onclick:null})
  const status=make(),bag=make()
  const parent={postMessage:(m:Message)=>sent.push(m)}
  const VH={}
  const window={VH,addEventListener:(_t:string,fn:(e:unknown)=>void)=>listeners.add(fn),removeEventListener:(_t:string,fn:(e:unknown)=>void)=>listeners.delete(fn)}
  const context=vm.createContext({window,parent,crypto:{randomUUID},location:{search:''},URLSearchParams,URL,
    document:{referrer:origin+'/board/homestead',querySelector:(s:string)=>s==='#status'?status:bag,createElement:make,body:{append(){}}},
    performance:{now:()=>time},setTimeout:(fn:()=>void)=>{timers.set(++n,fn);return n},clearTimeout:(id:number)=>timers.delete(id)})
  vm.runInContext(source,context)
  vm.runInContext('ownedScene='+JSON.stringify(initial)+';state={soil:{plots:{},mana:25}};api={slots:[],ctl:{tell(){}}};',context)
  const avatar={x:initial.pos.x,z:-initial.pos.z}
  const drive=()=>{time+=1000;(VH as {driveOwnedScene:(a:number,b:number,p:typeof avatar,dt:number)=>void}).driveOwnedScene(1,0,avatar,1)}
  const reply=(m:Message,body:object,status=200)=>{for(const fn of [...listeners])fn({source:parent,origin,data:{kind:'homestead-account-response-v1',requestId:m.requestId,status,body}})}
  const timeout=()=>{const id=timers.keys().next().value;if(id===undefined)throw Error('no pending transport timer');const cb=timers.get(id)!;timers.delete(id);cb()}
  const settle=()=>new Promise<void>(resolve=>setImmediate(resolve))
  const state=()=>vm.runInContext('({ownedScene,walkRecovery,walking:!!walkTask})',context)
  return {context,avatar,sent,status,drive,reply,timeout,settle,state}
}
describe('versioned authenticated scene delayed-step relay',()=>{
  it('reconciles the native position after the exact 12s listener timeout and ignores the late response',async()=>{
    const h=harness();h.drive()
    expect(h.sent[0].body).toMatchObject({op:'step',session:initial.session,expectedTick:66,direction:'E'})
    h.timeout();await h.settle()
    expect(h.sent[1].body).toEqual({action:'scene',op:'recover_step',session:initial.session,expectedTick:66})
    h.drive();expect(h.sent).toHaveLength(2)
    const landed={...initial,tick:67,pos:{x:30.5,z:29}}
    h.reply(h.sent[0],{ok:true,scene:landed});await h.settle()
    expect(h.state().ownedScene.tick).toBe(66)
    h.reply(h.sent[1],{ok:true,scene:landed,recovery:'observed'});await h.settle()
    expect(h.state()).toEqual({ownedScene:landed,walkRecovery:null,walking:false})
    h.drive();expect(h.avatar.x).toBe(30.5)
    h.drive();expect(h.sent[2].body).toMatchObject({op:'step',expectedTick:67})
  })
  it('blocks further input while bounded recovery fails, then reconnects to the fenced tick without any movement replay',async()=>{
    const h=harness();h.drive();h.timeout();await h.settle()
    h.timeout();await h.settle();h.timeout();await h.settle()
    expect(h.sent.map(m=>m.body.op)).toEqual(['step','recover_step','recover_step'])
    expect(h.state().ownedScene).toEqual(initial)
    expect(h.state().walkRecovery).toEqual(initial)
    expect(h.status.textContent).toContain('Reconnect here')
    h.drive();expect(h.sent).toHaveLength(3)
    vm.runInContext('retryWalk()',h.context)
    h.reply(h.sent[3],{ok:true,scene:{...initial,tick:67},recovery:'fenced'});await h.settle()
    expect(h.state().ownedScene.pos).toEqual(initial.pos)
    expect(h.state().walkRecovery).toBeNull()
    h.drive();expect(h.sent[4].body).toMatchObject({op:'step',expectedTick:67})
  })
  it('rejects unexpected session replies and allows re-entry only after authoritative session refusal',async()=>{
    const h=harness();h.drive();h.timeout();await h.settle()
    h.reply(h.sent[1],{ok:true,scene:{...initial,tick:67,session:'another'},recovery:'observed'});await h.settle()
    expect(h.state().ownedScene).toEqual(initial)
    h.reply(h.sent[2],{ok:false,error:'gone',code:'scene-session-missing'},409);await h.settle()
    expect(h.state()).toEqual({ownedScene:null,walkRecovery:null,walking:false})
    expect(h.status.textContent).toContain('Re-enter')
  })
})
