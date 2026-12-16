import { createHash } from 'node:crypto'
import { artifactContractValid, type ArtifactLocator } from './artifact-contract'
type Retrieved = { bytes: Uint8Array; revision?: string }
type Reader = (locator: ArtifactLocator) => Promise<Retrieved>
export async function artifactPreflight(value: unknown, read: Reader) {
 if (!artifactContractValid(value)) return {ok:false,checks:[],reason:'invalid contract'}
 const checks: {path:string;ok:boolean;reason:string;sha256?:string}[]=[]
 for (const locator of value.inputs) {
  try {
   const received=await read(locator)
   const sha256=createHash('sha256').update(received.bytes).digest('hex')
   const ok=locator.kind==='live'?sha256===locator.sha256:received.revision===locator.revision
   checks.push({path:locator.path,ok,reason:ok?'verified':'revision mismatch',sha256})
  } catch {checks.push({path:locator.path,ok:false,reason:'retrieval failed'})}
 }
 return {ok:checks.every(c=>c.ok),checks}
}
