import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verify} from './verify.mjs';
const f=JSON.parse(readFileSync(new URL('./offset-terrace.json',import.meta.url)));
const candidate=(raised=false)=>{
 const fixed=structuredClone(f.fixed);
 const top=raised?1.2:.8571;
 fixed[1].top=top;
 return [...fixed,{id:'test-ramp',kind:'ramp',x0:14,x1:22,z0:8,z1:8+top*8,axis:'-z',ya:0,yb:top,y0:0,role:'ramp'}];
};
test('base positive control',()=>assert.equal(verify(candidate()).verdict,'pass'));
test('raised positive control',()=>assert.equal(verify(candidate(true),'raised').verdict,'pass'));
test('missing connector',()=>assert.equal(verify(f.fixed).verdict,'fail'));
test('fixed geometry tamper',()=>{const s=candidate();s[1].top=0;assert.equal(verify(s).verdict,'fail');});
test('protected area',()=>{const s=candidate();s.push({id:'intrusion',kind:'blocker',x0:6,x1:7,z0:11,z1:12,y0:0,y1:2,role:'wall'});assert.equal(verify(s).verdict,'fail');});
test('steep ramp',()=>{const s=candidate();s[2].z1=9;assert.equal(verify(s).verdict,'fail');});
test('duplicate',()=>{const s=candidate();s.push(s[2]);assert.equal(verify(s).verdict,'fail');});
