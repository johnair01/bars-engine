/** Route-level fixture driver. It sends the same direction commands as the scene,
 * never positions or a fabricated landing. Fake Date advances the server timeline,
 * not a live player witness. The production scene still needs actual browser qualification.
 */
import { expect, vi } from 'vitest'
import { directionStep, placementStance, STEP_MS } from '../scene-authority'
type Dir='N'|'S'|'E'|'W'
type Position={x:number;z:number}
const directions:Dir[]=['N','W','S','E']
function route(start:Position,slot:number,act:'till'|'plant') {
  const pending:Array<{p:Position,path:Dir[]}>=[{p:start,path:[]}]
  const seen=new Set<string>([start.x+':'+start.z])
  for(let i=0;i<pending.length;i++) {
    const {p,path}=pending[i]
    if(placementStance(p,slot,act))return path
    for(const dir of directions){const q=directionStep(p,dir),key=q.x+':'+q.z
      if(seen.has(key))continue
      seen.add(key);pending.push({p:q,path:[...path,dir]})
    }
  }
  throw new Error('No legal direction path to canonical plot '+slot)
}
export function sceneDriver(post:(request:Request)=>Promise<Response>,url:string) {
  let clock=Date.now()
  let scene:{session:string;pos:Position;pending?:{event:string;readyAt:number}|null}|null=null
  const send=async (body:object)=>{const r=await post(new Request(url,{method:'POST',body:JSON.stringify({action:'scene',...body})}));return {status:r.status,data:await r.json()}}
  const advance=(ms:number)=>vi.setSystemTime(Date.now()+ms)
  return async function placement(barId:string,digest:string,act:'till'|'plant',slot:number,race?:()=>Promise<unknown>) {
    vi.useFakeTimers({toFake:['Date']})
    try {
      vi.setSystemTime(Math.max(Date.now(),clock+STEP_MS))
      if(!scene){const e=await send({op:'enter'});expect(e.status,JSON.stringify(e.data)).toBe(200);scene=e.data.scene}
      for(const direction of route(scene!.pos,slot,act)){advance(STEP_MS);const r=await send({op:'step',session:scene!.session,direction});expect(r.status,JSON.stringify(r.data)).toBe(200);scene=r.data.scene}
      const session=scene!.session
      const begin=await send({op:'begin',session,barId,digest,act,slot})
      expect(begin.status,JSON.stringify(begin.data)).toBe(200)
      scene=begin.data.scene
      const {event,readyAt}=scene!.pending!
      const early=await send({op:'finish',session,event})
      expect(early.status).toBe(409)
      const moveWhileClip=await send({op:'step',session,direction:'N'})
      expect(moveWhileClip.status).toBe(409)
      vi.setSystemTime(readyAt+1)
      const responses=await Promise.all([send({op:'finish',session,event}),...(race?[race()]:[])])
      const done=responses[0] as Awaited<ReturnType<typeof send>>
      expect([200,409]).toContain(done.status)
      if(done.status===200){
        scene=done.data.scene
        expect(scene?.pending).toBeNull()
        const replay=await send({op:'finish',session,event})
        expect(replay.status).toBe(409)
      } else {
        expect(done.data.play?.refused).toBeTruthy()
        await send({op:'cancel',session,event});scene=null
      }
      return [done.data.play,...responses.slice(1)]
    } finally { clock=Date.now(); vi.useRealTimers() }
  }
}
