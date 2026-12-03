import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const html=fs.readFileSync(process.argv[2],'utf8');
assert.equal(crypto.createHash('sha256').update(html).digest('hex'),'b347f4761303a670fe93b6e15865a8402c3d3731f424c3f799de7aeb7e18c937');
const source=html.match(/<script>([\s\S]*?)<\/script>/)[1];
let fills=[],points=[],path=[],timer=null;
const ctx={scale(){},beginPath(){path=[]},moveTo(x,y){path.push([x,y])},lineTo(x,y){path.push([x,y])},closePath(){},fill(){fills.push({color:this.fillStyle,path:[...path]})},stroke(){},arc(x,y,r){points.push([x,y,r])}};
const elements=new Map();
function el(id){if(!elements.has(id))elements.set(id,{value:'0',textContent:'',clientWidth:800,clientHeight:500,append(){},getContext(){return ctx}});return elements.get(id)}
const sandbox=vm.createContext({document:{getElementById:el,createElement:()=>({})},window:{addEventListener(){}},devicePixelRatio:1,setInterval(fn){timer=fn;return 1},clearInterval(){timer=null}});
vm.runInContext(source,sandbox);
const data=JSON.parse(vm.runInContext('JSON.stringify(data)',sandbox));
let checked=0;
for(let j=0;j<data.length;j++){
 el('cases').value=j;el('cases').onchange();
 for(let k=0;k<data[j].events.length;k++){
  fills=[];points=[];el('step').value=k;el('step').oninput();
  const e=data[j].events[k],c=e.candidate;
  const color=e.result.verdict==='pass'?'#42c9a0':e.stage==='screen'?'#d26b68':'#e6a84c';
  const info=el('info').textContent;
  assert.equal(info,(k+1)+'/'+data[j].events.length+' · '+e.edge+' · '+e.stage+' · '+e.result.verdict+'\n'+(e.result.failures||[]).join('; ')+'\n'+JSON.stringify(c)+'\nCase verified alternatives: '+data[j].passed.length);
  const faces=fills.filter(f=>f.color===color);
  assert.equal(faces.length,5);
  const f=data[j].fixture,a=vm.runInContext('angle',sandbox);
  const s=500/Math.max(34,Math.hypot(c.x1-c.x0,c.z1-c.z0)*2.5);
  function project(x,y,z){x-=(f.bounds.x0+f.bounds.x1)/2;z-=(f.bounds.z0+f.bounds.z1)/2;return [400+(x*Math.cos(a)-z*Math.sin(a))*s,260+(x*Math.sin(a)+z*Math.cos(a))*s*.52-y*s]}
  for(const x of [c.x0,c.x1])for(const z of [c.z0,c.z1]){
   const high=c.axis==='+x'?x===c.x1:c.axis==='-x'?x===c.x0:c.axis==='+z'?z===c.z1:z===c.z0;
   for(const y of [c.y0,high?c.yb:c.ya]){
    const p=project(x,y,z);assert.ok(faces.some(face=>face.path.some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<1e-7)),'missing projected corner');
   }
  }
  checked++;
 }
}
assert.equal(checked,144);
el('cases').value=0;el('cases').onchange();
el('play').onclick();assert.ok(timer);timer();assert.match(el('info').textContent,/^2\/24/);
el('play').onclick();assert.equal(timer,null);
const before=el('info').textContent;el('right').onclick();assert.equal(el('info').textContent,before);
console.log(JSON.stringify({checked,playback:'pass',rotationEvidence:'pass',scope:'instrumented canvas commands; not browser pixels',modelTokens:0}));
