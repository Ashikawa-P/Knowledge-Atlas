/* Kanji Atlas — structural data derived from KanjiVG © Ulrich Apel, CC BY-SA 3.0
   https://kanjivg.tagaini.net/ */
'use strict';
const $=id=>document.getElementById(id);
const canvas=$('graph'),gpuCanvas=$('gpuGraph'),view=$('viewport');
let ctx=null,gpu=null,glyphPages=null,styleRevision=0,styleCache=null,screen='map',navigationUntil=0,projectionValid=false;
const initialDetails=$('details').innerHTML;
let kanjiGraph=null,kanjiPages=null,currentNet=null,graphEpoch=0,tileSize=48,tileCols=42,nodeRadius=1.25;
const L=KanjiLearning;
let learning=L.fresh(),showLearning=true,relationLevels=new Map(),relationsById=new Map();
const relationLabel=r=>{const count=isKanji()&&r.kind==="besteht aus"?kanjiGraph?.decompositions?.[r.source]?.parts?.find(p=>p.c===r.target)?.count:0;return r.kind+(count>1?" (×"+count+")":"")};
const relationColor=id=>relationLevels.get(id)?.color||L.levels[0].color;
const isKanji=()=>currentNet?.id==="kanji";
const nodeLevel=i=>L.getLevel(learning,nodes[i].c);
const nodeColor=i=>nodeLevel(i).color;
let manuallyKnown=Object.create(null),kanjiIcon="字";
const levelLabel=i=>manuallyKnown[nodes[i].c]?"Beherrscht":nodeLevel(i).label;
function notice(message,error=false){
 const el=$('learningNotice');el.textContent=message;el.hidden=!message;el.classList.toggle('error',error);
}
function updateLearning(data){
 const next=L.fresh(),ranks=new Map(),relRanks=new Map();
 const record=(map,id,rank)=>{if(id)map.set(id,map.has(id)?Math.min(map.get(id),rank):rank)};
 const rankOf=card=>Math.min(5,Math.max(0,L.levels.findIndex(l=>l.id===card.level)));
 const capsuleRanks=new Map(Object.entries(data.items||{}).filter(([id,item])=>item.kind==='capsule'&&data.groups[item.anchor]?.capsule&&data.cards[id]?.reviews>0).map(([id,item])=>[item.anchor,rankOf(data.cards[id])]));
 for(const [id,item] of Object.entries(data.items||{})){
  const card=data.cards[id];if(!card||item.modeHidden&&!card.reviews)continue;
  const rank=item.merged&&capsuleRanks.has(item.anchor)?capsuleRanks.get(item.anchor):rankOf(card);
  if(item.kind==='expression')record(ranks,item.answer,rank);
  else if(item.kind==='relation')record(relRanks,item.relationId,rank);
  else if(item.kind==='meaning')record(ranks,item.anchor,rank);
 }
 for(const [c,rank] of ranks)next.assessments[c]={level:L.levels[rank].id,updatedAt:data.now};
 relationLevels=new Map([...relRanks].map(([id,rank])=>[id,L.levels[rank]]));
 manuallyKnown=data.known||Object.create(null);
 for(const [c,at] of Object.entries(manuallyKnown))next.assessments[c]={level:L.levels[5].id,updatedAt:at};
 learning=next;styleRevision++;renderDetails();if(!$('results').hidden)search();updateFocusPill();invalidate();
}
function connected(c){return [...(data?.out?.[c]||[]),...(data?.incoming?.[c]||[])];}
function legend(){
 $('learningLegend').innerHTML=L.levels.slice(0,6).map((l,i)=>'<span class="learning-key" title="'+esc(l.label+' – '+l.description)+'"><i style="--state-color:'+l.color+'"></i><span>'+esc(l.label)+'</span></span>').join('');
 $('learningLegend').hidden=!showLearning;
}
function starterNodes(){
 // A structural leaf has no named descendants directly connected as components.
 // Incoming compound edges and variant links do not disqualify a leaf.
 return nodes.map((n,i)=>i).filter(i=>parts[i]?.length===0&&data.decompositions[nodes[i].c]?.status==='base')
  .sort((a,b)=>parents[b].length-parents[a].length||nodes[a].c.localeCompare(nodes[b].c,'ja'));
}
function updateQuick(){
 const quick=$('quick');if(!quick||!data)return;
 const leaves=starterNodes();if(currentNet&&!leaves.length)leaves.push(...nodes.map((_,i)=>i));
 const note=$('starterSummary');if(note)note.textContent=currentNet?leaves.length+' Ausdrücke':leaves.length+' Einstiegszeichen';
 quick.innerHTML=leaves.map(i=>{
   const n=nodes[i],warning='';
   return '<button class="state-colored" style="--state-color:'+nodeColor(i)+'" data-node="'+i+'" title="'+esc(noteLabel(n.c)+' · '+levelLabel(i))+'" aria-label="'+esc(noteLabel(n.c)+' · '+levelLabel(i))+'">'+glyphHTML(n.c)+'</button>';
 }).join('');
}
function updateFocusPill(){
 const pill=$('focusPill');pill.hidden=selected<0;
 if(selected<0){$('focusText').textContent='';pill.style.removeProperty('--state-color');return}
 pill.style.setProperty('--state-color',showLearning?nodeColor(selected):'#94d9cb');
 $('focusText').textContent=noteLabel(nodes[selected].c);
}

const fallbackGlyphs=new Map();
const glyphPath=c=>'glyph-'+c.codePointAt(0).toString(16)+'.svg';
const noteLabel=c=>nodes[index.get(c)]?.title||c;
function resolveReference(c){if(index.has(c))return c;if(currentNet){const hits=nodes.filter(n=>n.title===c);if(hits.length===1)return hits[0].c}return false}
const glyphHTML=c=>fallbackGlyphs.has(c)&&noteLabel(c)===c?'<img class="fallback-glyph" src="'+glyphPath(c)+'" alt="'+esc(c)+'">':esc(noteLabel(c));
let data,nodes=[],edges=[],variants=[],adj=[],parts=[],parents=[],forms=[],index=new Map(),atlas=[],W=0,H=0,dpr=1,F=1,selected=-1,distances=null,focusIndex=-1,projected=[],order=[],frame=0,dirty=false,anim=null;
let yaw=.44,pitch=-.16,distance=300,target=[0,0,0],fitDistance=300,extent=100;
let size=1,edgeStrength=.55,showVariants=true,showGlyphs=true,showDepth=true;
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)),fmt=n=>new Intl.NumberFormat('de-DE').format(n),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function invalidate(){dirty=true;projectionValid=false;if(screen==='map'&&!frame)frame=requestAnimationFrame(render)}
function resize(){
 if(screen!=='map')return;
 const r=view.getBoundingClientRect();if(r.width<1||r.height<1)return;
 W=r.width;H=r.height;dpr=Math.min(devicePixelRatio||1,gpu?1.5:1.15);
 const pw=Math.max(1,Math.round(W*dpr)),ph=Math.max(1,Math.round(H*dpr));
 if(gpu){if(gpuCanvas.width!==pw||gpuCanvas.height!==ph){gpuCanvas.width=pw;gpuCanvas.height=ph;}if(canvas.width!==1||canvas.height!==1){canvas.width=1;canvas.height=1;}}
 else if(canvas.width!==pw||canvas.height!==ph){canvas.width=pw;canvas.height=ph;}
 F=Math.min(W,H)*.99;fitDistance=extent*1.35/Math.sin(Math.atan(Math.min(W,H)/(2*F)));invalidate();
}
new ResizeObserver(resize).observe(view);
function activateCPU(){
 if(gpu)gpu.dispose();gpu=null;gpuCanvas.hidden=true;ctx=ctx||canvas.getContext('2d',{alpha:true});view.dataset.renderer='canvas2d';resize();invalidate();
}
function activateGPU(){
 try{if(gpu)gpu.dispose();gpu=new AtlasGPU(gpuCanvas,nodes,edges,variants,glyphPages,tileSize,tileCols);gpuCanvas.hidden=false;view.dataset.renderer='webgl';resize();invalidate();}
 catch(e){console.warn('WebGL renderer unavailable; using cached canvas renderer.',e.message);activateCPU();}
}
gpuCanvas.addEventListener('webglcontextlost',e=>{e.preventDefault();activateCPU()});
gpuCanvas.addEventListener('webglcontextrestored',()=>{if(glyphPages&&nodes.length)activateGPU()});
function drawTextTile(ctx,text,x,y,tile){
 const max=tile*.78;
 ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#edf3f7';
 let font=17;const use=n=>ctx.font='600 '+n+'px system-ui, AtlasJP, sans-serif';use(font);
 // Prefer a whole word or a balanced multi-line label over a cut in the middle.
 if(!text.includes(' ')&&Array.from(text).length<=16)while(font>11&&ctx.measureText(text).width>max)use(--font);
 const lines=[];let line='';
 for(const word of text.trim().split(/\s+/)){
  if(ctx.measureText(line+(line?' ':'')+word).width<=max){line+=(line?' ':'')+word;continue}
  if(line){lines.push(line);line=''}
  for(const ch of Array.from(word)){if(line&&ctx.measureText(line+ch).width>max){lines.push(line);line=''}line+=ch}
 }
 if(line)lines.push(line);
 const truncated=lines.length>3;lines.splice(3);
 if(truncated){let last=lines[2];while(last.length&&ctx.measureText(last+'…').width>max)last=last.slice(0,-1);lines[2]=last+'…'}
 lines.forEach((v,i)=>ctx.fillText(v,x+tile/2,y+tile/2+(i-(lines.length-1)/2)*(font+2)));
}
async function buildAtlas(epoch=graphEpoch){
 try{
  if(isKanji()&&nodes.length===kanjiGraph.nodes.length&&nodes.every((n,i)=>n.c===kanjiGraph.nodes[i].c&&n.title===n.c)){
   tileSize=48;tileCols=42;nodeRadius=10;if(!kanjiPages)kanjiPages=await AtlasGPU.loadPages();if(epoch!==graphEpoch)return;glyphPages=kanjiPages;
  }else if(currentNet){
   tileSize=96;tileCols=21;nodeRadius=12;
   glyphPages=[];const per=tileCols*tileCols;
   for(let at=0;at<nodes.length;at+=per){
    const count=Math.min(per,nodes.length-at),page=document.createElement('canvas');page.width=tileSize*tileCols;page.height=tileSize*Math.ceil(count/tileCols);
    const c=page.getContext('2d');for(let j=0;j<count;j++)drawTextTile(c,nodes[at+j].title,j%tileCols*tileSize,Math.floor(j/tileCols)*tileSize,tileSize);
    glyphPages.push(page);
   }
  }else{
   tileSize=48;tileCols=42;nodeRadius=1.25;
   if(!kanjiPages)kanjiPages=await AtlasGPU.loadPages();if(epoch!==graphEpoch)return;
   glyphPages=kanjiPages;
  }
  const per=tileCols*tileCols;
  atlas=nodes.map((_,i)=>({page:glyphPages[Math.floor(i/per)],x:(i%per%tileCols)*tileSize,y:Math.floor((i%per)/tileCols)*tileSize}));
  activateGPU();
 }catch(e){console.warn('Texture loading failed.',e.message);activateCPU();}
}
function basis(){const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);return [[cy,0,-sy],[sy*sp,cp,cy*sp],[sy*cp,-sp,cy*cp]]}
function setFocus(i){
 if(i===focusIndex)return;focusIndex=i;styleRevision++;
 if(i<0){distances=null;return}
 distances=new Int16Array(nodes.length).fill(-1);distances[i]=0;const queue=[i];for(let q=0;q<queue.length;q++){const j=queue[q];for(let n of adj[j])if(distances[n]===-1){distances[n]=distances[j]+1;queue.push(n)}}
}
function rebuildAdj(){adj=nodes.map(()=>[]);for(const [a,b] of showVariants?edges.concat(variants):edges){adj[a].push(b);adj[b].push(a)}focusIndex=-2;setFocus(selected)}
function depthAlpha(z){return showDepth?clamp(.24+1.05*(distance/z-.55),.19,1):1}
const DOT_CACHE=new Map();
function makeStyleCache(){
 if(styleCache?.revision===styleRevision)return styleCache;
 const ranks=new Uint8Array(nodes.length),colors=nodes.map((n,i)=>{ranks[i]=L.rank(learning,n.c);return nodeColor(i)});
 const groups=new Map(),nodeStyles=[];
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i],level=distances?distances[i]:-1,active=i===selected;
  nodeStyles.push({color:showLearning?colors[i]:active?'#bcf7e5':level===1?'#a2d8ca':n.j?'#acb8c8':'#86b4a9',alpha:distances?(level===0?1:level===1?.94:level===2?.58:level===3?.34:.13):.88});
 }
 for(const [list,variant] of [[edges,false],[variants,true]])for(const [a,b,rid,direction] of list){
  const tier=distances?Math.min(distances[a]<0?999:distances[a],distances[b]<0?999:distances[b]):9;
  const opacity=(distances?(tier===0?.85:tier===1?.37:tier===2?.18:.04):.22)*(variant?.77:1);
  const color=showLearning?relationColor(rid):variant?'#85b9ac':tier===0?'#b8e3d8':tier===1?'#819d9f':'#a0a9b9';
  const width=tier===0?1.7:tier===1?1.1:.65,key=[color,opacity,width,variant].join('|');
  let group=groups.get(key);if(!group){group={color,opacity,width,variant,list:[]};groups.set(key,group)}group.list.push(a,b,direction);
 }
 styleCache={revision:styleRevision,ranks,colors,nodeStyles,groups:[...groups.values()].sort((a,b)=>a.width-b.width)};return styleCache;
}
function project(){
 // Reuse projection objects. Only Canvas fallback and explicit hit-testing need CPU projection.
 if(projectionValid)return;
 const [right,up,forward]=basis(),tx=target[0],ty=target[1],tz=target[2];
 if(projected.length!==nodes.length)projected=nodes.map((_,i)=>({i}));
 for(let i=0;i<nodes.length;i++){
  const n=nodes[i],p=projected[i],x=n.p[0]-tx,y=n.p[1]-ty,z=n.p[2]-tz,vz=distance-(x*forward[0]+y*forward[1]+z*forward[2]);p.z=vz;
  if(vz<=1.5){p.visible=false;continue}
  const ratio=F/vz;p.x=W*.5+(x*right[0]+y*right[1]+z*right[2])*ratio;p.y=H*.5-(x*up[0]+y*up[1]+z*up[2])*ratio;p.r=clamp(ratio*nodeRadius*size,2.4*size,70*size);p.a=depthAlpha(vz);
  if(i===selected)p.r=Math.max(p.r,currentNet?22:7);
  p.visible=p.x>=-p.r-4&&p.x<=W+p.r+4&&p.y>=-p.r-4&&p.y<=H+p.r+4;
 }
 projectionValid=true;
}
function dotSprite(color,component){
 const key=color+'|'+component;
 if(DOT_CACHE.has(key))return DOT_CACHE.get(key);
 const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');
 x.beginPath();x.arc(32,32,28,0,Math.PI*2);x.fillStyle=component?'#1c2a30':'#171d28';x.fill();
 x.strokeStyle=color;x.lineWidth=4;if(component)x.setLineDash([12,9]);x.stroke();DOT_CACHE.set(key,c);return c;
}
function renderCPU(cache,moving){
 if(!ctx)return;
 project();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
 // Pre-grouped paths: zero color/rank/BFS work per camera frame.
 for(const g of cache.groups){
  if(g.variant&&!showVariants)continue;ctx.strokeStyle=g.color;ctx.globalAlpha=clamp(g.opacity*edgeStrength/.55*(showDepth?.78:1),0,1);ctx.lineWidth=g.width;ctx.setLineDash(g.variant?[4,4]:[]);ctx.beginPath();
  const list=g.list;
  for(let i=0;i<list.length;i+=3){const u=projected[list[i]],v=projected[list[i+1]];if(u.z<=1.5||v.z<=1.5)continue;if((u.x<0&&v.x<0)||(u.x>W&&v.x>W)||(u.y<0&&v.y<0)||(u.y>H&&v.y>H))continue;ctx.moveTo(u.x,u.y);ctx.lineTo(v.x,v.y);
   const arrow=(a,b)=>{const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);if(len<a.r+b.r+10)return;const x=b.x-dx/len*(b.r+2),y=b.y-dy/len*(b.r+2),ux=dx/len,uy=dy/len;ctx.moveTo(x-ux*7-uy*3,y-uy*7+ux*3);ctx.lineTo(x,y);ctx.lineTo(x-ux*7+uy*3,y-uy*7-ux*3)};
   arrow(u,v);if(list[i+2]==='undirected')arrow(v,u);
  }
  ctx.stroke();
 }
 ctx.setLineDash([]);
 order=projected.filter(p=>p.visible);if(!moving)order.sort((a,b)=>b.z-a.z);
 for(const p of order){
  const i=p.i,active=i===selected,r=p.r,s=cache.nodeStyles[i];ctx.globalAlpha=s.alpha*(active?1:p.a);
  const sprite=dotSprite(s.color,!nodes[i].j&&!active),w=r*64/28;
  ctx.drawImage(sprite,p.x-w/2,p.y-w/2,w,w);
  if(showGlyphs&&(r>=(isKanji()?(moving?6:4.5):16)||active)){
   const tile=atlas[i];if(tile){const w=r*2.15;ctx.drawImage(tile.page,tile.x,tile.y,tileSize,tileSize,p.x-w/2,p.y-w/2,w,w)}
   else {ctx.font=Math.max(5,r*1.2)+'px AtlasJP,sans-serif';ctx.fillStyle='#e9edf5';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(noteLabel(nodes[i].c),p.x,p.y+1)}
  }
 }
 if(selected>=0&&projected[selected]?.visible){const p=projected[selected];ctx.globalAlpha=.6;ctx.strokeStyle=cache.nodeStyles[selected].color;ctx.lineWidth=1;ctx.beginPath();ctx.arc(p.x,p.y,p.r+4,0,Math.PI*2);ctx.stroke()}
 ctx.globalAlpha=1;
}
function render(now){
 frame=0;if(!data||!W||!H||screen!=='map')return;
 if(anim){const t=clamp((now-anim.start)/420,0,1),e=1-Math.pow(1-t,3);distance=anim.fromDist+(anim.toDist-anim.fromDist)*e;target=anim.from.map((v,j)=>v+(anim.to[j]-v)*e);if(t===1)anim=null;dirty=true;projectionValid=false}
 if(!dirty&&!anim)return;dirty=false;
 const cache=makeStyleCache();
 if(gpu){gpu.draw({revision:styleRevision,colors:cache.colors,ranks:cache.ranks,relationColor,distances,selected,showLearning,showVariants,showGlyphs,showDepth,edgeStrength,size,W,H,dpr,F,distance,target,basis:basis(),nodeRadius,labelMin:isKanji()?4.5:16});}
 else renderCPU(cache,!!anim||pointers.size>0||now<navigationUntil);
 if(anim)invalidate();
}
function zoomAt(f,x=W*.5,y=H*.5){
 if(!data||!F)return;anim=null;
 const old=distance,next=clamp(old*f,5,fitDistance*5);
 const [right,up]=basis(),dx=(x-W/2)*(old-next)/F,dy=-(y-H/2)*(old-next)/F;
 target=target.map((v,i)=>v+right[i]*dx+up[i]*dy);distance=next;navigationUntil=performance.now()+140;invalidate();
}
function zoom(f){zoomAt(f)}
function fly(i){if(i<0)return;anim={start:performance.now(),from:[...target],to:[...nodes[i].p],fromDist:distance,toDist:Math.min(distance,currentNet?Math.max(65,F*nodeRadius/34):38)};invalidate()}
function reset(){if(!data)return;anim={start:performance.now(),from:[...target],to:[0,0,0],fromDist:distance,toDist:fitDistance};yaw=.44;pitch=-.16;choose(-1);invalidate()}
function chips(list,record=null){
 if(!list.length)return '<p class="none">—</p>';
 const details=new Map((record?.parts||[]).map(p=>[p.c,p]));
 return '<div class="chips">'+list.map(i=>{
  const n=nodes[i],p=details.get(n.c),count=p?.count||1;
  const label=(n.m.join(', ')||'Bestandteil')+' · '+levelLabel(i)+(count>1?' · '+count+'× vorhanden':'');
  return '<button class="chip state-colored'+(count>1?' repeated-chip':'')+'" style="--state-color:'+nodeColor(i)+'" data-node="'+i+'" title="'+esc(label)+'" aria-label="'+esc(noteLabel(n.c)+' · '+label)+'">'+glyphHTML(n.c)+(count>1?'<small class="component-count">×'+count+'</small>':'')+'</button>';
 }).join('')+'</div>';
}
function renderGenericDetails(){
 const n=nodes[selected],relations=connected(n.c);
 const isOriginalKanji=isKanji()&&kanjiGraph.nodes.some(x=>x.c===n.c);
 const relationRows=relations.map(r=>{
  const other=r.source===n.c?r.target:r.source,idx=index.get(other),arrow=r.direction==='undirected'?'↔':r.source===n.c?'→':'←';
  return '<div class="atlas-relation-row"><button class="relation-type" style="--relation-color:'+relationColor(r.id)+'" data-edit-relation="'+esc(r.id)+'" title="Relation bearbeiten"><span class="relation-arrow">'+arrow+'</span><span>'+esc(relationLabel(r))+'</span></button><button class="relation-neighbor" style="--state-color:'+nodeColor(idx)+'" data-node="'+idx+'"><span>'+glyphHTML(other)+'</span>'+(nodes[idx]?.meaning?'<small>'+esc(nodes[idx].meaning)+'</small>':'')+'</button></div>';
 }).join('');
 const title=isOriginalKanji?'<div class="hero-kanji state-colored" style="--state-color:'+nodeColor(selected)+'">'+glyphHTML(n.c)+'</div><div class="meaning">'+esc(n.m.join(' · '))+'</div><div class="readings">'+esc([...n.on,...n.kun].join(' · '))+'</div>':'<div class="generic-anchor" style="--state-color:'+nodeColor(selected)+'">'+esc(n.title)+'</div>'+(n.meaning?'<div class="expression-meaning">'+esc(n.meaning)+'</div>':'');
 $('details').innerHTML=title+'<button class="action" id="centerNode">Zum Ausdruck</button>'+(window.KanjiStudy?.detailHTML(n.c)||'')+
 '<div class="generic-edit-actions"><button class="secondary-action" data-edit-note>Bearbeiten</button>'+(isOriginalKanji?'':'<button class="secondary-action danger" data-delete-note>Löschen</button>')+'</div>'+
 '<div class="section-title">RELATIONEN <span class="chip-count">'+relations.length+'</span></div>'+ (relationRows||'<p class="none">Keine Relationen vorhanden</p>')+'<button class="secondary-action" data-new-relation>+ Relation</button>';
 $('centerNode').onclick=()=>{showScreen('map');fly(selected)};
}
function renderDetails(){
 if(selected<0){$('details').innerHTML='<div class="section-title starter-title">EINSTIEG</div><p id="starterSummary" class="starter-summary"></p><div class="quick-picks" id="quick"></div>';updateQuick();return}
 renderGenericDetails();
}
function choose(i,move=false){
 if(i<-1||i>=nodes.length)return;
 const changed=selected!==i;selected=i;setFocus(i);
 if(changed){
  renderDetails();updateFocusPill();
  $('explorerScreen').scrollTop=0;
  window.KanjiStudy?.refresh();
  $('search').value=i>=0?noteLabel(nodes[i].c):'';$('clearSearch').hidden=i<0;
 }
 if(move&&screen==='map')fly(i);
 invalidate();
}
function getHit(x,y,touch=false){
 project();let hit=-1,best=Infinity;
 for(const p of projected){if(!p.visible)continue;const r=Math.max(p.r,touch?11:7),dx=p.x-x,dy=p.y-y,d2=dx*dx+dy*dy;if(d2<=r*r){const score=Math.sqrt(d2)/r+.0007*p.z;if(score<best){best=score;hit=p.i}}}
 return hit;
}
let pointers=new Map(),moved=false,down=null,pinch=null,rect=null,settleTimer=0;
function pos(e){const r=rect||canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
function pan(dx,dy){const [right,up]=basis(),scale=distance/F;target=target.map((v,i)=>v-dx*scale*right[i]+dy*scale*up[i])}
function beginPinch(){
 const [a,b]=pointers.values();
 if(!a||!b)return;
 pinch={span:Math.max(8,Math.hypot(a.x-b.x,a.y-b.y)),x:(a.x+b.x)/2,y:(a.y+b.y)/2,target:[...target],distance,basis:basis()};
 moved=true;if(down)down.suppressSelection=true;
}
function markMotion(){navigationUntil=performance.now()+140;clearTimeout(settleTimer);settleTimer=setTimeout(()=>{if(!pointers.size&&!gpu)invalidate()},170)}
canvas.addEventListener('pointerdown',e=>{
 if(!data||pointers.size>=2)return;
 anim=null;rect=canvas.getBoundingClientRect();const p=pos(e);
 pointers.set(e.pointerId,p);try{canvas.setPointerCapture(e.pointerId)}catch{}
 if(pointers.size===1){down={...p,pan:e.button===2||e.shiftKey,suppressSelection:e.button!==0||e.shiftKey,id:e.pointerId,touch:e.pointerType==='touch'};moved=false;pinch=null}
 else beginPinch();
 canvas.classList.add('drag');markMotion();
});
canvas.addEventListener('pointermove',e=>{
 if(!pointers.has(e.pointerId))return;
 const p=pos(e),old=pointers.get(e.pointerId);pointers.set(e.pointerId,p);
 if(pointers.size===2&&pinch){
  const [a,b]=pointers.values(),span=Math.max(8,Math.hypot(a.x-b.x,a.y-b.y));
  const next=clamp(pinch.distance*pinch.span/span,5,fitDistance*5),cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
  const dx=((pinch.x-W/2)*pinch.distance-(cx-W/2)*next)/F,dy=(-(pinch.y-H/2)*pinch.distance+(cy-H/2)*next)/F;
  const [right,up]=pinch.basis;target=pinch.target.map((v,i)=>v+dx*right[i]+dy*up[i]);distance=next;moved=true;
 }else if(down){
  if(e.shiftKey)down.suppressSelection=true;
  const threshold=down.touch?7:4;if(Math.hypot(p.x-down.x,p.y-down.y)>threshold)moved=true;
  if(moved){const dx=p.x-old.x,dy=p.y-old.y;if(down.pan||e.shiftKey)pan(dx,dy);else{yaw+=dx*.007;pitch=clamp(pitch+dy*.007,-1.55,1.55)}}
 }
 markMotion();invalidate();
},{passive:true});
function finishPointer(e){
 if(!pointers.has(e.pointerId))return;
 const p=pos(e),wasPinch=!!pinch,threshold=down?.touch?7:4;
 if(pointers.size===1&&!moved&&!pinch&&down?.id===e.pointerId&&!down.suppressSelection&&!e.shiftKey&&Math.hypot(p.x-down.x,p.y-down.y)<=threshold&&e.type==='pointerup'&&e.button===0){
  const hit=getHit(p.x,p.y,down.touch);if(hit!==selected)choose(hit)
 }
 pointers.delete(e.pointerId);
 if(pointers.size===1&&wasPinch){const [id,pp]=pointers.entries().next().value;down={...pp,id,pan:false,suppressSelection:true,touch:true};pinch=null;moved=true}
 if(!pointers.size){down=null;pinch=null;rect=null;canvas.classList.remove('drag');markMotion();invalidate()}
}
canvas.addEventListener('pointerup',finishPointer);canvas.addEventListener('pointercancel',finishPointer);canvas.addEventListener('lostpointercapture',finishPointer);
canvas.addEventListener('dblclick',e=>{if(e.shiftKey||e.button!==0||!data)return;const p=pos(e),i=getHit(p.x,p.y);if(i>=0)choose(i,true)});
canvas.addEventListener('wheel',e=>{e.preventDefault();const p=pos(e);zoomAt(Math.exp(clamp(e.deltaY,-150,150)*.002),p.x,p.y);markMotion()},{passive:false});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
$('zoomIn').onclick=()=>zoom(.75);$('zoomOut').onclick=()=>zoom(1.33);$('reset').onclick=reset;$('unfocus').onclick=()=>choose(-1);$('focusOpen').onclick=()=>showScreen('explorer');
$('settingsToggle').onclick=()=>$('settings').hidden=!$('settings').hidden;
$('size').oninput=e=>{size=+e.target.value/100;$('sizeVal').value=e.target.value+'%';invalidate()};
$('edge').oninput=e=>{edgeStrength=+e.target.value/100;$('edgeVal').value=e.target.value+'%';invalidate()};
$('showVariants').onchange=e=>{showVariants=e.target.checked;if(data){rebuildAdj();updateFocusPill();invalidate()}};
$('showLearning').onchange=e=>{showLearning=e.target.checked;styleRevision++;legend();updateFocusPill();invalidate()};
$('exportLearning').onclick=async()=>{try{if(window.AndroidAtlas){window.AndroidAtlas.backup();return}const a=document.createElement('a');a.href='/api/backup';a.download='kanji_atlas.sqlite3';document.body.appendChild(a);a.click();a.remove()}catch(e){notice(e.message,true)}};
let restoreFile=null,restoring=false;
$('restoreLearning').onclick=async()=>{try{if(window.AndroidAtlas)window.AndroidAtlas.restore();else $('restoreFile').click()}catch(e){notice(e.message,true)}};
$('restoreFile').onchange=e=>{restoreFile=e.target.files?.[0]||null;e.target.value='';if(!restoreFile)return;$('restoreError').hidden=true;$('restoreDialog').showModal()};
$('cancelRestore').onclick=()=>{if(!restoring){restoreFile=null;$('restoreDialog').close()}};
$('restoreDialog').addEventListener('cancel',e=>{if(restoring)e.preventDefault();else restoreFile=null});
$('confirmRestore').onclick=async()=>{
 if(!restoreFile||restoring)return;restoring=true;$('confirmRestore').disabled=$('cancelRestore').disabled=true;$('restoreError').hidden=true;
 try{
  
  const result=await fetch('/api/restore',{method:'POST',headers:{'X-Atlas-Request':'1','Content-Type':'application/octet-stream'},body:restoreFile});
  if(!result.ok)throw Error((await result.json()).error||'Wiederherstellung fehlgeschlagen.');
  location.reload();
 }catch(e){$('restoreError').textContent=e.message;$('restoreError').hidden=false}
 finally{restoring=false;$('confirmRestore').disabled=$('cancelRestore').disabled=false}
};
$('importLearning').onclick=()=>$('learningFile').click();
function migrationStatus(message,error=false){const el=$('migrationStatus');el.textContent=message;el.classList.toggle('error',error)}
$('learningFile').onchange=async e=>{
 const file=e.target.files?.[0];e.target.value='';if(!file)return;
 try{
  if(file.size>20*1024*1024)throw Error('Die Datei ist größer als 20 MB.');
  const raw=JSON.parse(await file.text());L.decode(raw);
  await window.KanjiStudy.importLegacy(raw);migrationStatus('Alte Einschätzungen übernommen.');
 }catch(err){migrationStatus('Import fehlgeschlagen: '+err.message,true)}
};
$('migrateBrowser').onclick=async()=>{
 const b=$('migrateBrowser');b.disabled=true;
 try{
  let imported=false;
  const raw=localStorage.getItem(L.key);
  if(raw){const state=JSON.parse(raw);L.decode(state);const q=localStorage.getItem('kanji-atlas/study/v1');if(q)state.studyQueue=JSON.parse(q);await window.KanjiStudy.importLegacy(state);imported=true}
  migrationStatus(imported?'Alte Daten übernommen.':'Keine alten Daten unter dieser Browser-Adresse gefunden.');
 }catch(e){migrationStatus('Import unvollständig: '+e.message,true)}
 finally{b.disabled=false}
};
$('showGlyphs').onchange=e=>{showGlyphs=e.target.checked;invalidate()};$('showDepth').onchange=e=>{showDepth=e.target.checked;invalidate()};
$('details').addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-new-relation')){AtlasNetworks.openRelation();return}if(b.dataset.editRelation){AtlasNetworks.openRelation(b.dataset.editRelation);return}if(b.hasAttribute('data-new-note')){window.AtlasNetworks.openEditor();return}if(b.hasAttribute('data-edit-note')){window.AtlasNetworks.openEditor(nodes[selected].c);return}if(b.hasAttribute('data-delete-note')){window.AtlasNetworks.removeNote(nodes[selected].c);return}if(b.dataset.studyAction!==undefined){if(selected>=0)window.KanjiStudy?.action(nodes[selected].c,b.dataset.studyAction);return}if(b.dataset.node!==undefined)choose(+b.dataset.node);else if(b.parentElement.id==='quick'&&index.has(b.textContent))choose(index.get(b.textContent))});
$('details').addEventListener('change',e=>{if(e.target.matches('input[data-study-action]')&&selected>=0)KanjiStudy.action(nodes[selected].c,e.target.dataset.studyAction)});
$('help').onclick=()=>$('guide').showModal();$('sources').onclick=()=>$('sourceDialog').showModal();
document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{}};
let searchHits=[];
function search(){let q=$('search').value.trim().toLowerCase();$('clearSearch').hidden=!q;if(!q||!data){$('results').hidden=true;return}
 searchHits=nodes.map((n,i)=>{let key=noteLabel(n.c).toLowerCase(),rank=key===q?0:key.includes(q)?1:n.on.concat(n.kun).some(r=>r===q)?2:n.m.some(m=>m.toLowerCase()===q)?3:(n.on.concat(n.kun).some(r=>r.includes(q))||n.m.some(m=>m.toLowerCase().includes(q)))?4:99;return [i,rank]}).filter(x=>x[1]<99).sort((a,b)=>a[1]-b[1]||Number(nodes[b[0]].j)-Number(nodes[a[0]].j)).slice(0,24).map(x=>x[0]);
 $('results').innerHTML=searchHits.length?searchHits.map(i=>{let n=nodes[i];return '<button class="result" data-node="'+i+'"><span class="glyph state-colored" style="--state-color:'+nodeColor(i)+'">'+glyphHTML(n.c)+'</span><span class="rtext">'+esc(!isKanji()?n.title:n.m.slice(0,3).join(', ')||'Struktureller Bestandteil')+'<small>'+esc(!isKanji()?n.m[0]:n.on.concat(n.kun).slice(0,5).join(' · '))+'</small></span><small>'+ (!isKanji()?'':n.j?'Jōyō':'Komponente')+'</small></button>'}).join(''):'<div class="empty">Kein passendes Zeichen gefunden.</div>'; $('results').hidden=false
}
$('search').addEventListener('input',search);$('search').addEventListener('focus',search);
function goSearch(i){choose(i,true);$('results').hidden=true;$('search').value=noteLabel(nodes[i].c);$('clearSearch').hidden=false;$('search').blur()}
$('results').onclick=e=>{const b=e.target.closest('[data-node]');if(b)goSearch(+b.dataset.node)};
$('search').addEventListener('keydown',e=>{if(e.key==='Enter'&&searchHits.length){e.preventDefault();goSearch(searchHits[0])}if(e.key==='Escape'){$('results').hidden=true;$('search').blur()}});
$('clearSearch').onclick=()=>{$('search').value='';search();$('search').focus()};
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.search-wrap'))$('results').hidden=true;if(!e.target.closest('.settings')&&!e.target.closest('#settingsToggle'))$('settings').hidden=true});
document.addEventListener('keydown',e=>{if(e.key==='Shift'&&down)down.suppressSelection=true;if(e.target instanceof HTMLInputElement||['TEXTAREA','SELECT'].includes(e.target?.tagName)||e.target?.isContentEditable||document.querySelector('dialog[open]'))return;if(e.key==='/'&&screen!=='learning'&&screen!=='networks'){e.preventDefault();$('search').focus()}else if(screen!=='map')return;else if(e.key==='Escape')choose(-1);else if(e.key==='+'||e.key==='=')zoom(.8);else if(e.key==='-')zoom(1.25);else if(e.key==='0')reset();else if(e.key.startsWith('Arrow')&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();if(e.key==='ArrowLeft')yaw-=.12;if(e.key==='ArrowRight')yaw+=.12;if(e.key==='ArrowUp')pitch=clamp(pitch-.12,-1.55,1.55);if(e.key==='ArrowDown')pitch=clamp(pitch+.12,-1.55,1.55);invalidate()}});
const screenPages={map:['mapScreen','tabMap'],explorer:['explorerScreen','tabExplorer'],learning:['learningScreen','tabLearning'],networks:['networksScreen',null]};
function showScreen(which){
 if(!Object.prototype.hasOwnProperty.call(screenPages,which)||screen===which)return;
 if(screen==='map'){
  if(frame)cancelAnimationFrame(frame);frame=0;anim=null;
  const ids=[...pointers.keys()];pointers.clear();down=null;pinch=null;rect=null;
  for(const id of ids)try{if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)}catch{}
  canvas.classList.remove('drag');clearTimeout(settleTimer);
 }
 if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
 screen=which;document.body.dataset.screen=which;
 for(const [name,[page,id]] of Object.entries(screenPages)){
  $(page).hidden=name!==which;
  if(!id)continue;const tab=$(id);tab.classList.toggle('active',name===which);
  if(name===which)tab.setAttribute('aria-current','page');else tab.removeAttribute('aria-current');
 }
 $('results').hidden=true;$('settings').hidden=true;
 if(which==='map'){resize();invalidate()}
 else if(which==='learning'){window.KanjiStudy?.refresh();window.KanjiStudy?.reload()}
}
window.AtlasScreens={show:showScreen,isNavigating:()=>screen==='map'&&(pointers.size>0||!!anim||performance.now()<navigationUntil),back:()=>{if(screen!=='map'){showScreen('map');return true}return false}};
for(const [name,[,id]] of Object.entries(screenPages))if(id)$(id).onclick=()=>showScreen(name);
document.body.dataset.screen='map';
function applyNetworkMeta(net){
 if(net?.id==='kanji'){kanjiIcon=net.icon||'字';if(currentNet?.id==='kanji')currentNet={...currentNet,icon:kanjiIcon};}
 else if(net&&currentNet?.id===net.id)currentNet={...currentNet,name:net.name,icon:net.icon};
 const symbol=currentNet?.icon||(currentNet?'◇':kanjiIcon);
 $('networkSwitcher').textContent=$('networkLearning').textContent=symbol;
 $('currentNetworkName').textContent=currentNet?.name||'Kanji';
 $('networkSwitcher').title='Wissensnetze · '+(currentNet?.name||'Kanji');
}
async function loadGraph(dataset,net=null,selection=null){
 const epoch=++graphEpoch;
 if(frame)cancelAnimationFrame(frame);frame=0;anim=null;if(gpu){gpu.dispose();gpu=null}
 currentNet=net;data=dataset;nodes=dataset.nodes;edges=dataset.edges;variants=dataset.variants;
 selected=-1;distances=null;focusIndex=-1;styleRevision++;styleCache=null;projectionValid=false;projected=[];order=[];index=new Map();atlas=[];glyphPages=null;
 nodes.forEach((n,i)=>index.set(n.c,i));parts=nodes.map(()=>[]);parents=nodes.map(()=>[]);forms=nodes.map(()=>[]);
 for(const [a,b,id,direction,kind] of edges){if(direction==="directed"&&(kind==="besteht aus"||kind==="baut auf")){parts[a].push(b);parents[b].push(a)}}for(const [a,b] of variants){forms[a].push(b);forms[b].push(a)}rebuildAdj();
 document.body.dataset.custom=String(!isKanji());relationsById=new Map((dataset.relations||[]).map(r=>[r.id,r]));
 applyNetworkMeta(net);
 $('search').placeholder=!isKanji()?'Ausdruck suchen …':'Kanji, Lesung, Bedeutung …';
 $('search').value='';$('clearSearch').hidden=true;$('results').hidden=true;
 $('newNoteMap').hidden=!net;$('exportNetwork').hidden=!net;$('emptyGraph').hidden=!net||nodes.length>0;
 extent=Math.max(net?50:1,...nodes.map(n=>Math.hypot(...n.p)));
 yaw=.44;pitch=-.16;target=[0,0,0];showScreen('map');resize();distance=fitDistance;
 renderDetails();updateFocusPill();window.KanjiStudy?.scope();
 $('loading').hidden=false;
 await buildAtlas(epoch);if(epoch!==graphEpoch)return;
 $('loading').hidden=true;invalidate();
 if(selection&&index.has(selection))choose(index.get(selection),true);
}
async function init(){
 try{
  const res=await fetch('graph.json');if(!res.ok)throw Error('HTTP '+res.status);kanjiGraph=await res.json();
  await Promise.all(['𢆉','𬀷'].map(c=>new Promise(resolve=>{const img=new Image();img.onload=()=>{fallbackGlyphs.set(c,img);resolve()};img.onerror=resolve;img.src=glyphPath(c)})));
  const initialNet=await AtlasAPI.networks.get('kanji');await loadGraph(AtlasNetworks.graph(initialNet,kanjiGraph),initialNet);
  window.KanjiStudy?.connect({update:updateLearning,notice,node:c=>nodes[index.get(c)],navigate:c=>{if(index.has(c)){showScreen('explorer');choose(index.get(c))}},glyph:glyphHTML,label:noteLabel,meaning:c=>nodes[index.get(c)]?.meaning||'',relations:connected,relation:id=>relationsById.get(id),relationLabel,color:c=>index.has(c)?nodeColor(index.get(c)):L.levels[0].color,custom:()=>!isKanji(),networkId:()=>currentNet?.id||"kanji",suggestionGraph:()=>({nodes,parts,parents,decompositions:data.decompositions})});
  $('dataSummary').textContent=fmt(kanjiGraph.joyo)+' Jōyō-Kanji · '+fmt(kanjiGraph.nodes.length)+' Zeichen · '+fmt(kanjiGraph.edges.length)+' Strukturkanten · '+fmt(kanjiGraph.variants.length)+' Formvarianten.';
  window.AtlasNetworks.init({currentId:()=>currentNet?.id||'kanji',current:()=>currentNet,screen:()=>screen,show:showScreen,notice,meta:applyNetworkMeta,selected:()=>selected>=0?nodes[selected].c:null,openKanji:async()=>{const net=await AtlasAPI.networks.get('kanji');return loadGraph(AtlasNetworks.graph(net,kanjiGraph),net)},open:(net,selection)=>loadGraph(window.AtlasNetworks.graph(net,net.id==='kanji'?kanjiGraph:null),net,selection)});
 }catch(e){$('loading').innerHTML='<p>Die Graphdaten konnten nicht geladen werden.</p><button class="action" id="retry">Erneut versuchen</button>';$('retry').onclick=()=>location.reload();console.error(e)}
}
init();
