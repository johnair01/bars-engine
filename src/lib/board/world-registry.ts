/** Mutable place inventory; the passport, currencies and foundational rules remain in Council's governed source.
 * BoardSave supplies the append-only history; generic board/session writes cannot address this reserved collection.
 */
import { createHash } from 'node:crypto'
import { load, dump } from 'js-yaml'
import { z } from 'zod'
import { Prisma, type PrismaClient } from '@prisma/client'

const BOARD = 'council', COLLECTION = 'world-registry', DOC = 'calrunia'
export const BASE_SOURCE = 'wendell-britt/six-faces-council@d60c6eb8c92bc5f26d5c74c9d01370c8814ce41f:calrunia/world.yaml'
const BASE_YAML = "# Calrunia: one world, many places. Pass calrunia-world1 (council/passes/6FACE_PASS_calrunia-world1_2026-10-21.md).\n# Each place keeps its own engine and repo. What they share is this registry and the passport.\n# A place appears on a player's map only once it is built and they have entered it (cw-emergent-map).\nworld: calrunia\nruling: mh-calrunia-hall  # \"Calrunia is Sprout's world\", 2026-10-03\nmembrane: BAR             # outer-world reality made playable inside Calrunia (bars-engine BARS_CALRUNIA_WORLD_MECHANICS.md)\n\npassport:  # the one record that crosses places (cw-passport); schema to be built in bars-engine\n  holds: [player, spirits, hand, qi, vibeulons, embers, places_reached]\n  home: bars-engine Postgres behind sign-in\n  guest: browser store until sign-in claims it (the Chapter 1 demo runs as a guest)\n\nplaces:\n  - id: vessel\n    is: the player's living ship, home and front door; holds the barn where your spirits live and the WAVE room\n    rulings: [iv-*, ba-barn-in-ship, cw-front-door]\n    family: recovery\n    code: bars-engine content/ontology-game/cave/vessel.js (oag.vessel.v1)\n    shared: no\n  - id: sprout\n    is: the settlement and farm you are pulled into in Act 0; chores, days, rings, five domains\n    family: training\n    code: wendell-britt/sprout (prototype/ch1-arcade.html for Chapter 1)\n    shared: no\n  - id: cave\n    is: the land inside you, where your daemons keep their chambers and wild spirits are settled\n    family: transformational\n    code: bars-engine content/ontology-game/cave, route /ontology-game/cave\n    shared: no\n  - id: root\n    is: the training ground for practice with another body (sparring, push hands, partner dance)\n    family: contest\n    code: root-game engine/play_*.js, played from artifacts\n    shared: two players\n  - id: between\n    is: the hollow two ships share; the relationship is the creature\n    family: relational\n    code: bars-engine /ontology-game/between, Postgres between_* tables\n    shared: two players, exists only between their two passports\n  - id: element-lands\n    is: one land per element (metal is the cave; wood first), after the Chapter 1 demo\n    family: transformational\n    code: none yet (council/callsheets/element-settings.md)\n    shared: no\n\ncurrency:  # cw-qi-meter-scales\n  qi: a meter practice fills, shown as the light and weather of where you are\n  vibeulon: condensed qi, spent like Cradle's scales; the only currency that crosses places\n  gold: stays friendcraft's, minted only by grounding (ff-gold-minted-by-grounding)\n\nroutes:  # pass chapter1-calrunia1\n  - id: chapter1\n    is: the first route through Calrunia; opens once in Sprout, ends aboard the ship (c1w-first-route, cw-front-door A)\n    code: wendell-britt/sprout prototype/ch1-arcade.html, handing off in the link to a bars-engine arrival page (c1w-link-handoff)\n    writes: [player, spirits, hand, vibeulons]  # guest passport; BAR text is the player's own and no place scores it\n    beats:  # c1w-beats-are-places: each beat previews the practice of one place; no new engine\n      - {beats: A1-A2, who: Tam, practice: carry one; two counters, place: sprout}\n      - {beats: A3-A5, who: Yun, practice: burn a feeling through (first vibeulon, c1w-renewable-vibeulon); stance on empty, place: root}\n      - {beats: A6, who: Pip's warden, practice: small moves open small doors, place: between}\n      - {beats: A7, who: the oath, practice: seven lines said aloud, place: sprout}\n      - {beats: A8, who: the hollow, practice: a spirit from your charge; push hands; first sight of qi, place: vessel}\n"
const BASE = load(BASE_YAML) as Record<string, unknown>
const Place = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  is: z.string().trim().min(1).max(2000),
  family: z.string().trim().min(1).max(80),
  code: z.string().trim().min(1).max(1000),
  shared: z.union([z.boolean(), z.string().trim().min(1).max(200)]),
  rulings: z.array(z.string().min(1).max(200)).max(50).optional(),
}).strict()
const Places = z.array(Place).min(1).max(1000).refine(p => new Set(p.map(x=>x.id)).size===p.length,'Duplicate place ID')
const Operation = z.discriminatedUnion('operation',[
  z.object({operation:z.literal('upsert'),expectedRevision:z.string().min(1),place:Place,reason:z.string().trim().min(1).max(1000),dry:z.boolean().optional()}).strict(),
  z.object({operation:z.literal('restore'),expectedRevision:z.string().min(1),revision:z.string().min(1),reason:z.string().trim().min(1).max(1000),dry:z.boolean().optional()}).strict(),
])
type Places = z.infer<typeof Places>
type Tx = Pick<PrismaClient,'boardSave'>
const where = {board:BOARD,collection:COLLECTION,docId:DOC}
const baselineRevision = 'base:'+createHash('sha256').update(BASE_YAML).digest('hex')
async function current(tx: Tx) {
  const head = await tx.boardSave.findFirst({where,orderBy:{seq:'desc'}})
  if (!head) return {revision:baselineRevision,places:Places.parse(BASE.places)}
  const data = head.data as {places?:unknown}
  return {revision:head.id,places:Places.parse(data.places)}
}
function exportWorld(places: Places) {
  return dump({...BASE,places},{lineWidth:-1,noRefs:true})
}
export async function readWorldRegistry(db: PrismaClient) {
  const head=await current(db)
  return {world:DOC,...head,source:BASE_SOURCE,yaml:exportWorld(head.places)}
}
export type RegistryPrincipal = {via:'council-token'} | {via:'oauth';playerId:string;scope:string}
export async function changeWorldRegistry(db: PrismaClient, who: RegistryPrincipal, raw: unknown) {
  if(who.via!=='oauth'||who.scope!=='council') throw new Error('Authenticated administrator required')
  const input=Operation.parse(raw)
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('calrunia-world-registry'))`
    const admin=await tx.playerRole.findFirst({where:{
      playerId:who.playerId,role:{key:'admin'},instanceId:null,nationId:null,isFilledByNpc:false,
      OR:[{expiresAt:null},{expiresAt:{gt:new Date()}}]
    },select:{id:true}})
    if(!admin) throw new Error('Active global administrator required')
    const before=await current(tx)
    if(before.revision!==input.expectedRevision) throw new Error('Registry revision changed; read current registry before retrying')
    let places:Places
    if(input.operation==='upsert'){
      places=Places.parse([...before.places.filter(p=>p.id!==input.place.id),input.place])
      // Preserve existing entry order; newly registered places go last.
      const order=new Map(before.places.map((p,i)=>[p.id,i]))
      places.sort((a,b)=>(order.get(a.id)??before.places.length)-(order.get(b.id)??before.places.length))
    }else if(input.revision===baselineRevision){
      places=Places.parse(BASE.places)
    }else{
      const old=await tx.boardSave.findFirst({where:{...where,id:input.revision}})
      if(!old) throw new Error('Unknown registry revision')
      places=Places.parse((old.data as {places?:unknown}).places)
    }
    if(input.dry||JSON.stringify(places)===JSON.stringify(before.places)) return {dry:!!input.dry,changed:false,revision:before.revision,places,yaml:exportWorld(places)}
    const saved=await tx.boardSave.create({data:{
      ...where,data:{places,previousRevision:before.revision,operation:input.operation,reason:input.reason,actor:who.playerId,baseSource:BASE_SOURCE} as Prisma.InputJsonObject,
      source:'mcp:oauth:'+who.playerId,recordedAt:new Date(),record:'admin world registry revision'
    }})
    return {changed:true,revision:saved.id,previousRevision:before.revision,places,yaml:exportWorld(places)}
  },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted})
}
