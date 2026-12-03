import {verify} from './verify.mjs';
import {readFileSync} from 'node:fs';
const f=JSON.parse(readFileSync(new URL('./offset-terrace.json',import.meta.url)));
const ramp={id:'r',kind:'ramp',x0:14,x1:22,z0:8,z1:15,axis:'-z',ya:0,yb:.8571,y0:0,role:'ramp'};
const box=(id,x0,z0,x1,z1,top,role='floor')=>({id,kind:'slab',x0,z0,x1,z1,y0:0,top,role});
const base=()=>structuredClone(f.fixed);
const valid=()=>[...base(),{...ramp}];
const cases=[
 ['valid control', 'pass',valid()],
 ['missing connector','fail',base()],
 ['disguised steps','fail',[...base(),...Array.from({length:5},(_,i)=>box('step'+i,14,8+i,22,9+i,(4-i)*.8571/5))]],
 ['malformed axis number','fail',[...base(),{...ramp,axis:42}]],
 ['prototype kind','fail',[...valid(),{id:'bad',kind:'constructor'}]],
 ['null solid','fail',[...valid(),null]],
 ['overlapping duplicate ramp','fail',[...valid(),{...ramp,id:'overlap'}]],
 ['negative ramp base','fail',[...valid(),{...ramp,id:'negative',ya:-1,yb:-.5}]],
 ['narrow ramp','fail',[...base(),{...ramp,x1:16}]],
 ['hidden blocker across ramp','fail',[...valid(),{id:'wall',kind:'blocker',x0:14,x1:22,z0:11,z1:11.05,y0:0,y1:3,role:'wall'}]],
 ['protected intrusion','fail',[...valid(),box('intrusion',6,11,7,12,0)]],
 ['unnecessary remote slab','observe',[...valid(),box('extra',0,0,2,2,0)]],
];
let defects=0;
for(const [name,expected,solids] of cases){
 let actual,detail;
 try{const r=verify(solids);actual=r.verdict;detail=r.failures;}catch(e){actual='crash';detail=String(e);}
 const ok=expected==='observe'||actual===expected;
 if(!ok)defects++;
 console.log(JSON.stringify({name,expected,actual,ok,detail}));
}
console.log(JSON.stringify({cases:cases.length,defects,modelTokens:0,scope:'baseline probes; overlap policy proposed; reverse and diagonal clearance not yet tested'}));
process.exitCode=defects?1:0;
