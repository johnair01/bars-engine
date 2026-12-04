// Candidate request construction only. No job is submitted and no authority is granted.
// Box job arguments are retained as job metadata; use only data approved for that visibility.
import {validateRelease} from './cultivation.mjs'
import {canonicalJson,sha256Hex} from './receipt.mjs'

export function ontologyBoxRequest({envelope,bytes,policy,nowMs,ticketId}) {
 if(typeof ticketId!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(ticketId))throw Error('ticket')
 const m=envelope?.manifest
 if(!m||m.operation!=='ontology-qualifier-001'||m.entry!=='ontology/handler.py'||m.scope!=='read-only')throw Error('operation')
 const verified=validateRelease(envelope,bytes,policy,nowMs,m.revision-1)
 if(!verified.ok)throw Error('release')
 const encoded=bytes.toString('base64')
 if(!encoded.length||encoded.length>4096)throw Error('payload-size')
 const key=sha256Hex(canonicalJson({ticketId,manifestSha256:verified.manifestSha256,artifactSha256:verified.artifactSha256}))
 return {repository:m.repo,commit:m.commit,profile:'development',argv:['python3','-I','tools/foundry/ontology/box_entry.py',encoded],cwd:'.',timeout:Math.min(m.maxSeconds,15),idempotencyKey:'ontology-'+key}
}
