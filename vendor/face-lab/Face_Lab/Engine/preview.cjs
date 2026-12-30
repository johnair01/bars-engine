'use strict'
// Use the same mesh rasterizer as the viewer. No browser or canvas library required.
const zlib=require('node:zlib')
const paint=require('./paint.js')((width,height)=>{
 const can={width,height}
 can.getContext=()=>({createImageData:()=>({data:new Uint8ClampedArray(width*height*4)}),putImageData:img=>{can.data=img.data}})
 return can
})
const u32=x=>{const b=Buffer.alloc(4);b.writeUInt32BE(x>>>0);return b}
function chunk(name,body){
 const bytes=Buffer.concat([Buffer.from(name),body])
 let crc=-1
 for(const b of bytes){
  crc^=b
  for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
 }
 return Buffer.concat([u32(body.length),bytes,u32(~crc)])
}
const poses=[[0,0],[45,0],[90,0],[-38,38],[0,-32],[55,-23]]
function preview(m){
 const w=404,h=498,W=3*w,H=h*2,stride=1+3*W,raw=Buffer.alloc(stride*H)
 for(const [i,[yaw,pitch]] of poses.entries()){
  const ctx={save(){},restore(){},drawImage(can){
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const out=(y+Math.floor(i/3)*h)*stride+(x+i%3*w)*3+1
    for(let c=0;c<3;c++){
     let sum=0
     for(const k of [0,1,2*w,2*w+1]){
      const pos=(4*y*w+2*x+k)*4
      sum+=can.data[pos+3]?can.data[pos+c]:[238,242,247][c]
     }
     raw[out+c]=Math.round(sum/4)
    }
   }
  }}
  paint.render(ctx,m,{width:w,height:h,yaw,pitch,ss:2,mode:i<3?'color':'clay',scale:m.p.ears?Math.min(466/(m.p.maskTop+.034+m.p.height),370/(2.32+2.32*m.p.earLength)):i<3?Math.min(173,476/(1.76+m.p.height)):183,center:m.p.ears?[0,((m.p.maskTop??1.76)-m.p.height)*.5,-.71]:[0,i<3?((m.p.maskTop??1.76)-m.p.height)*.5:-.18,yaw?(i<3?-.381:-.24):0]})
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([u32(W),u32(H),Buffer.from([8,2,0,0,0])])),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}
module.exports=preview
module.exports.poses=poses
