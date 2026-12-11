// Additive contract grammar. Validation alone never grants execution or publication authority.
export type LiveArtifact = { kind: 'live'; path: string; sha256: string }
export type GitArtifact = { kind: 'git'; repo: string; revision: string; path: string }
export type ArtifactLocator = LiveArtifact | GitArtifact
export type ArtifactContract = { version: 1; inputs: ArtifactLocator[]; output: {kind:'isolated-live'; namespace:string}; goal:string; done:string }
const safePath = (v:unknown): v is string => typeof v === 'string' && v.length <= 300 && v.split('/').every(s=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s))
const sha = (v:unknown,n:number) => typeof v === 'string' && v.length===n && /^[a-f0-9]+$/.test(v)
const record = (v:unknown): Record<string,unknown> | null => v && typeof v==='object' && !Array.isArray(v) ? v as Record<string,unknown> : null
export function artifactContractValid(value:unknown): value is ArtifactContract {
 const c=record(value); if(!c || c.version!==1 || !Array.isArray(c.inputs) || !c.inputs.length || c.inputs.length>50) return false
 if(typeof c.goal!=='string'||!c.goal.trim()||typeof c.done!=='string'||!c.done.trim()) return false
 const out=record(c.output)
 if(!out||out.kind!=='isolated-live'||typeof out.namespace!=='string'||!/^portable-[a-z0-9-]{1,80}$/.test(out.namespace)) return false
 return c.inputs.every(v=>{
  const a=record(v); if(!a||!safePath(a.path)) return false
  if(a.kind==='live') return a.path.includes('/') && !a.path.startsWith(out.namespace+'/') && sha(a.sha256,64)
  if(a.kind==='git') return typeof a.repo==='string' && /^[\w.-]+\/[\w.-]+$/.test(a.repo) && sha(a.revision,40)
  return false
 })
}
