// Candidate request construction only. No job is submitted and no authority is granted.
// Box job arguments are retained as job metadata; use only data approved for that visibility.
import {validateRelease} from './cultivation.mjs'
import {canonicalJson,sha256Hex} from './receipt.mjs'

function candidate({envelope,bytes,policy,nowMs,ticketId},transport) {
 if(typeof ticketId!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(ticketId))throw Error('ticket')
 const m=envelope?.manifest
 if(!m||m.operation!=='ontology-qualifier-001'||m.entry!=='ontology/handler.py'||m.scope!=='read-only')throw Error('operation')
 const verified=validateRelease(envelope,bytes,policy,nowMs,m.revision-1)
 if(!verified.ok)throw Error('release')
 const encoded=bytes.toString('base64')
 if(transport==='inline-v1'&&(!encoded.length||encoded.length>4096))throw Error('payload-size')
 const key=sha256Hex(canonicalJson({ticketId,transport,manifestSha256:verified.manifestSha256,artifactSha256:verified.artifactSha256}))
 const input=transport==='staged-v1'?['--staged-sha256',verified.artifactSha256]:[encoded]
 return {repository:m.repo,commit:m.commit,profile:'development',argv:['python3','-I','tools/foundry/ontology/box_entry.py',...input],cwd:'.',timeout:Math.min(m.maxSeconds,15),idempotencyKey:'ontology-'+key}
}

export function ontologyBoxRequest(args){return candidate(args,'inline-v1')}
// Requires a trusted supervisor to mount the exact registered artifact; no such
// mount is currently exposed by the Box Gateway. This prepares, never submits.
export function ontologyBoxStagedRequest(args){return candidate(args,'staged-v1')}
