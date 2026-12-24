import 'server-only'
import { catalog, ownerState, editExhibit, publish, visitorView, liveDeps, type EditOp } from '@/lib/live/ledger'
import type { Who } from '@/lib/live/worldsmith'

type Result = { content: { type: 'text'; text: string }[]; isError: boolean }
const out = (v: unknown, isError = false): Result => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }], isError })
const roomArg = (a: Record<string, unknown>) => typeof a.room === 'string' ? a.room : 'steven-portal--factory'

export const LEDGER_MCP_TOOLS = [
  { name: 'ledger_catalog', title: 'Browse the authorized Foundry catalogue', description: 'Owner-only search of assets for one room. Returns pinned refs, previews and cross-references. Does not publish.', inputSchema: { type:'object', additionalProperties:false, properties:{ room:{type:'string'}, scope:{type:'string',enum:['room','environment','foundry']}, kind:{type:'string'}, q:{type:'string'}, limit:{type:'integer',minimum:1,maximum:100}, offset:{type:'integer',minimum:0} } }, annotations:{readOnlyHint:true,openWorldHint:false} },
  { name: 'ledger_state', title: 'Read a room exhibition draft', description: 'Owner-only current room exhibit, publication state and unresolved asset refs.', inputSchema:{type:'object',additionalProperties:false,properties:{room:{type:'string'}}}, annotations:{readOnlyHint:true,openWorldHint:false} },
  { name: 'ledger_edit', title: 'Collect and arrange room exhibits', description: 'Owner-only edits. ops supports pin, unpin, move, share and describe. Supply base from ledger_state to prevent overwriting concurrent edits.', inputSchema:{type:'object',additionalProperties:false,properties:{room:{type:'string'},base:{type:'string'},ops:{type:'array',items:{type:'object'}}},required:['ops']},annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name: 'ledger_publish', title: 'Publish selected room exhibits', description: 'Explicitly publish the exact sharedRefs to anyone holding this room link. This is a disclosure action; audience must be link-viewers.', inputSchema:{type:'object',additionalProperties:false,properties:{room:{type:'string'},audience:{type:'string',enum:['link-viewers']},sharedRefs:{type:'array',items:{type:'string'}}},required:['audience','sharedRefs']},annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false} },
  { name: 'ledger_visitor_view', title: 'Read a published room exhibition', description: 'Read only what a room-link visitor may currently see. No catalogue or private metadata.', inputSchema:{type:'object',additionalProperties:false,properties:{room:{type:'string'},ref:{type:'string'}}},annotations:{readOnlyHint:true,openWorldHint:false} },
] as const

export async function callLedgerMcpTool(name:string,args:Record<string,unknown>,isCouncilToken:boolean) {
  if (!['ledger_catalog','ledger_state','ledger_edit','ledger_publish','ledger_visitor_view'].includes(name)) return null
  // The current ledger owner capability is the signed-in app administrator. The Council bearer is the trusted
  // automation principal; OAuth player tokens are not silently promoted to administrators.
  const who: Who = isCouncilToken ? { id:'council-mcp', name:'Council MCP', admin:true } : null
  const d=liveDeps(), room=roomArg(args)
  if (name==='ledger_visitor_view') return out(await visitorView(d,room,typeof args.ref==='string'?args.ref:undefined))
  if (!who) return out({ok:false,status:403,error:'Room owner authorization required; OAuth connector identity is not an administrator.'},true)
  if (name==='ledger_catalog') return out(await catalog(d,room,who,{scope:typeof args.scope==='string'?args.scope:undefined,kind:typeof args.kind==='string'?args.kind:undefined,q:typeof args.q==='string'?args.q:undefined,limit:typeof args.limit==='number'?args.limit:undefined,offset:typeof args.offset==='number'?args.offset:undefined}))
  if (name==='ledger_state') return out(await ownerState(d,room,who))
  if (name==='ledger_edit') return out(await editExhibit(d,room,who,Array.isArray(args.ops)?args.ops as EditOp[]:[],typeof args.base==='string'?args.base:undefined))
  if (name==='ledger_publish') return out(await publish(d,room,who,{audience:typeof args.audience==='string'?args.audience:undefined,sharedRefs:Array.isArray(args.sharedRefs)?args.sharedRefs.filter((x):x is string=>typeof x==='string'):[]}))
  return null
}
