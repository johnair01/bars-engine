'use strict'
// Regression test for the mesh in an orthographic side view. No canvas or storage.
const {lab}=require('./face.cjs')
const {max,min,abs,atan2,PI}=Math
function inspect(m){
 const {noseAt:n,nose:target,height:H,mouthAt:mouth}=m.p
 const end=(n+.58*(mouth-n))*H
 const skin=m.objs.find(s=>s.group==='skin')
 const axis=skin.v.filter(v=>v[0]===0).map(([,y,z])=>[-y,z]).sort((a,b)=>a[0]-b[0])
 const band=axis.filter(([d])=>d>=0&&d<=end)
 const peak=band.reduce((u,v)=>u[1]>v[1]?u:v)
 const root=band.filter(([d])=>d<.09*H).reduce((u,v)=>u[1]<v[1]?u:v)
 function at(d){
  let i=1
  while(axis[i][0]<d)i++
  const [a,b]=axis[i-1],[c,e]=axis[i]
  return b+(e-b)*(d-a)/(c-a)
 }
 const knots=[[0,at(0)],...band.filter(([d])=>d>0&&d<end),[end,at(end)]]
 let reversal=0,excess=0,turn=0
 const slope=(u,v)=>atan2(v[1]-u[1],v[0]-u[0])
 let top=-Infinity,bottom=Infinity
 for(let i=0;i<knots.length;i++){
  const [d,z]=knots[i]
  if(d>=root[0]&&d<=peak[0]){top=max(top,z);reversal=max(reversal,top-z)}
  if(d>=peak[0]){bottom=min(bottom,z);reversal=max(reversal,z-bottom)}
  if(i>0&&i<knots.length-1)
   turn=max(turn,abs(slope(knots[i],knots[i+1])-slope(knots[i-1],knots[i]))*180/PI)
 }
 // On each interval the difference between a projected edge and the
 // midline is linear. Its maximum must occur at an endpoint of one of
 // the segments. Include the actual mesh vertices and both quad diagonals.
 const bins=new Int32Array(skin.v.length).fill(-1)
 for(let i=0;i<skin.v.length;i++){
  const [,y,z]=skin.v[i],d=-y
  if(d>end){bins[i]=knots.length;continue}
  if(d<0)continue
  let j=1
  while(knots[j][0]<d)j++
  bins[i]=j
  const [a,b]=knots[j-1],[c,e]=knots[j]
  excess=max(excess,z-b-(e-b)*(d-a)/(c-a))
 }
 function compare(i,j){
  if(bins[i]===bins[j])return
  if(bins[i]>bins[j]){const tmp=i;i=j;j=tmp}
  const [,y0,z0]=skin.v[i],[,y1,z1]=skin.v[j]
  for(let k=max(0,bins[i]);k<bins[j];k++){
   const [d,z]=knots[k]
   excess=max(excess,z0+(z1-z0)*(d+y0)/(y0-y1)-z)
  }
 }
 for(const face of skin.f)for(let i=0;i<face.length;i++)for(let j=i+1;j<face.length;j++)compare(face[i],face[j])
 return {reversal_W:reversal,side_excess_W:excess,tip_error_W:abs(peak[1]-target),
  tip_height_error_H:abs(peak[0]/H-n),max_turn_deg:turn}
}
function* sweep(full){
 const step=full?1:25
 for(let z=115;z<=300;z+=step)yield {nose:z/1000}
 for(let d=160;d<=405;d+=step)yield {nose:.115,noseAt:d/1000}
 for(let w=62;w<=154;w+=step)yield {nose:.115,bridge:w/100}
 if(!full){yield {nose:.3};yield {nose:.115,noseAt:.405};yield {nose:.115,bridge:1.54};return}
 for(const nose of [.115,.13,.16,.20,.231,.30])
 for(const noseAt of [.16,.212,.28,.34,.405])
 for(const bridge of [.62,1,1.54])
 for(const height of [.76,1.28])
 for(const mouthAt of [.50,.76])
 for(const more of [{},{socket:.052,orbitZ:.052,cheek:.058,lip:.025,eyeX:.431,eyeW:.635},
  {socket:.135,orbitZ:-.052,cheek:-.051,lip:0,eyeX:.622,eyeW:.31}])
  yield {nose,noseAt,bridge,height,mouthAt,...more}
}
if(require.main===module){
 const maxima={},at={}
 let count=0
 for(const p of sweep(process.argv.includes('--full'))){
  const r=inspect(lab.build(p))
  for(const [k,v] of Object.entries(r)){
   if(!Number.isFinite(v))throw Error('Nonfinite result '+k)
   if(!(k in maxima)||v>maxima[k]){maxima[k]=v;at[k]=p}
  }
  count++
 }
 console.log(JSON.stringify({count,minimum:inspect(lab.build({nose:.115})),maxima,at},null,2))
 const thresholds={reversal_W:1e-6,side_excess_W:1e-6,tip_error_W:.00005,tip_height_error_H:.001,max_turn_deg:18}
 for(const [k,v] of Object.entries(thresholds))if(maxima[k]>v)throw Error('Regression: '+k)
}
module.exports={inspect,sweep}
