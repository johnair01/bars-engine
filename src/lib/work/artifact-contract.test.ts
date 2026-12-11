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

import { createHash } from 'node:crypto'
import { artifactPreflight } from './artifact-preflight'
const bytes=new TextEncoder().encode('inherited artifact')
const pinned={...specimen,inputs:[{...specimen.inputs[0],sha256:createHash('sha256').update(bytes).digest('hex')}]}
describe('artifact preflight',()=>{
 it('verifies retrieved bytes',async()=>expect((await artifactPreflight(pinned,async()=>({bytes}))).ok).toBe(true))
 it('refuses changed bytes',async()=>expect((await artifactPreflight(pinned,async()=>({bytes:new Uint8Array([0])}))).ok).toBe(false))
 it('refuses missing artifact',async()=>expect((await artifactPreflight(pinned,async()=>{throw Error('missing')})).ok).toBe(false))
 it('does not retrieve invalid contract',async()=>{let calls=0;expect((await artifactPreflight({...pinned,done:''},async()=>{calls++;return {bytes}})).ok).toBe(false);expect(calls).toBe(0)})
})

import { vi } from 'vitest'
import { readPortableLiveArtifact } from './artifact-live-reader'
import { readLiveRevision } from '@/lib/live/store'
vi.mock('@/lib/live/store',()=>({MAX_FILE_BYTES:3*1024*1024,readLiveRevision:vi.fn()}))
describe('trusted live adapter',()=>{
 it('retrieves exact pinned revision and preserves bytes',async()=>{
  vi.mocked(readLiveRevision).mockResolvedValueOnce({body:new ReadableStream({start(c){c.enqueue(bytes);c.close()}}),entry:{sha:pinned.inputs[0].sha256,type:'text/plain',size:bytes.length,at:''}})
  const result=await artifactPreflight(pinned,readPortableLiveArtifact)
  expect(result.ok).toBe(true)
  expect(readLiveRevision).toHaveBeenCalledWith(pinned.inputs[0].path,pinned.inputs[0].sha256)
 })
 it('refuses unavailable revision',async()=>{
  vi.mocked(readLiveRevision).mockResolvedValueOnce(null)
  expect((await artifactPreflight(pinned,readPortableLiveArtifact)).ok).toBe(false)
 })
})
