/* User-authored knowledge networks, portable deck format, automatic 3D positioning.
   No card scheduling here: the existing SQLite/FSRS layer owns learning state. */
(function(root){
 'use strict';
 const MAX_NODES=5000,MAX_EDGES=20000,MAX_DECK=48*1024*1024,MAX_IMAGES=30*1024*1024;
 const TYPES={part:'Besteht aus',prerequisite:'Baut auf'};
 const uuid=prefix=>prefix+'_'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const text=(v,max,label,required=true)=>{if(typeof v!=='string'||v.length>max||required&&!v.trim())throw Error('Ungültig: '+label);return required?v.trim():v};
 const position=p=>Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=100000);
 const idOk=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(id);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function vector(seed,k){
  // Deterministic spiral in 3D; different IDs have different angular phases.
  let hash=0;for(const c of seed)hash=(Math.imul(hash,31)+c.charCodeAt(0))|0;
  const phase=(hash>>>0)/4294967296*Math.PI*2,z=1-2*((k*.618033988749895+.37)%1),phi=phase+k*2.399963229728653;
  const r=Math.sqrt(1-z*z);return [r*Math.cos(phi),r*Math.sin(phi),z];
 }
 function coordinateGrid(points,spacing=30){
  const cell=p=>p.map(x=>Math.floor(x/spacing)),key=p=>p.join(','),grid=new Map();
  function add(p){const k=key(cell(p));if(!grid.has(k))grid.set(k,[]);grid.get(k).push(p)}
  function free(p){const [x,y,z]=cell(p);for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){
   for(const q of grid.get(key([x+dx,y+dy,z+dz]))||[])if((q[0]-p[0])**2+(q[1]-p[1])**2+(q[2]-p[2])**2<spacing**2)return false;
  }return true}
  points.forEach(add);return {add,free};
 }
 function findPosition(id,neighbors,placed,grid){
  if(!placed.length)return [0,0,0];
  const base=neighbors.length?[0,1,2].map(j=>neighbors.reduce((s,p)=>s+p[j],0)/neighbors.length):[0,0,0];
  const start=neighbors.length?35:Math.max(35,32*Math.cbrt(placed.length));
  for(let k=0;k<256;k++){
   const radius=start+Math.floor(k/16)*30;
   const point=vector(id,k).map((x,j)=>Math.round((base[j]+x*radius)*1000)/1000);
   if(grid.free(point))return point;
  }
  // An isolated far position still guarantees a new visible, non-overlapping node.
  return [Math.max(0,...placed.map(p=>p[0]))+35,0,0];
 }
 function placeNode(id,dependencies,nodes){
  const byId=new Map(nodes.map(n=>[n.id,n.p])),placed=nodes.map(n=>n.p),grid=coordinateGrid(placed);
  return findPosition(id,dependencies.map(e=>byId.get(e.target)).filter(Boolean),placed,grid);
 }
 function layout(nodes,edges){
  const nmap=new Map(nodes.map(n=>[n.id,n])),adj=new Map(nodes.map(n=>[n.id,[]]));
  for(const e of edges){adj.get(e.source).push(e.target);adj.get(e.target).push(e.source)}
  const sorted=[...nodes].sort((a,b)=>adj.get(b.id).length-adj.get(a.id).length||a.id.localeCompare(b.id));
  const placed=[],positions=new Map(),grid=coordinateGrid(placed);
  for(const seed of sorted){
   if(positions.has(seed.id))continue;
   const queue=[seed.id],queued=new Set(queue);
   for(let i=0;i<queue.length;i++){
    const id=queue[i];if(positions.has(id))continue;
    const neighbors=adj.get(id).map(k=>positions.get(k)).filter(Boolean);
    const p=findPosition(id,neighbors,placed,grid);positions.set(id,p);nmap.get(id).p=p;placed.push(p);grid.add(p);
    for(const next of adj.get(id))if(!positions.has(next)&&!queued.has(next)){queue.push(next);queued.add(next)}
   }
  }
  return nodes;
 }
 function prepareDeck(raw,existing=null){
  if([2,3].includes(raw?.version))raw={...raw,nodes:raw.expressions??raw.nodes,edges:raw.relations??raw.edges};
  if(!raw||raw.format!=='knowledge-atlas'||![1,2,3].includes(raw.version)||!Array.isArray(raw.nodes)||!Array.isArray(raw.edges))throw Error('Keine gültige Atlas-Datei (Format knowledge-atlas, Version 1, 2 oder 3).');
  if(raw.nodes.length>MAX_NODES||raw.edges.length>MAX_EDGES)throw Error('Maximal 5.000 Ausdrücke und 20.000 Relationen pro Netz.');
  const name=text(raw.name,100,'Netzname'),icon=text(raw.icon??'◇',32,'Symbol'),id=existing?.id||uuid('w'),networkKey=raw.networkKey??id;
  if(!idOk(networkKey)||existing&&existing.networkKey!==networkKey)throw Error('Ungültiger Netzschlüssel.');
  const ids=new Map((existing?.nodes||[]).map(n=>[n.key||n.id,n.id])),seen=new Set(),nodes=[],edges=[];
  for(const item of raw.nodes){
   if(!item||!idOk(item.id)||seen.has(item.id))throw Error('Ungültige oder doppelte Ausdruck-ID.');
   seen.add(item.id);
   const anchor=text(item.text??item.anchor,160,'Ausdruck'),meaning=text(item.meaning??item.summary??'',1000,'Bedeutung',false);
   if(ids.has(item.id))continue; // Local data wins for existing portable IDs.
   const id=uuid('n');ids.set(item.id,id);
   nodes.push({id,key:item.id,anchor,meaning,p:position(item.p)?item.p.slice():null});
  }
  const rels=new Set();
  for(const e of raw.edges){
   if(!e||!ids.has(e.source)||!ids.has(e.target)||e.source===e.target)throw Error('Ungültige Relation in der Atlas-Datei.');
   let source=ids.get(e.source),target=ids.get(e.target);const kind=text(TYPES[e.kind]?.toLowerCase()??e.kind,160,'Relationsart'),direction=e.direction??'directed';if(!['directed','undirected'].includes(direction))throw Error('Ungültige Relationsrichtung.');const pair=direction==='undirected'?[source,target].sort():[source,target],key=JSON.stringify([...pair,kind,direction]);
   if(rels.has(key))throw Error('Doppelte Relation.');rels.add(key);edges.push({id:uuid('r'),source,target,kind,direction});
  }
  // Decks without complete valid positions are laid out in one consistent pass.
  if(existing){
   if(existing.nodes.length+nodes.length>MAX_NODES)throw Error('Maximal 5.000 Ausdrücke pro Netz.');
   const knownPositions=new Map(existing.nodes.map(n=>[n.id,n.p])),placed=[...knownPositions.values()],grid=coordinateGrid(placed),adj=new Map();
   for(const e of edges){if(!adj.has(e.source))adj.set(e.source,[]);if(!adj.has(e.target))adj.set(e.target,[]);adj.get(e.source).push(e.target);adj.get(e.target).push(e.source);}
   for(const n of nodes){const neighbors=(adj.get(n.id)||[]).map(i=>knownPositions.get(i)).filter(Boolean);if(!n.p||!grid.free(n.p))n.p=findPosition(n.id,neighbors,placed,grid);placed.push(n.p);grid.add(n.p);knownPositions.set(n.id,n.p);}
  }else if(nodes.some(n=>!n.p))layout(nodes,edges);
  return {id,name,icon,networkKey,merge:!!existing,nodes,edges};
 }
 function graph(net,metadata=null){
  const meta=new Map((metadata?.nodes||[]).map(n=>[n.c,n]));
  const nodes=net.nodes.map(n=>({...{c:n.id,m:[],on:[],kun:[],j:true,s:0},...meta.get(n.id),title:n.anchor,meaning:n.meaning||'',m:[n.meaning].filter(Boolean),p:n.p}));
  const index=new Map(nodes.map((n,i)=>[n.c,i])),edges=[],variants=[],decompositions=Object.create(null),out=Object.create(null),incoming=Object.create(null);
  for(const n of nodes){out[n.c]=[];incoming[n.c]=[];decompositions[n.c]={status:'base',parts:[]}}
  for(const e of net.edges){
   if(!index.has(e.source)||!index.has(e.target))throw Error('Ungültige Relation.');
   out[e.source].push(e);incoming[e.target].push(e);
   const variant=e.kind==='ist Formvariante von';
   (variant?variants:edges).push([index.get(e.source),index.get(e.target),e.id,e.direction,e.kind]);
   if(e.kind==='besteht aus'&&e.direction==='directed'){const old=metadata?.decompositions?.[e.source]?.parts?.find(p=>p.c===e.target);decompositions[e.source].parts.push({c:e.target,count:old?.count||1});decompositions[e.source].status='decomposed'}
  }
  return {nodes,edges,variants,decompositions,out,incoming,joyo:metadata?.joyo||0,relations:net.edges};
 }
 if(typeof module==='object'&&module.exports){module.exports={layout,placeNode,prepareDeck,graph};return}
 let hooks,editingRelation=null,editing=null,editingNetwork=null,listed=[],pendingDelete=null,dependencies=[],working=false,returnScreen='map';
 const $=id=>document.getElementById(id),api=()=>root.AtlasAPI.networks;
 function status(message,error=false){const el=$('networkStatus');el.textContent=message;el.hidden=!message;el.classList.toggle('error',error)}
 function formError(id,message){const el=$(id);el.textContent=message;el.hidden=!message}
 async function refresh(){
  status('');
  const builtIn={id:'kanji',name:'Kanji',count:2538,icon:'字',suggestionCount:5};
  let list=[builtIn];try{const result=await api().list();builtIn.count=result.kanjiCount??2538;builtIn.icon=result.kanjiIcon||'字';builtIn.suggestionCount=result.kanjiSuggestionCount??5;hooks.meta(builtIn);list.push(...result.networks)}catch(e){status('Eigene Wissensnetze konnten nicht geladen werden: '+e.message,true)}
  listed=list;
  $('networkList').innerHTML=list.map(n=>'<div class="network-row"><button class="network-card'+(hooks.currentId()===n.id?' active':'')+'" data-network="'+esc(n.id)+'"><span class="network-symbol">'+esc(n.icon||'◇')+'</span><span class="network-info"><strong>'+esc(n.name)+'</strong><small>'+n.count+' '+(n.id==='kanji'?'Zeichen':'Ausdrücke')+'</small></span><span class="network-arrow">›</span></button><button class="network-edit" data-edit-network="'+esc(n.id)+'" aria-label="'+esc(n.name)+' bearbeiten" title="Bearbeiten"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 5 5M4 20l5-1 12-12a2 2 0 0 0-5-5L4 14z"/></svg></button></div>').join('');
 }
 function editNetwork(net=null){
  editingNetwork=net;
  $('networkDialogTitle').textContent=net?'Wissensnetz bearbeiten':'Neues Wissensnetz';
  $('networkName').value=net?.name||'';$('networkName').readOnly=net?.id==='kanji';
  $('networkIcon').value=net?.icon||(net?.id==='kanji'?'字':'◇');
  $('networkSuggestionCount').value=net?.suggestionCount??5;
  $('createNetwork').textContent=net?'Speichern':'Erstellen';
  $('deleteNetwork').hidden=!net||net.id==='kanji';
  formError('networkFormError','');$('networkDialog').showModal();
 }
 function askDelete(kind,target){
  pendingDelete={kind,target};
  $('deleteTitle').textContent=kind==='network'?'Wissensnetz löschen?':'Ausdruck löschen?';
  $('deleteMessage').textContent=(kind==='network'?target.name:target.anchor)+' – '+(kind==='network'?'Alle Ausdrücke, Relationen und Lernstände werden dauerhaft gelöscht.':'Relationen und Lernstand werden dauerhaft gelöscht.');
  formError('deleteError','');$('deleteDialog').showModal();
 }
 async function confirmDelete(){
  if(working||!pendingDelete)return;working=true;$('confirmDelete').disabled=true;
  const {kind,target}=pendingDelete;
  try{
   
   if(kind==='network'){
        await api().delete({id:target.id});
    if(hooks.currentId()===target.id){await hooks.open(await api().get('kanji'));returnScreen='map'}
    $('deleteDialog').close();$('networkDialog').close();hooks.show('networks');await refresh();
   }else{
    const net=await api().remove({networkId:target.networkId,id:target.id});
    $('deleteDialog').close();await hooks.open(net,null);
   }
   pendingDelete=null;
   await root.KanjiStudy?.reload();
  }catch(e){if($('deleteDialog').open)formError('deleteError',e.message);else hooks.notice(e.message,true)}
  finally{working=false;$('confirmDelete').disabled=false}
 }
 async function open(id,net=null,selection=null){
  if(id===hooks.currentId()&&!net){hooks.show('map');return}
  
  await hooks.open(net||await api().get(id),selection);await root.KanjiStudy?.reload();
 }
 async function showList(){if(working)return;returnScreen=hooks.screen();hooks.show('networks');await refresh()}
 function openEditor(id=null){
  const net=hooks.current();if(!net||working)return;
  editing=id?net.nodes.find(n=>n.id===id):null;if(id&&!editing)return;
  $('nodeDialogTitle').textContent=editing?'Ausdruck bearbeiten':'Neuer Ausdruck';
  $('nodeAnchor').value=editing?.anchor||'';$('nodeMeaning').value=editing?.meaning||'';formError('nodeFormError','');$('nodeDialog').showModal();
 }
 function filterSelect(select,q,selected){
  const ns=hooks.current().nodes;const needle=q.trim().toLowerCase();
  const matches=ns.filter(n=>!needle||n.anchor.toLowerCase().includes(needle)||n.meaning?.toLowerCase().includes(needle));
  const chosen=ns.find(n=>n.id===selected);if(chosen&&!matches.includes(chosen))matches.unshift(chosen);
  select.replaceChildren(new Option('Ausdruck wählen',''),...matches.map(n=>new Option(n.anchor,n.id)));
  select.value=selected||'';
 }
 function directionLabels(){
  const a=$('relationSource'),b=$('relationTarget');
  $('directionTarget').textContent='Gerichtet: Pfeil zu '+(b.selectedOptions[0]?.text||'Ausdruck 2');
  $('directionSource').textContent='Gerichtet: Pfeil zu '+(a.selectedOptions[0]?.text||'Ausdruck 1');
 }
 function openRelation(id=null){
  const net=hooks.current();if(!net||working)return;
  editingRelation=id?net.edges.find(r=>r.id===id):null;
  $('relationDialogTitle').textContent=editingRelation?'Relation bearbeiten':'Neue Relation';
  $('relationSourceSearch').value=$('relationTargetSearch').value='';
  filterSelect($('relationSource'),'',editingRelation?.source||hooks.selected?.()||'');
  filterSelect($('relationTarget'),'',editingRelation?.target||'');
  $('relationKind').value=editingRelation?.kind||'';
  $('relationDirection').value=editingRelation?.direction==='undirected'?'both':'target';directionLabels();
  $('deleteRelation').hidden=!editingRelation;formError('relationFormError','');$('relationDialog').showModal();
 }
 async function saveRelation(e){
  e.preventDefault();if(working)return;working=true;$('saveRelation').disabled=true;
  try{
   const net=hooks.current();let source=$('relationSource').value,target=$('relationTarget').value,dir=$('relationDirection').value;
   if(!source||!target||source===target)throw Error('Bitte zwei verschiedene Ausdrücke wählen.');
   if(dir==='source')[source,target]=[target,source];
   const kind=text($('relationKind').value,160,'Relationsart'),direction=dir==='both'?'undirected':'directed';
   if(direction==='undirected'&&source>target)[source,target]=[target,source];
   if(editingRelation&&editingRelation.source===source&&editingRelation.target===target&&editingRelation.kind===kind&&editingRelation.direction===direction){$('relationDialog').close();return;}
   const updated=await api().saveRelation({networkId:net.id,relation:{id:uuid('r'),source,target,kind,direction},replaceId:editingRelation?.id});
   $('relationDialog').close();await hooks.open(updated,hooks.selected?.()||source);await root.KanjiStudy.reload();
  }catch(e){if($('relationDialog').open)formError('relationFormError',e.message);else hooks.notice(e.message,true)}
  finally{working=false;$('saveRelation').disabled=false}
 }
 async function deleteRelation(){
  if(working||!editingRelation||!confirm('Relation und ihre individuellen Lernkarten löschen?'))return;
  working=true;try{const updated=await api().deleteRelation({networkId:hooks.currentId(),id:editingRelation.id});$('relationDialog').close();await hooks.open(updated,hooks.selected?.());await root.KanjiStudy.reload()}catch(e){formError('relationFormError',e.message)}finally{working=false}
 }
 async function createNetwork(e){
  e.preventDefault();if(working)return;working=true;$('createNetwork').disabled=true;formError('networkFormError','');
  try{
   const payload={id:editingNetwork?.id||uuid('w'),name:text($('networkName').value,100,'Name'),icon:text($('networkIcon').value,32,'Symbol'),suggestionCount:Number($('networkSuggestionCount').value)};
   const net=editingNetwork?await api().edit(payload):await api().create(payload);
   $('networkDialog').close();
   if(editingNetwork){hooks.meta(net);await refresh()}else await open(net.id,net);
  }
  catch(e){if($('networkDialog').open)formError('networkFormError',e.message);else status(e.message,true)}
  finally{working=false;$('createNetwork').disabled=false}
 }
 async function saveNode(e){
  e.preventDefault();if(working)return;working=true;$('saveNode').disabled=true;formError('nodeFormError','');
  try{
   const net=hooks.current(),id=editing?.id||uuid('n');
   const node={id,anchor:text($('nodeAnchor').value,160,'Ausdruck'),meaning:text($('nodeMeaning').value,1000,'Bedeutung',false),p:editing?.p||placeNode(id,[],net.nodes)};
   
   const updated=await api().save({networkId:net.id,node});
   $('nodeDialog').close();await hooks.open(updated,id);await root.KanjiStudy?.reload();
  }catch(e){if($('nodeDialog').open)formError('nodeFormError',e.message);else hooks.notice(e.message,true)}
  finally{working=false;$('saveNode').disabled=false}
 }
 function removeNote(id){
  const net=hooks.current(),node=net?.nodes.find(n=>n.id===id);
  if(!working&&node)askDelete('note',{...node,networkId:net.id});
 }
 async function importFile(file){
  if(!file||working)return;working=true;status('Import läuft …');$('importNetwork').disabled=true;
  try{
   if(file.size>MAX_DECK)throw Error('Atlas-Datei zu groß (maximal 48 MB).');
   const raw=JSON.parse(await file.text());
   if(raw?.networkKey!==undefined&&!idOk(raw.networkKey))throw Error('Ungültiger Netzschlüssel.');
   const existing=raw?.networkKey?(await api().byKey(raw.networkKey)).network:null;
   const p=prepareDeck(raw,existing);
   const net=await api().import(p);await open(net.id,net);
   if(existing)hooks.notice(p.nodes.length+' neue Ausdrücke · '+(net.edges.length-existing.edges.length)+' neue Relationen.');
  }
  catch(e){status('Import fehlgeschlagen: '+e.message,true)}
  finally{working=false;$('importNetwork').disabled=false}
 }
 async function exportDeck(){
  if(working||!hooks.current())return;working=true;$('exportNetwork').disabled=true;
  try{
   const net=await api().get(hooks.currentId()),keys=new Map(net.nodes.map(n=>[n.id,n.key||n.id])),out={format:'knowledge-atlas',version:3,networkKey:net.networkKey||net.id,name:net.name,icon:net.icon||'◇',expressions:[],relations:net.edges.map(e=>({...e,source:keys.get(e.source),target:keys.get(e.target)}))};
   for(const n of net.nodes)out.expressions.push({id:keys.get(n.id),text:n.anchor,meaning:n.meaning||'',p:n.p});
   const blob=new Blob([JSON.stringify(out,null,2)],{type:'application/json'});if(blob.size>MAX_DECK)throw Error('Netz zu groß für Atlas-Datei. SQLite sichern.');
   const filename=net.name.replace(/[^\p{L}\p{N}._-]+/gu,'_').slice(0,80)+'.atlas.json';
   if(root.AndroidAtlas)await root.AtlasAndroidExport(blob,filename);else{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
  }catch(e){hooks.notice('Export fehlgeschlagen: '+e.message,true)}finally{working=false;$('exportNetwork').disabled=false}
 }
 function init(apiHooks){
  hooks=apiHooks;
  $('networkSwitcher').onclick=$('networkLearning').onclick=showList;
  $('closeNetworks').onclick=()=>hooks.show(returnScreen==='networks'?'map':returnScreen);
  $('networkList').onclick=async e=>{const edit=e.target.closest('[data-edit-network]');if(edit&&!working){editNetwork(listed.find(n=>n.id===edit.dataset.editNetwork));return}const b=e.target.closest('[data-network]');if(!b||working)return;working=true;try{await open(b.dataset.network)}catch(e){status(e.message,true)}finally{working=false}};
  $('newNetwork').onclick=()=>editNetwork();
  $('deleteNetwork').onclick=()=>{if(editingNetwork&&editingNetwork.id!=='kanji'&&!working)askDelete('network',editingNetwork)};
  $('confirmDelete').onclick=confirmDelete;
  api().list().then(result=>hooks.meta({id:'kanji',icon:result.kanjiIcon||'字'})).catch(()=>{});
  $('networkForm').onsubmit=createNetwork;$('importNetwork').onclick=()=>$('networkFile').click();
  $('networkFile').onchange=e=>{const file=e.target.files?.[0];e.target.value='';importFile(file)};
  $('nodeForm').onsubmit=saveNode;$('exportNetwork').onclick=exportDeck;
  $('newNoteMap').onclick=()=>{const m=$('addMenu');m.hidden=!m.hidden;$('newNoteMap').setAttribute('aria-expanded',String(!m.hidden))};
  $('addExpression').onclick=()=>{$('addMenu').hidden=true;$('newNoteMap').setAttribute('aria-expanded','false');openEditor()};
  $('addRelation').onclick=()=>{$('addMenu').hidden=true;$('newNoteMap').setAttribute('aria-expanded','false');openRelation()};
  $('relationForm').onsubmit=saveRelation;$('deleteRelation').onclick=deleteRelation;
  for(const name of ['Source','Target']){$('relation'+name+'Search').oninput=()=>{const el=$('relation'+name);filterSelect(el,$('relation'+name+'Search').value,el.value);directionLabels()};$('relation'+name).onchange=directionLabels;}
  document.querySelectorAll('[data-close-editor]').forEach(b=>b.onclick=()=>{if(!working)$(b.dataset.closeEditor).close()});
  for(const id of ['nodeDialog','networkDialog','deleteDialog','relationDialog'])$(id).addEventListener('cancel',e=>{if(working)e.preventDefault()});
 }
 root.AtlasNetworks={init,graph,layout,prepareDeck,placeNode,openEditor,openRelation,removeNote,showList};
})(typeof globalThis!=='undefined'?globalThis:this);
