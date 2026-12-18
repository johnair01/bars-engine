// Run with the existing frontend-check disposable local database and Next server.
// Real browser interactions with the guide and host; the world iframe is an
// explicitly labelled opaque-origin transport fixture, not a rendered village.
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { PrismaClient } from '@prisma/client'

// Next.js canonicalizes the local request origin to localhost in signed login URLs.
// Keep all browser and fetch traffic on that exact origin; DB stays on IPv4.
const base='http://localhost:3100'
const dbUrl=new URL(process.env.DATABASE_URL || '')
assert.equal(process.env.BARS_COMMONS_BROWSER_TEST,'1')
assert.equal(dbUrl.hostname,'127.0.0.1')
assert.equal(dbUrl.pathname,'/ci')
const admin=process.env.WA_ADMIN_API_TOKEN, roomSecret=process.env.WA_ROOM_TOKEN_SECRET
assert(admin && roomSecret && process.env.COMMONS_BROWSER_PACKAGE && process.env.COMMONS_CHROME)
const {chromium}=createRequire(process.env.COMMONS_BROWSER_PACKAGE)('playwright-core')
const db=new PrismaClient()
const questId='seed-browser-'+randomUUID()
const accounts=[]
let browser
function jwt(id){
  const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
  const message=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:id,exp:Math.floor(Date.now()/1000)+600})
  return message+'.'+createHmac('sha256',roomSecret).update(message).digest('base64url')
}
async function create(){
  const r=await fetch(base+'/api/wa/test-accounts',{method:'POST',headers:{authorization:admin}})
  assert.equal(r.status,201)
  const x=await r.json()
  assert.match(x.email,/^wa-test-[a-f0-9]+@test\.invalid$/)
  accounts.push(x)
  return x
}
async function signIn(page,account){
  const u=new URL(account.signInUrl)
  assert.equal(u.origin,base)
  u.searchParams.set('returnTo','/commons/shared-exhibit')
  await page.goto(u.href,{waitUntil:'domcontentloaded'})
}
async function read(page){
  const r=await page.request.get(base+'/api/commons/shared-exhibit')
  assert.equal(r.status(),200)
  return (await r.json()).exhibits.find(e=>e.questId===questId)
}
async function plant(surface,line){
  // Wait for the authenticated encounter to hydrate (and guide order to settle)
  // before typing into the controlled React field, including in the iframe.
  await surface.getByText('Plant a BAR, then offer it to the Seed Keeper.',{exact:true}).waitFor()
  await surface.getByPlaceholder('Something I keep putting off…').fill(line)
  await surface.getByRole('button',{name:'Capture it',exact:true}).click()
  await surface.getByRole('button',{name:/^Plant “/}).click()
  await surface.getByRole('button',{name:'100 Hours of Cultivation',exact:true}).click()
  await surface.getByRole('button',{name:/^Offer “.* to the Seed Keeper$/}).click()
  await surface.getByText('The Seed Keeper remembers your planting.',{exact:true}).waitFor()
}
async function fixtureWorld(page){
  // This fixture exercises the actual browser's CSP opaque origin and the
  // host's source-bound relay. It does not simulate 3D locomotion or render art.
  await page.route('**/live/commons-shared-foundation-001/index.html',route=>route.fulfill({
    status:200,contentType:'text/html',headers:{'Content-Security-Policy':'sandbox allow-scripts'},
    body:'<!doctype html><button id="plant">Plant a BAR</button><script>const p=parent;addEventListener("message",e=>{if(e.source===p&&e.data?.type==="seed-status")document.body.dataset.completed=String(e.data.completed)});p.postMessage({commons:1,op:"seed-status"},location.origin);document.getElementById("plant").onclick=()=>p.postMessage({commons:1,op:"seed-garden"},location.origin)</script>'
  }))
}
async function fixtureKeepsake(page, reflectionId){
  await page.route('**/live/commons-shared-foundation-001/candidate/keepsake-008.html?native=1',route=>route.fulfill({
    status:200,contentType:'text/html',headers:{'Content-Security-Policy':'sandbox allow-scripts'},
    body:'<button id="open" disabled>Tend a seed</button><script>const b=document.getElementById("open");b.onclick=()=>parent.postMessage({commons:1,op:"seed-garden"},location.origin);b.disabled=false</script>'
  }))
  await page.route('**/live/seed-keeper-garden-of-ideas-001/candidate/encounter.html?*',route=>route.fulfill({
    status:200,contentType:'text/html',headers:{'Content-Security-Policy':'sandbox allow-scripts'},
    body:'<button id="keep" disabled>Keep in my account</button><script>const b=document.getElementById("keep");b.onclick=()=>{b.dataset.sent="true";parent.postMessage({kind:"garden-008-view",action:"request-native-keep",payload:{reflectionId:'+JSON.stringify(reflectionId)+',title:"Disposable keepsake",reflection:"Synthetic discovery"}},location.origin)};b.disabled=false</script>'
  }))
}
try {
  const A=await create(),B=await create()
  await db.customBar.create({data:{id:questId,creatorId:A.playerId,title:'Plant something in the Commons',description:'Disposable browser fixture',type:'quest',isSystem:true,questSource:'commons_exhibit',successCondition:'commons_seed_keeper_guide_plant_v1',reward:0}})
  await db.playerQuest.createMany({data:[A,B].map(x=>({playerId:x.playerId,questId}))})
  browser=await chromium.launch({executablePath:process.env.COMMONS_CHROME,headless:true,args:['--no-sandbox']})
  // 2D token guide -> signed-in host journal. Token context has no session cookie.
  const aToken=await browser.newContext({viewport:{width:390,height:844}})
  const a2=await aToken.newPage()
  await a2.goto(base+'/wa/guide?guide=garden&waToken='+encodeURIComponent(jwt(A.playerId)))
  await plant(a2,'Disposable browser seed A')
  const aCookie=await browser.newContext({viewport:{width:1280,height:800}})
  const a3=await aCookie.newPage();await fixtureWorld(a3);await signIn(a3,A)
  await a3.getByText('Seed Keeper · Remembered',{exact:true}).waitFor()
  assert.equal((await read(a3)).status,'completed')
  // 3D host's actual overlay -> 2D token guide. Before B acts, A's state is not inherited.
  const bCookie=await browser.newContext({viewport:{width:390,height:844}})
  const b3=await bCookie.newPage();await fixtureWorld(b3);await signIn(b3,B)
  await b3.getByText('Seed Keeper · Open encounter',{exact:true}).waitFor()
  assert.equal((await read(b3)).status,'assigned')
  const world=b3.frameLocator('iframe[title="3D Commons"]')
  await world.getByRole('button',{name:'Plant a BAR',exact:true}).click()
  const garden=b3.frameLocator('iframe[title="Garden guide"]')
  await plant(garden,'Disposable browser seed B')
  await b3.getByRole('button',{name:'Return to the village'}).click()
  await b3.getByText('Seed Keeper · Remembered',{exact:true}).waitFor()
  assert.equal((await read(b3)).status,'completed')
  const bToken=await browser.newContext({viewport:{width:1280,height:800}})
  const b2=await bToken.newPage()
  await b2.goto(base+'/wa/guide?guide=garden&waToken='+encodeURIComponent(jwt(B.playerId)))
  await b2.getByText('The Seed Keeper remembers your planting.',{exact:true}).waitFor()
  await b2.reload();await b2.getByText('The Seed Keeper remembers your planting.',{exact:true}).waitFor()
  assert.equal(await db.playerQuest.count({where:{questId,status:'completed'}}),2)
  assert.equal(await db.vibulonEvent.count({where:{questId}}),2)
  // The same native host supports the candidate's source-bound relay. The
  // live visual exhibit is still separately qualified; this proves native custody.
  const reflectionId=randomUUID()
  await fixtureKeepsake(a3,reflectionId);await fixtureKeepsake(b3,reflectionId)
  await a3.goto(base+'/commons/shared-exhibit?keepsake=1')
  await a3.getByText('My keepsakes (0)',{exact:true}).waitFor()
  const candidateWorld=a3.frameLocator('iframe[title="3D Commons"]')
  await candidateWorld.getByRole('button',{name:'Tend a seed'}).click()
  const candidateGarden=a3.frameLocator('iframe[title="Garden guide"]')
  await candidateGarden.getByRole('button',{name:'Keep in my account'}).click()
  assert.equal(await candidateGarden.getByRole('button',{name:'Keep in my account'}).getAttribute('data-sent'),'true','opaque fixture actually dispatched consent request')
  await a3.getByRole('button',{name:'Not now',exact:true}).click()
  assert.equal(await db.customBar.count({where:{creatorId:A.playerId,title:'Disposable keepsake'}}),0)
  for(let n=0;n<2;n++){
    await candidateGarden.getByRole('button',{name:'Keep in my account'}).click()
    await a3.getByRole('button',{name:'Confirm keep',exact:true}).click()
    await a3.getByText('Kept in your private account.',{exact:true}).waitFor()
  }
  const saved=await db.customBar.findMany({where:{creatorId:A.playerId,title:'Disposable keepsake'}})
  assert.equal(saved.length,1);assert.equal(saved[0].visibility,'private')
  assert.equal(saved[0].description,'Synthetic discovery')
  assert.equal(saved[0].plantSnapshot.artifact.recipe,'heaven-sect')
  assert.equal(saved[0].plantSnapshot.artifact.assetRef,'uaf:obj-commons-garden-of-ideas@32170889b8cd0a2b03eded6a473265de71b51560e0cd49ab5d096a1fed6d4315')
  assert.equal(saved[0].reward,0)
  await a3.getByRole('button',{name:'Return to the village'}).click()
  await a3.reload();await a3.getByText('My keepsakes (1)',{exact:true}).click()
  await a3.getByRole('button',{name:'Disposable keepsake',exact:true}).click()
  await a3.getByText('Synthetic discovery',{exact:true}).waitFor()
  await a3.getByRole('button',{name:'Show only plant',exact:true}).click()
  assert.equal(await a3.getByText('Synthetic discovery',{exact:true}).count(),0)
  await a3.getByRole('button',{name:'Return to private BAR',exact:true}).click()
  await a3.getByText('Synthetic discovery',{exact:true}).waitFor()
  await b3.goto(base+'/commons/shared-exhibit?keepsake=1')
  await b3.getByText('My keepsakes (0)',{exact:true}).waitFor()
  assert.equal(await b3.getByText('Disposable keepsake',{exact:true}).count(),0)
  // Same client reflection UUID in another account is a separate private BAR.
  await b3.frameLocator('iframe[title="3D Commons"]').getByRole('button',{name:'Tend a seed'}).click()
  await b3.frameLocator('iframe[title="Garden guide"]').getByRole('button',{name:'Keep in my account'}).click()
  await b3.getByRole('button',{name:'Confirm keep',exact:true}).click()
  await b3.getByText('Kept in your private account.',{exact:true}).waitFor()
  const mobile=await db.customBar.findMany({where:{creatorId:B.playerId,title:'Disposable keepsake'}})
  assert.equal(mobile.length,1);assert.notEqual(mobile[0].id,saved[0].id)
  assert.equal(mobile[0].plantSnapshot.artifact.assetRef,saved[0].plantSnapshot.artifact.assetRef)
  await b3.getByRole('button',{name:'Return to the village'}).click()
  await b3.reload();await b3.getByText('My keepsakes (1)',{exact:true}).click()
  await b3.getByRole('button',{name:'Disposable keepsake',exact:true}).click()
  await b3.getByText('Synthetic discovery',{exact:true}).waitFor()
  assert.equal(await db.vibulonEvent.count({where:{questId}}),2)
  console.log('PASS native keepsake custody: consent decline, repeated keep, private exact row, reload, artifact-only projection, independent account; opaque transport fixture only.')
  console.log('PASS browser: real guide + host overlay, both identity directions, signed login, mobile and desktop, independent accounts, reload; opaque transport fixture only (not 3D world).')
} finally {
  await browser?.close()
  const ids=accounts.map(a=>a.playerId)
  await db.vibulonEvent.deleteMany({where:{questId,playerId:{in:ids}}})
  await db.playerQuest.deleteMany({where:{questId,playerId:{in:ids}}})
  await db.customBar.deleteMany({where:{creatorId:{in:ids}}})
  for(const a of accounts){
    const r=await fetch(base+'/api/wa/test-accounts',{method:'DELETE',headers:{authorization:admin,'content-type':'application/json'},body:JSON.stringify({email:a.email})})
    assert.equal(r.status,204,'disposable account cleanup')
  }
  assert.equal(await db.player.count({where:{id:{in:ids}}}),0)
  await db.$disconnect()
}
