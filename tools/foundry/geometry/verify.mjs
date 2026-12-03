import {world,grid} from './nav.mjs';
import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
const fixture=JSON.parse(readFileSync(new URL('./offset-terrace.json',import.meta.url)));
export function verify(solids,variant='base'){
  const f=structuredClone(fixture);
  if(variant==='raised'){Object.assign(f.fixed[1],f.perturbation.terrace);f.anchors[1].y=f.perturbation.destinationY;}
  else if(variant!=='base') throw Error('unknown variant');
  const failures=[], fail=x=>failures.push(x);
  if(!Array.isArray(solids)||solids.length>f.rules.maxSolids) return {verdict:'fail',failures:['solid budget']};
  const ids=new Set(), B=f.bounds,P=f.protected;
  for(const s of solids){
    if(!s||typeof s!=='object'||typeof s.id!=='string'||ids.has(s.id)){fail('invalid or duplicate id');continue;}
    ids.add(s.id);
    const keys={slab:['x0','z0','x1','z1','y0','top'],disc:['x','z','r','y0','top'],ramp:['x0','z0','x1','z1','y0','ya','yb'],blocker:['x0','z0','x1','z1','y0','y1']}[s.kind];
    if(!keys||keys.some(k=>!Number.isFinite(s[k])||Math.abs(s[k])>1000)){fail('invalid geometry '+s.id);continue;}
    const b=s.kind==='disc'?{x0:s.x-s.r,x1:s.x+s.r,z0:s.z-s.r,z1:s.z+s.r}:s;
    if(b.x0>=b.x1||b.z0>=b.z1||b.x0<B.x0||b.x1>B.x1||b.z0<B.z0||b.z1>B.z1)fail('bounds '+s.id);
    if(!f.fixed.some(q=>q.id===s.id)&&b.x0<P.x1&&b.x1>P.x0&&b.z0<P.z1&&b.z1>P.z0)fail('protected area '+s.id);
    if(s.kind==='slab'||s.kind==='disc'){if(s.top<s.y0)fail('height '+s.id);}
    if(s.kind==='blocker'&&s.y1<=s.y0)fail('height '+s.id);
    if(s.kind==='ramp'){
      const run=s.axis?.endsWith('x')?s.x1-s.x0:s.z1-s.z0;
      const width=s.axis?.endsWith('x')?s.z1-s.z0:s.x1-s.x0;
      if(!['+x','-x','+z','-z'].includes(s.axis)||s.yb<=s.ya||(s.yb-s.ya)/run>f.rules.maxRampGrade+1e-9||width<f.rules.minWidth)fail('ramp '+s.id);
    }
  }
  for(const s of f.fixed)if(!isDeepStrictEqual(solids.find(q=>q?.id===s.id),s))fail('fixed solid changed '+s.id);
  if(failures.length)return {verdict:'fail',failures};
  const W=world({bounds:B,metrics:f.metrics,solids}),G=grid(W,.25);
  // Protected practice is excluded from routing, with body-radius margin.
  for(let k=0;k<G.n;k++){const [x,z]=G.xy(k);if(x>=P.x0-W.R&&x<=P.x1+W.R&&z>=P.z0-W.R&&z<=P.z1+W.R)G.ok[k]=0;}
  const cells=f.anchors.map(a=>G.at(a.x,a.z));
  for(let i=0;i<cells.length;i++){const a=f.anchors[i];if(!G.ok[cells[i]]||Math.abs(W.groundAt(a.x,a.z)-a.y)>.05)fail('anchor '+a.id);}
  if(failures.length)return {verdict:'fail',failures};
  const clear=G.clearance(),seen=new Set([cells[0]]),queue=[cells[0]];
  for(let h=0;h<queue.length;h++)for(const [q] of G.nbrs(queue[h],true)){
    if(!seen.has(q)&&!G.stair[q]&&2*clear[q]*G.cell+2*W.R>=f.rules.minWidth){seen.add(q);queue.push(q);}
  }
  if(!seen.has(cells[1]))fail('no stair-free route at sampled clearance');
  return {verdict:failures.length?'fail':'pass',failures,scope:'single-layer sampled geometry only',variant};
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
 const r=verify(JSON.parse(readFileSync(process.argv[2],'utf8')),process.argv[3]||'base');console.log(JSON.stringify(r));process.exitCode=r.verdict==='pass'?0:1;
}
