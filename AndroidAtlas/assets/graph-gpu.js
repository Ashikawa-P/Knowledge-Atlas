/* Kanji Atlas: batched WebGL graph. Geometry stays in GPU buffers; only camera uniforms
   change while navigating. No per-node JS rendering, depth sorting or label rasterizing. */
(function(root){
 'use strict';
 const TILE=48,COLS=42,PER=42*42;
 const CORNERS=[-1,-1,1,-1,-1,1,-1,1,1,-1,1,1];
 const EDGE_CORNERS=[0,-1,0,1,1,-1,1,-1,0,1,1,1];
 const camera=`
 uniform vec3 u_target,u_right,u_up,u_forward;
 uniform vec2 u_view;
 uniform float u_distance,u_focal,u_size,u_depth,u_dpr,u_radius;
 vec3 cameraPos(vec3 p){
   vec3 q=p-u_target;
   return vec3(dot(q,u_right),dot(q,u_up),u_distance-dot(q,u_forward));
 }
 float fade(float z){
   return mix(1.,clamp(.24+1.05*(u_distance/max(z,1.5)-.55),.19,1.),u_depth);
 }
 vec2 screen(vec3 p){return p.xy*u_focal/max(p.z,1.5);}
 `;
 const nodeVert=`
 precision highp float;
 attribute vec3 a_pos;
 attribute vec2 a_corner,a_uv;
 attribute float a_component;
 attribute vec4 a_color;
 attribute vec2 a_style;
 uniform vec2 u_tile;
 varying vec2 v_disc,v_uv;
 varying vec3 v_color;
 varying vec4 v_style;
 varying float v_radius;
 `+camera+`
 void main(){
   vec3 p=cameraPos(a_pos);
   float active=a_style.y;
   float r=clamp(u_focal/max(p.z,1.5)*u_radius*u_size,2.4*u_size,70.*u_size);
   r=mix(r,max(u_radius>2.?22.:7.,r),active);
   float outer=r+mix(1.0,5.0,active);
   vec2 offset=a_corner*outer;
   vec2 xy=(screen(p)+offset)*2./u_view;
   // Monotonic depth, near points occlude farther points; selected glyph is foreground.
   float depth=1.-3./max(p.z,1.5);
   gl_Position=vec4(xy,mix(depth,-.999,active),1.);
   if(p.z<=1.5)gl_Position=vec4(3.,3.,1.,1.);
   v_disc=offset/r;
   v_uv=a_uv+vec2(v_disc.x,-v_disc.y)*u_tile/2.15;
   v_color=a_color.rgb;
   v_style=vec4(a_color.a*mix(fade(p.z),1.,active),a_component,active,a_style.x);
   v_radius=r;
 }`;
 const nodeFrag=`
 precision highp float;
 uniform sampler2D u_atlas;
 uniform float u_glyphs,u_dpr,u_labelMin;
 varying vec2 v_disc,v_uv;
 varying vec3 v_color;
 varying vec4 v_style;
 varying float v_radius;
 void main(){
   float d=length(v_disc),aa=max(.013,.65/(v_radius*u_dpr));
   float disc=1.-smoothstep(1.-aa,1.+aa,d);
   float active=v_style.z;
   float ringWidth=mix(clamp(v_radius*.15,.7,2.5),max(1.7,v_radius*.13),active)/v_radius;
   float ring=smoothstep(1.-ringWidth-aa,1.-ringWidth+aa,d)*disc;
   if(v_style.y>.5&&active<.5){
     float angle=atan(v_disc.y,v_disc.x);
     ring*=step(.34,fract(angle*7./6.2831853+1.));
   }
   vec3 bg=mix(vec3(.09,.114,.157),vec3(.11,.165,.188),v_style.y);
   bg=mix(bg,vec3(.125,.149,.2),active);
   vec3 col=mix(bg,v_color,ring/max(disc,.001));
   // Labels too small to read are skipped. The node stays visible/pickable.
   float text=0.;
   if(u_glyphs>.5&&(v_radius>=u_labelMin||active>.5)&&abs(v_disc.x)<1.02&&abs(v_disc.y)<1.02)
     text=texture2D(u_atlas,v_uv).a;
   col=mix(col,vec3(.91,.929,.949),text*(1.-ring));
   float halo=active*(1.-smoothstep(.45,1.2,abs((d-1.)*v_radius-4.)))*.65;
   float a=max(disc,halo)*v_style.x;
   if(a<.018)discard;
   col=mix(col,v_color,step(disc,halo));
   gl_FragColor=vec4(col*a,a);
 }`;
 const edgeVert=`
 precision highp float;
 attribute vec3 a_start,a_end;
 attribute vec2 a_corner;
 attribute vec4 a_color;
 attribute vec2 a_style;
 uniform float u_strength;
 varying vec4 v_color;
 varying vec2 v_dash;
 `+camera+`
 void main(){
   vec3 a=cameraPos(a_start),b=cameraPos(a_end);
   if(a.z<1.5&&b.z<1.5){gl_Position=vec4(3.,3.,1.,1.);v_color=vec4(0.);v_dash=vec2(0.);return;}
   if(a.z<1.5)a=mix(a,b,(1.5-a.z)/(b.z-a.z));
   if(b.z<1.5)b=mix(b,a,(1.5-b.z)/(a.z-b.z));
   vec2 p=screen(a),q=screen(b),diff=q-p;
   float len=max(length(diff),.01);
   vec2 normal=vec2(-diff.y,diff.x)/len;
   float width=a_style.x;
   vec2 xy=mix(p,q,a_corner.x)+normal*a_corner.y*width*.5;
   if(a_corner.x>=2.){
     bool reverse=a_corner.x>=4.;
     vec2 unit=diff/len*(reverse?-1.:1.);
     vec2 endpoint=reverse?p:q;
     float z=reverse?a.z:b.z;
     float radius=clamp(u_focal*u_radius*u_size/z,2.4*u_size,70.*u_size);
     bool base=mod(a_corner.x,2.)>0.5;
     xy=endpoint-unit*(radius+2.+(base?7.:0.))+normal*a_corner.y*3.5;
     if(len<radius+14.)xy=vec2(999999.);
   }
   gl_Position=vec4(xy*2./u_view,0.,1.);
   float alpha=clamp(a_color.a*(fade(a.z)+fade(b.z))*.5*u_strength/.55,0.,1.);
   v_color=vec4(a_color.rgb*alpha,alpha);
   v_dash=vec2(a_corner.x*len,a_corner.x>=2.?0.:a_style.y);
 }`;
 const edgeFrag=`
 precision highp float;
 varying vec4 v_color;
 varying vec2 v_dash;
 void main(){
   if(v_dash.y>.5&&mod(v_dash.x,8.)>4.)discard;
   gl_FragColor=v_color;
 }`;
 function shader(gl,type,src){
   const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
   if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const msg=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(msg);}
   return s;
 }
 function program(gl,vert,frag,attrs,uniforms){
   const p=gl.createProgram(),v=shader(gl,gl.VERTEX_SHADER,vert),f=shader(gl,gl.FRAGMENT_SHADER,frag);
   gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);gl.deleteShader(v);gl.deleteShader(f);
   if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
   const a={},u={};for(const k of attrs)a[k]=gl.getAttribLocation(p,'a_'+k);
   for(const k of uniforms)u[k]=gl.getUniformLocation(p,'u_'+k);
   return {p,a,u};
 }
 const cameraUniforms=['target','right','up','forward','view','distance','focal','size','depth','dpr','radius'];
 const rgb=s=>[parseInt(s.slice(1,3),16)/255,parseInt(s.slice(3,5),16)/255,parseInt(s.slice(5,7),16)/255];
 class Renderer{
   constructor(canvas,nodes,edges,variants,pages,tile=TILE,cols=COLS){
     const per=cols*cols;this.tile=tile;
     this.canvas=canvas;this.nodes=nodes;this.edges=edges;this.variants=variants;this.pages=pages;
     const gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true,depth:true,stencil:false,preserveDrawingBuffer:false,powerPreference:'high-performance'});
     if(!gl)throw Error('WebGL unavailable');
     if(gl.getParameter(gl.MAX_TEXTURE_SIZE)<cols*tile)throw Error('Texture size unsupported');
     this.gl=gl;
     this.node=program(gl,nodeVert,nodeFrag,['pos','corner','uv','component','color','style'],[...cameraUniforms,'tile','glyphs','atlas','labelMin']);
     this.edge=program(gl,edgeVert,edgeFrag,['start','end','corner','color','style'],[...cameraUniforms,'strength']);
     this.nodeBatches=[];this.edgeBatches=[];
     const make=(arr,usage)=>{const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,arr,usage||gl.STATIC_DRAW);return b;};
     for(let pi=0,start=0;start<nodes.length;pi++,start+=per){
       const page=pages[pi],count=Math.min(per,nodes.length-start),geometry=new Float32Array(count*6*8),styles=new Float32Array(count*6*6);
       for(let j=0;j<count;j++){
         const n=nodes[start+j],cx=(j%cols*tile+tile/2)/page.width,cy=(Math.floor(j/cols)*tile+tile/2)/page.height;
         for(let k=0;k<6;k++){const o=(j*6+k)*8;geometry.set(n.p,o);geometry[o+3]=CORNERS[k*2];geometry[o+4]=CORNERS[k*2+1];geometry[o+5]=cx;geometry[o+6]=cy;geometry[o+7]=n.j?0:1;}
       }
       const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,page);
       gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
       gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
       this.nodeBatches.push({start,count,page,geometry:make(geometry),styles,styleBuffer:make(styles,gl.DYNAMIC_DRAW),tex});
     }
     for(const [list,variant] of [[edges,false],[variants,true]]){
       const geometry=new Float32Array(list.length*12*8),styles=new Float32Array(list.length*12*6);
       for(let j=0;j<list.length;j++){const [a,b,id,direction]=list[j];const corners=[...EDGE_CORNERS,2,0,3,-1,3,1,...(direction==='undirected'?[4,0,5,-1,5,1]:[2,0,2,0,2,0])];for(let k=0;k<12;k++){const o=(j*12+k)*8;geometry.set(nodes[a].p,o);geometry.set(nodes[b].p,o+3);geometry[o+6]=corners[k*2];geometry[o+7]=corners[k*2+1];}}
       this.edgeBatches.push({list,variant,geometry:make(geometry),styles,styleBuffer:make(styles,gl.DYNAMIC_DRAW)});
     }
     this.revision=-1;this.styleUploads=0;this.drawCalls=0;this.frames=0;
   }
   static loadPages(){return Promise.all([0,1].map(i=>new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Glyph atlas missing'));img.src='atlas-'+i+'.png';})))}
   setStyles(s){
     if(this.revision===s.revision)return;
     this.revision=s.revision;
     const gl=this.gl,colors=s.colors,dist=s.distances,nodeStyles=this.nodes.map((n,i)=>{
       const level=dist?dist[i]:-1,active=i===s.selected;
       const opacity=dist?(level===0?1:level===1?.94:level===2?.58:level===3?.34:.13):.88;
       return [...rgb(s.showLearning?colors[i]:active?'#bcf7e5':level===1?'#a2d8ca':n.j?'#acb8c8':'#86b4a9'),opacity,0,active?1:0];
     });
     for(const b of this.nodeBatches){
       for(let j=0;j<b.count;j++)for(let k=0;k<6;k++)b.styles.set(nodeStyles[b.start+j],(j*6+k)*6);
       gl.bindBuffer(gl.ARRAY_BUFFER,b.styleBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,b.styles);
     }
     for(const batch of this.edgeBatches){
       const {variant,list,styles}=batch;
       for(let j=0;j<list.length;j++){
         const [a,b]=list[j],tier=dist?Math.min(dist[a]<0?999:dist[a],dist[b]<0?999:dist[b]):9;
         const col=rgb(s.showLearning?(s.relationColor?.(list[j][2])||"#9aa3b0"):variant?'#85b9ac':tier===0?'#b8e3d8':tier===1?'#819d9f':'#a0a9b9');
         const opacity=(dist?(tier===0?.85:tier===1?.37:tier===2?.18:.04):.22)*(variant?.77:1);
         const row=[...col,opacity,tier===0?1.7:tier===1?1.1:.65,variant?1:0];
         for(let k=0;k<12;k++)styles.set(row,(j*12+k)*6);
       }
       gl.bindBuffer(gl.ARRAY_BUFFER,batch.styleBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,styles);
     }
     this.styleUploads++;
   }
   uniforms(p,s){
     const gl=this.gl,u=p.u;gl.uniform3fv(u.target,s.target);gl.uniform3fv(u.right,s.basis[0]);gl.uniform3fv(u.up,s.basis[1]);gl.uniform3fv(u.forward,s.basis[2]);
     gl.uniform2f(u.view,s.W,s.H);gl.uniform1f(u.distance,s.distance);gl.uniform1f(u.focal,s.F);gl.uniform1f(u.size,s.size);gl.uniform1f(u.depth,s.showDepth?1:0);gl.uniform1f(u.dpr,s.dpr);gl.uniform1f(u.radius,s.nodeRadius||1.25);
   }
   attrs(p,buffer,definitions,stride){
     const gl=this.gl;gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
     for(const [k,count,offset] of definitions){const a=p.a[k];if(a<0)continue;gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,count,gl.FLOAT,false,stride*4,offset*4);}
   }
   dispose(){
     const gl=this.gl;
     for(const b of [...this.nodeBatches,...this.edgeBatches]){gl.deleteBuffer(b.geometry);gl.deleteBuffer(b.styleBuffer);if(b.tex)gl.deleteTexture(b.tex)}
     gl.deleteProgram(this.node.p);gl.deleteProgram(this.edge.p);
   }
   draw(s){
     const gl=this.gl;if(gl.isContextLost())return;
     this.setStyles(s);this.frames++;this.drawCalls=0;
     gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clearColor(0,0,0,0);gl.clearDepth(1);gl.depthMask(true);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
     gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.disable(gl.DEPTH_TEST);gl.depthMask(false);
     gl.useProgram(this.edge.p);this.uniforms(this.edge,s);gl.uniform1f(this.edge.u.strength,s.edgeStrength);
     for(const b of this.edgeBatches){if(b.variant&&!s.showVariants)continue;this.attrs(this.edge,b.geometry,[['start',3,0],['end',3,3],['corner',2,6]],8);this.attrs(this.edge,b.styleBuffer,[['color',4,0],['style',2,4]],6);gl.drawArrays(gl.TRIANGLES,0,b.list.length*12);this.drawCalls++;}
     for(let i=0;i<8;i++)gl.disableVertexAttribArray(i);
     gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.depthMask(true);
     gl.useProgram(this.node.p);this.uniforms(this.node,s);gl.uniform1f(this.node.u.glyphs,s.showGlyphs?1:0);gl.uniform1i(this.node.u.atlas,0);gl.uniform1f(this.node.u.labelMin,s.labelMin||4.5);
     for(const b of this.nodeBatches){gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,b.tex);gl.uniform2f(this.node.u.tile,this.tile/b.page.width,this.tile/b.page.height);this.attrs(this.node,b.geometry,[['pos',3,0],['corner',2,3],['uv',2,5],['component',1,7]],8);this.attrs(this.node,b.styleBuffer,[['color',4,0],['style',2,4]],6);gl.drawArrays(gl.TRIANGLES,0,b.count*6);this.drawCalls++;}
     // Disable vertex arrays: programs may reuse different locations.
     for(let i=0;i<8;i++)gl.disableVertexAttribArray(i);
   }
 }
 root.AtlasGPU=Renderer;
})(window);
