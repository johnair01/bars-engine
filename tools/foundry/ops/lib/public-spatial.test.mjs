import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validateManifest} from './manifest.mjs'
const specimen=()=>({manifestVersion:1,operation:'browser-verify',profile:'public-spatial',id:'heaven-trial',ticketId:'cmxhrplgl022o2oeh1y24csxo',commit:'a'.repeat(40),hosts:['bars-engine.vercel.app'],journeys:[{name:'inspection',viewport:'mobile',evidence:false,steps:[{kind:'goto',path:'/live/heaven-runtime-008/index.html?cam=CAM-008&v=2'},{kind:'shot',label:'front'},{kind:'cameraDrag'},{kind:'shot',label:'side'},{kind:'cameraZoom'},{kind:'shot',label:'detail'}]}]})
test('accepts anonymous three-view recipe',()=>assert.equal(validateManifest(specimen()).ok,true))
test('refuses credentials',()=>{const m=specimen();m.accounts={fixture:{playerId:'fixture'}};assert.equal(validateManifest(m).ok,false)})
test('refuses missing shot',()=>{const m=specimen();m.journeys[0].steps.pop();assert.equal(validateManifest(m).ok,false)})
test('refuses cross-origin path',()=>{const m=specimen();m.journeys[0].steps[0].path='//example.org';assert.equal(validateManifest(m).ok,false)})
test('refuses mutating interaction',()=>{const m=specimen();m.journeys[0].steps.push({kind:'click',selector:'button'});assert.equal(validateManifest(m).ok,false)})
