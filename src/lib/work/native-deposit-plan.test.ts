import {it,expect} from 'vitest'
import {nativeDepositPlan} from './native-deposit-plan'
const contract={version:1,inputs:[{kind:'live',path:'shared/input.js',sha256:'a'.repeat(64)}],output:{kind:'isolated-live',namespace:'portable-pilot'},goal:'test',done:'receipt'}
const a={path:'portable-pilot/a.js',bytes:new Uint8Array([1])},b={path:'portable-pilot/b.js',bytes:new Uint8Array([2])}
it('deterministic manifest independent of file order',()=>expect(nativeDepositPlan(contract,'ticket',1,[a,b])).toEqual(nativeDepositPlan(contract,'ticket',1,[b,a])))
it('attempt binds digest',()=>expect(nativeDepositPlan(contract,'ticket',1,[a])?.digest).not.toBe(nativeDepositPlan(contract,'ticket',2,[a])?.digest))
it('rejects inherited and other namespaces',()=>{for(const path of ['shared/input.js','portable-other/a.js','portable-pilot/../a.js'])expect(nativeDepositPlan(contract,'ticket',1,[{...a,path}])).toBeNull()})
it('rejects duplicates and oversized files',()=>{expect(nativeDepositPlan(contract,'ticket',1,[a,a])).toBeNull();expect(nativeDepositPlan(contract,'ticket',1,[{...a,bytes:new Uint8Array(3*1024*1024+1)}])).toBeNull()})
