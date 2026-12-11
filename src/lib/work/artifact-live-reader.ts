import { readLiveRevision, MAX_FILE_BYTES } from '@/lib/live/store'
import type { ArtifactLocator } from './artifact-contract'
export async function readPortableLiveArtifact(locator: ArtifactLocator) {
 if(locator.kind!=='live') throw new Error('Git reader not configured')
 const got=await readLiveRevision(locator.path,locator.sha256)
 if(!got) throw new Error('Pinned live revision unavailable')
 const reader=got.body.getReader()
 const chunks:Uint8Array[]=[]; let size=0
 try {
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_FILE_BYTES)throw new Error('Artifact exceeds limit');chunks.push(value)}
 } finally {await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 return {bytes}
}
