// Draw only the objects handled in the scene.
const Geometry = (() => {
 const add=(a,b,s=1)=>a.map((v,i)=>v+s*b[i]),sub=(a,b)=>add(a,b,-1),
 mul=(a,s)=>a.map(x=>x*s),dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0),
 cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a],
 unit=a=>mul(a,1/Math.max(Math.hypot(...a),1e-8)),
 inv=([x,y,z,w])=>[-x,-y,-z,w],
 qm=([x,y,z,w],[a,b,c,d])=>[w*a+x*d+y*c-z*b,w*b+y*d+z*a-x*c,w*c+z*d+x*b-y*a,w*d-x*a-y*b-z*c],
 rotate=(q,v)=>{const t=mul(cross(q,v),2);return add(add(v,t,q[3]),cross(q,t))};
 const I=[0,0,0,1],axes=[[1,0,0],[0,1,0],[0,0,1]];
 function sample(arr,t){
  const u=Math.min(1,Math.max(0,t))*(arr.length-1),i=Math.min(arr.length-2,u|0);
  return arr[i].map((a,j)=>a+(arr[i+1][j]-a)*(u-i))
 }
 function webgl(gl){
  const prog=gl.createProgram();
  const shader=(type,code)=>{
   const sh=gl.createShader(type);
   gl.shaderSource(sh,'#version 300 es\nprecision highp float;\n'+code);
   gl.compileShader(sh);
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
   gl.attachShader(prog,sh);gl.deleteShader(sh)
  };
  shader(gl.VERTEX_SHADER, 'layout(location=0) in vec3 p;layout(location=1) in vec3 n; uniform mat3 A;uniform vec3 C,V,rightV,upV,center;uniform vec2 scale;out vec3 N;void main(){vec3 v=A*p+C-center;gl_Position=vec4(scale*vec2(dot(v,rightV),dot(v,upV)),-dot(v,V)*.067,1.);N=normalize(transpose(inverse(A))*n);}');
  shader(gl.FRAGMENT_SHADER, 'in vec3 N;uniform vec3 V,color;out vec4 frag;void main(){vec3 n=normalize(N); vec3 L=normalize(vec3(-.45,.98,.52)+.45*V);float k=max(0.,dot(n,L));float h=pow(max(0.,dot(normalize(V+L),n)),18.);float rim=pow(1.-abs(dot(V,n)),3.);frag=vec4(color*(.69+.32*k+.07*n.y)+.075*h+.064*rim,1.);}');
  gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog));
  const loc={};for(const k of ['V','rightV','upV','center','scale','A','C','color'])loc[k]=gl.getUniformLocation(prog,k);
  function mesh(data){
   const vao=gl.createVertexArray();gl.bindVertexArray(vao);
   gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
   for(let k=0;k<2;k++){gl.enableVertexAttribArray(k);gl.vertexAttribPointer(k,3,gl.FLOAT,false,24,k*12)}
   return {vao,n:data.length/6}
  }
  function shape(){
   let data=[];
   const v=(p,n=p)=>data.push(...p,...n);
   for(let j=0;j<24;j++){
    const at=a=>[Math.cos(a*Math.PI/12),0,Math.sin(a*Math.PI/12)],a=at(j),b=at(j+1);
     for(let sign of [-1,1]){
      let c=[0,sign,0];v(c,c);v(add(a,c),c);v(add(b,c),c)
     }
     for(const [d,r]of [[a,1],[a,-1],[b,1],[b,1],[a,-1],[b,-1]])v(add(d,[0,r,0]),d)
   }
   return mesh(data)
  }
  let cube=[];
  for(let i=0;i<3;i++)for(let s of [-1,1])for(const [x,y]of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]){
   const p=[];p[i]=s;p[(i+1)%3]=x;p[(i+2)%3]=y;cube.push(...p,...mul(axes[i],s))
  }
  const cyl=shape(),box=mesh(cube);
  function solid(geo,c,basis,sz,col){
   gl.bindVertexArray(geo.vao);gl.uniform3fv(loc.C,c);gl.uniform3fv(loc.color,col);
   gl.uniformMatrix3fv(loc.A,false,basis.flatMap((v,i)=>mul(v,sz[i])));gl.drawArrays(gl.TRIANGLES,0,geo.n)
  }
  const draw=(geo,c,q,sz,col)=>solid(geo,c,axes.map(x=>rotate(q,x)),sz,col);
  const base=[.29,.56,.56],dark=[.105,.245,.27],mint=[.45,.8,.72],gold=[.96,.64,.29];
  function prop({shape,xyz_xyzw,parameter},t){
   const a=sample(xyz_xyzw,t),q=unit(a.slice(3)),center=a.slice(0,3);
   const at=(m,p,sz,c)=>draw(m,add(center,rotate(q,p)),q,sz,c);
   if(shape==='cup'){
    at(cyl,[0,0,0],[.036,.054,.036],mint);at(cyl,[0,.052,0],[.037,.003,.037],gold);at(cyl,[0,.055,0],[.032,.0006,.032],base)
   }else if(shape==='stand'){
    const h=parameter;at(cyl,[0,h-.012,0],[.104,.012,.104],gold);at(cyl,[0,h/2-.011,0],[.02,h/2-.012,.02],base);at(cyl,[0,.012,0],[.105,.012,.105],base)
   }else if(shape==='seat'){
    at(box,[0,-.018,0],[.2,.018,.18],gold);for(let x of [-.157,.157])for(let z of [-.149,.149])at(box,[x,-.23,z],[.013,.22,.013],dark)
   }else if(shape==='artcase'){
    at(box,[0,-.197,0],[.151,.113,.05],base);
    for(let x of [-.073,.073]){at(box,[x,-.041,0],[.009,.046,.015],dark);at(box,[x,-.197,0],[.012,.114,.051],dark)}
    at(box,[0,0,0],[.08,.014,.013],gold);at(box,[0,-.117,0],[.152,.008,.052],gold)
   }else if(shape==='table'){
    const h=parameter;at(box,[0,h-.016,0],[.28,.016,.16],gold);
    for(const x of [-.247,.247])for(const z of [-.13,.13])at(box,[x,h/2-.016,z],[.014,h/2-.016,.014],dark)
   }else if(shape==='tray'){
    at(box,[0,0,0],[.132,.005,.089],gold);
    for(const x of [-.128,.128])at(box,[x,.017,0],[.004,.017,.089],base);
    for(const z of [-.085,.085])at(box,[0,.01,z],[.124,.01,.004],base)
   }else if(shape==='box'){
    const w=.085+parameter;
    at(box,[0,.036,0],[w,.051,.075],gold);at(box,[0,.087,0],[w+.003,.009,.076],base);
    at(box,[0,.04,0],[.012,.058,.077],dark)
   }else if(shape==='case'){
    const w=.125+parameter;
    at(box,[0,-.012,0],[w,.061,.083],base);
    for(const x of [-w*.64,w*.64])at(box,[x,-.012,0],[.012,.064,.085],gold)
   }
  }
  return (view,props,t)=>{
   gl.useProgram(prog);gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.depthMask(true);
   for(const k of ['V','rightV','upV','center'])gl.uniform3fv(loc[k],view[k]);
   gl.uniform2fv(loc.scale,view.scale);
   for(const e of Object.values(props||{}))prop(e,t)
  }
 }
 return {add,sub,mul,dot,unit,cross,inv,qm,rotate,sample,webgl}
})();
