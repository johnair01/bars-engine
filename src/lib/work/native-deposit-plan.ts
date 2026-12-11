import { createHash } from 'node:crypto'
import { artifactContractValid } from './artifact-contract'
export function nativeDepositPlan(contract:unknown, ticketId:string, attempt:number, files:{path:string;bytes:Uint8Array}[]) {
 if(!artifactContractValid(contract)||! /^[a-zA-Z0-9-]{1,100}$/.test(ticketId)||!Number.isSafeInteger(attempt)||attempt<1||!files.length||files.length>20) return null
 const seen=new Set<string>();let total=0
 const entries=[]
 for(const f of files){
  if(!f.path.startsWith(contract.output.namespace+'/')||f.path.length>240||f.path.includes('..')||!f.path.split('/').every(s=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s))||seen.has(f.path)||!(f.bytes instanceof Uint8Array)||f.bytes.length>3*1024*1024)return null
  total+=f.bytes.length;if(total>12*1024*1024)return null
  seen.add(f.path)
  entries.push({path:f.path,sha256:createHash('sha256').update(f.bytes).digest('hex'),size:f.bytes.length})
 }
 entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)
 return {ticketId,attempt,namespace:contract.output.namespace,entries,digest:createHash('sha256').update(JSON.stringify({ticketId,attempt,entries})).digest('hex')}
}
