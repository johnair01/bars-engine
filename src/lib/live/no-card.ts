/** A live 3D page stops at "Error creating WebGL context" in a browser with no graphics card, which is most agent browsers
 * and some phones. This script goes first in every live HTML page. When a page's import map names three.js, it asks once
 * whether the browser has a card. With one, nothing changes. Without one, the map sends three.js to
 * /live/no-graphics-card-001/three.js, which draws on the processor, and moves the add-ons to the version that file uses.
 * The parser runs the observer before it reads a closed import map, so the change lands in time.
 * Ticket cmyc9oq0r03sr34gp5ji73rji. Wendell, 2026-12-31: "We don't do sandboxed we use the live pages". */
const SCRIPT = String.raw`(function(){var A="/live/no-graphics-card-001/three.js",D="/live/drawn-look-001/three.js",C=HTMLCanvasElement.prototype,G=C.getContext,has;
function card(){if(has===undefined){has=false;try{var g=G.call(document.createElement("canvas"),"webgl2");has=!!g;g=g&&g.getExtension("WEBGL_lose_context");if(g)g.loseContext()}catch(e){}}return has}
function map(s){var m,i;if(!s||s.nodeName!=="SCRIPT"||s.type!=="importmap"||s.seen)return;try{m=JSON.parse(s.textContent);i=m.imports}catch(e){return}
if(!i||!/three@|\/drawn-look-001\//.test(i.three))return;s.seen=1;if(card())return;
i.three=i[D]=A;for(var k in i)if(k!=="three"&&/\/three@[\d.]+\//.test(i[k]))i[k]=i[k].replace(/three@[\d.]+/,"three@0.170.0");s.textContent=JSON.stringify(m);
C.getContext=function(t){return /^webgl/.test(t)?G.apply(this,arguments)||{getExtension:function(){return null},getParameter:function(){return""},isContextLost:function(){return false}}:G.apply(this,arguments)};
document.documentElement.setAttribute("data-no-graphics-card","")}
var o=new MutationObserver(function(l){l.forEach(function(r){map(r.target);map(r.target.parentNode);r.addedNodes.forEach(map)})});
o.observe(document,{childList:true,subtree:true,characterData:true});addEventListener("DOMContentLoaded",function(){o.disconnect()})})()`

export const NO_CARD_SHIM = '<script>' + SCRIPT.replace(/\n/g, '') + '</script>'
