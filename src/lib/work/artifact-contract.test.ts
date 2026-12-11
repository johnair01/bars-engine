import { describe,it,expect } from 'vitest'
import { artifactContractValid } from './artifact-contract'
const specimen = {version:1,inputs:[{kind:'live',path:'env-kernel/0.1/workshop.js',sha256:'dcffc0f24840b11916707c5f409c6822a8f42ed4e42e98be8af527931e38e982'}],output:{kind:'isolated-live',namespace:'portable-workshop-003'},goal:'phone comfort',done:'author and regression receipt'}
describe('portable artifact contract',()=>{
 it('accepts actual live source without fictional repo',()=>expect(artifactContractValid(specimen)).toBe(true))
 it('rejects unpinned input',()=>expect(artifactContractValid({...specimen,inputs:[{...specimen.inputs[0],sha256:'latest'}]})).toBe(false))
 it('rejects traversal',()=>expect(artifactContractValid({...specimen,inputs:[{...specimen.inputs[0],path:'env-kernel/../workshop.js'}]})).toBe(false))
 it('rejects shared output',()=>expect(artifactContractValid({...specimen,output:{kind:'isolated-live',namespace:'env-kernel'}})).toBe(false))
 it('rejects output aliasing input',()=>expect(artifactContractValid({...specimen,inputs:[{...specimen.inputs[0],path:'portable-workshop-003/workshop.js'}]})).toBe(false))
 it('rejects missing satisfaction',()=>expect(artifactContractValid({...specimen,done:''})).toBe(false))
})
