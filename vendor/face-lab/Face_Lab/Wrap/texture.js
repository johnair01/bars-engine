// Bake native iris pigments in the same UV orientation as the exported GLB.
async function FittedGLB(solver,result,save){
 const model=solver.appearance(result)
 async function irisPNG(m){
  const n=256,stride=1+3*n,raw=new Uint8Array(stride*n)
  const rgb=m.c.map(c=>c.map(x=>Math.max(0,Math.min(255,x*255))))
  const uv=m.uv.map(([u,v])=>[u*n-.5,(1-v)*n-.5])
  // Extend the outer ring colour beyond the disc for bilinear sampling.
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)raw.set(rgb.at(-1),stride*y+1+x*3)
  function triangle(i,j,k){
   const [[x,y],[b,d],[e,f]]=[uv[i],uv[j],uv[k]]
   const u=b-x,v=d-y,w=e-x,z=f-y,det=u*z-v*w
   if(Math.abs(det)<1e-9)return
   const a=rgb[i],s=rgb[j],t=rgb[k]
   const x0=Math.max(0,Math.ceil(Math.min(x,b,e))),x1=Math.min(n-1,Math.max(x,b,e))
   const y0=Math.max(0,Math.ceil(Math.min(y,d,f))),y1=Math.min(n-1,Math.max(y,d,f))
   for(let py=y0;py<=y1;py++)for(let px=x0;px<=x1;px++){
    const l=((px-x)*z-(py-y)*w)/det,h=((py-y)*u-(px-x)*v)/det
    if(l< -1e-7||h< -1e-7||l+h>1.0000001)continue
    for(let c=0;c<3;c++)raw[py*stride+1+px*3+c]=Math.round(a[c]*(1-l-h)+s[c]*l+t[c]*h)
   }
  }
  for(const f of m.f)for(let j=2;j<f.length;j++)triangle(f[0],f[j-1],f[j])
  // A small RGB PNG writer shared by the standalone page and Node.
  const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))
  const compressed=new Uint8Array(await new Response(stream).arrayBuffer())
  const bytes=new Uint8Array(57+compressed.length),view=new DataView(bytes.buffer)
  bytes.set([137,80,78,71,13,10,26,10])
  let pos=8
  function chunk(type,data){
   view.setUint32(pos,data.length)
   bytes.set(new TextEncoder().encode(type),pos+4)
   bytes.set(data,pos+8)
   let crc=-1
   for(let i=pos+4;i<pos+8+data.length;i++){
    crc^=bytes[i]
    for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
   }
   view.setUint32(pos+8+data.length,~crc)
   pos+=12+data.length
  }
  const header=new Uint8Array(13),dims=new DataView(header.buffer)
  dims.setUint32(0,n);dims.setUint32(4,n);header.set([8,2],8)
  chunk('IHDR',header);chunk('IDAT',compressed);chunk('IEND',new Uint8Array())
  return bytes
 }
 const objs=await Promise.all(model.objs.map(async m=>
  m.group==='iris'&&m.uv?{...m,png:await irisPNG(m)}:m))
 return save.glb({...model,world:result.world,objs})
}
if(typeof module!=='undefined')module.exports=FittedGLB;
