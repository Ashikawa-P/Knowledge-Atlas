/* User-authored knowledge networks, portable deck format, automatic 3D positioning.
   No card scheduling here: the existing SQLite/FSRS layer owns learning state. */
(function(root){
 'use strict';
 const MAX_NODES=2000,MAX_EDGES=20000,MAX_DECK=48*1024*1024,MAX_IMAGES=30*1024*1024;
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
  if(!raw||raw.format!=='knowledge-atlas'||raw.version!==1||!Array.isArray(raw.nodes)||!Array.isArray(raw.edges))throw Error('Keine gültige Atlas-Datei (Format knowledge-atlas, Version 1).');
  if(raw.nodes.length>MAX_NODES||raw.edges.length>MAX_EDGES)throw Error('Maximal 2.000 Notes und 20.000 Beziehungen pro Netz.');
  const name=text(raw.name,100,'Netzname'),icon=text(raw.icon??'◇',32,'Symbol'),id=existing?.id||uuid('w'),networkKey=raw.networkKey??id;
  if(!idOk(networkKey)||existing&&existing.networkKey!==networkKey)throw Error('Ungültiger Netzschlüssel.');
  const ids=new Map((existing?.nodes||[]).map(n=>[n.key||n.id,n.id])),seen=new Set(),newKeys=new Set(),nodes=[],edges=[],notes=[],assets=[];
  let imageBytes=0;
  for(const item of raw.nodes){
   if(!item||!idOk(item.id)||seen.has(item.id))throw Error('Ungültige oder doppelte Note-ID.');
   seen.add(item.id);
   const anchor=text(item.anchor,160,'Wissensanker'),summary=text(item.summary,1000,'Kurze Erklärung');
   if(ids.has(item.id))continue; // Local data wins for existing portable IDs.
   const id=uuid('n');ids.set(item.id,id);newKeys.add(item.id);
   nodes.push({id,key:item.id,anchor,summary,p:position(item.p)?item.p.slice():null});
  }
  const rels=new Set();
  for(const e of raw.edges){
   if(!e||!ids.has(e.source)||!ids.has(e.target)||e.source===e.target||!Object.prototype.hasOwnProperty.call(TYPES,e.kind))throw Error('Ungültige Beziehung in der Atlas-Datei.');
   const source=ids.get(e.source),target=ids.get(e.target),key=source+'|'+target+'|'+e.kind;
   if(rels.has(key))throw Error('Doppelte Beziehung.');rels.add(key);edges.push({source,target,kind:e.kind});
  }
  // Decks without complete valid positions are laid out in one consistent pass.
  if(existing){
   if(existing.nodes.length+nodes.length>MAX_NODES)throw Error('Maximal 2.000 Notes pro Netz.');
   const knownPositions=new Map(existing.nodes.map(n=>[n.id,n.p])),placed=[...knownPositions.values()],grid=coordinateGrid(placed),adj=new Map();
   for(const e of edges){if(!adj.has(e.source))adj.set(e.source,[]);if(!adj.has(e.target))adj.set(e.target,[]);adj.get(e.source).push(e.target);adj.get(e.target).push(e.source);}
   for(const n of nodes){const neighbors=(adj.get(n.id)||[]).map(i=>knownPositions.get(i)).filter(Boolean);if(!n.p||!grid.free(n.p))n.p=findPosition(n.id,neighbors,placed,grid);placed.push(n.p);grid.add(n.p);knownPositions.set(n.id,n.p);}
  }else if(nodes.some(n=>!n.p))layout(nodes,edges);
  for(const item of raw.nodes){
   if(!newKeys.has(item.id))continue;
   const character=ids.get(item.id);
   let markdown=text(item.markdown??'',200000,'Markdown',false),keyword=text(item.keyword??'',500,'Eigene Bedeutung',false);
   markdown=markdown.replace(/\[\[([A-Za-z0-9_-]{1,80})\]\]/g,(m,id)=>ids.has(id)?'[['+ids.get(id)+']]':m)
    .replace(/attachments\/([A-Za-z0-9_-]{1,80})\//g,(m,id)=>ids.has(id)?'attachments/'+ids.get(id)+'/':m);
   if(markdown||keyword||(item.assets?.length))notes.push({character,markdown,keyword,updatedAt:new Date().toISOString()});
   if(item.assets!==undefined){
    if(!Array.isArray(item.assets)||item.assets.length>120)throw Error('Ungültige Bildanhänge.');
    const names=new Set();
    for(const a of item.assets){
     const ext=root.NotebookCore?.mimeExt?.[a?.type];
     if(!a||!ext||typeof a.name!=='string'||!(/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/).test(a.name)||a.name.includes('..')||!a.name.endsWith('.'+ext)||names.has(a.name)||typeof a.base64!=='string'||a.base64.length>16*1024*1024+4||!(/^[A-Za-z0-9+/]*={0,2}$/).test(a.base64)||a.base64.length%4!==0)throw Error('Ungültiger Bildanhang im Deck.');
     names.add(a.name);imageBytes+=a.base64.length*3/4;if(imageBytes>MAX_IMAGES)throw Error('Maximal 30 MB Bilder je Atlas-Datei.');
     assets.push({character,name:a.name,type:a.type,base64:a.base64});
    }
   }
  }
  return {id,name,icon,networkKey,merge:!!existing,nodes,edges,notes,assets};
 }
 function graph(net){
  const nodes=net.nodes.map(n=>({c:n.id,title:n.anchor,m:[n.summary],on:[],kun:[],j:true,s:0,p:n.p}));
  const index=new Map(nodes.map((n,i)=>[n.c,i])),edges=[],unique=new Set(),decompositions=Object.create(null),out=Object.create(null),incoming=Object.create(null);
  for(const n of nodes){out[n.c]=[];incoming[n.c]=[];decompositions[n.c]={status:'base',parts:[]}}
  for(const e of net.edges){
   if(!index.has(e.source)||!index.has(e.target))throw Error('Ungültige Beziehung.');
   out[e.source].push(e);incoming[e.target].push(e);
   const key=e.source+'|'+e.target;if(!unique.has(key)){unique.add(key);edges.push([index.get(e.source),index.get(e.target)]);decompositions[e.source].parts.push({c:e.target,count:1});decompositions[e.source].status='decomposed'}
  }
  return {nodes,edges,variants:[],decompositions,out,incoming,joyo:0};
 }
 if(typeof module==='object'&&module.exports){module.exports={layout,placeNode,prepareDeck,graph};return}
 let hooks,editing=null,editingNetwork=null,listed=[],pendingDelete=null,dependencies=[],working=false,returnScreen='map';
 const $=id=>document.getElementById(id),api=()=>root.AtlasAPI.networks;
 function status(message,error=false){const el=$('networkStatus');el.textContent=message;el.hidden=!message;el.classList.toggle('error',error)}
 function formError(id,message){const el=$(id);el.textContent=message;el.hidden=!message}
 async function refresh(){
  status('');
  const builtIn={id:'kanji',name:'Kanji',count:2538,icon:'字',suggestionCount:5};
  let list=[builtIn];try{const result=await api().list();builtIn.icon=result.kanjiIcon||'字';builtIn.suggestionCount=result.kanjiSuggestionCount??5;hooks.meta(builtIn);list.push(...result.networks)}catch(e){status('Eigene Wissensnetze konnten nicht geladen werden: '+e.message,true)}
  listed=list;
  $('networkList').innerHTML=list.map(n=>'<div class="network-row"><button class="network-card'+(hooks.currentId()===n.id?' active':'')+'" data-network="'+esc(n.id)+'"><span class="network-symbol">'+esc(n.icon||'◇')+'</span><span class="network-info"><strong>'+esc(n.name)+'</strong><small>'+n.count+' '+(n.id==='kanji'?'Zeichen':'Notes')+'</small></span><span class="network-arrow">›</span></button><button class="network-edit" data-edit-network="'+esc(n.id)+'" aria-label="'+esc(n.name)+' bearbeiten" title="Bearbeiten"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 5 5M4 20l5-1 12-12a2 2 0 0 0-5-5L4 14z"/></svg></button></div>').join('');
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
  $('deleteTitle').textContent=kind==='network'?'Wissensnetz löschen?':'Note löschen?';
  $('deleteMessage').textContent=(kind==='network'?target.name:target.anchor)+' – '+(kind==='network'?'Alle Notes, Beziehungen, Bilder und Lernstände werden dauerhaft gelöscht.':'Beziehungen, Notizen, Bilder und Lernstand werden dauerhaft gelöscht.');
  formError('deleteError','');$('deleteDialog').showModal();
 }
 async function confirmDelete(){
  if(working||!pendingDelete)return;working=true;$('confirmDelete').disabled=true;
  const {kind,target}=pendingDelete;
  try{
   await root.KanjiNotebook.flush();
   if(kind==='network'){
    const net=await api().get(target.id);
    await api().delete({id:target.id});
    for(const n of net.nodes)root.KanjiNotebook.forget(n.id);
    if(hooks.currentId()===target.id){await hooks.openKanji();returnScreen='map'}
    $('deleteDialog').close();$('networkDialog').close();hooks.show('networks');await refresh();
   }else{
    const net=await api().remove({networkId:target.networkId,id:target.id});
    root.KanjiNotebook.forget(target.id);$('deleteDialog').close();await hooks.open(net,null);
   }
   pendingDelete=null;
   await root.KanjiStudy?.reload();
  }catch(e){if($('deleteDialog').open)formError('deleteError',e.message);else hooks.notice(e.message,true)}
  finally{working=false;$('confirmDelete').disabled=false}
 }
 async function open(id,net=null,selection=null){
  if(id===hooks.currentId()&&!net){hooks.show('map');return}
  await root.KanjiNotebook.flush();
  if(id==='kanji')await hooks.openKanji();
  else await hooks.open(net||await api().get(id),selection);
 }
 async function showList(){if(working)return;returnScreen=hooks.screen();hooks.show('networks');await refresh()}
 function openEditor(id=null){
  const net=hooks.current();if(!net||working)return;
  editing=id?net.nodes.find(n=>n.id===id):null;
  if(id&&!editing)return;
  dependencies=editing?net.edges.filter(e=>e.source===editing.id).map(e=>({target:e.target,kind:e.kind})):[];
  $('nodeDialogTitle').textContent=editing?'Note bearbeiten':'Neue Note';
  $('nodeAnchor').value=editing?.anchor||'';$('nodeSummary').value=editing?.summary||'';
  $('dependencySearch').value='';$('dependencyKind').value='part';formError('nodeFormError','');renderDependencies();$('nodeDialog').showModal();
 }
 function renderDependencies(){
  const net=hooks.current();if(!net)return;
  const byId=new Map(net.nodes.map(n=>[n.id,n]));
  $('dependencyList').innerHTML=dependencies.map((d,i)=>'<div class="dependency-row"><span class="dep-label">'+TYPES[d.kind]+'</span><strong>'+esc(byId.get(d.target)?.anchor||'')+'</strong><button type="button" aria-label="Beziehung entfernen" data-remove-dep="'+i+'">×</button></div>').join('');
  const q=$('dependencySearch').value.trim().toLowerCase(),kind=$('dependencyKind').value,used=new Set(dependencies.filter(d=>d.kind===kind).map(d=>d.target));
  const matches=net.nodes.filter(n=>n.id!==editing?.id&&!used.has(n.id)&&(!q||n.anchor.toLowerCase().includes(q)||n.summary.toLowerCase().includes(q))).slice(0,20);
  $('dependencyMatches').innerHTML=matches.map(n=>'<button type="button" class="dependency-match" data-add-dep="'+esc(n.id)+'"><span>'+esc(n.anchor)+'</span><small>+</small></button>').join('');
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
   const node={id,anchor:text($('nodeAnchor').value,160,'Wissensanker'),summary:text($('nodeSummary').value,1000,'Kurze Erklärung'),p:editing?.p||placeNode(id,dependencies,net.nodes)};
   await root.KanjiNotebook.flush();
   const updated=await api().save({networkId:net.id,node,dependencies});
   $('nodeDialog').close();await hooks.open(updated,id);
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
   const p=prepareDeck(raw,existing);await root.KanjiNotebook.flush();
   const net=await api().import(p);await open(net.id,net);
   if(existing)hooks.notice(p.nodes.length+' neue Notes · '+(net.edges.length-existing.edges.length)+' neue Beziehungen.');
  }
  catch(e){status('Import fehlgeschlagen: '+e.message,true)}
  finally{working=false;$('importNetwork').disabled=false}
 }
 async function exportDeck(){
  if(working||!hooks.current())return;working=true;$('exportNetwork').disabled=true;
  try{
   await root.KanjiNotebook.flush();const net=await api().get(hooks.currentId()),keys=new Map(net.nodes.map(n=>[n.id,n.key||n.id])),out={format:'knowledge-atlas',version:1,networkKey:net.networkKey||net.id,name:net.name,icon:net.icon||'◇',nodes:[],edges:net.edges.map(e=>({...e,source:keys.get(e.source),target:keys.get(e.target)}))};
   let total=0;
   for(const n of net.nodes){
    const record=await root.AtlasAPI.notebook.load(n.id),assets=[];
    for(const a of record.assets){total+=a.blob.size;if(total>MAX_IMAGES)throw Error('Mehr als 30 MB Bilder. Bitte SQLite-Sicherung verwenden.');const x=await api().encodeAsset(a);assets.push({name:x.name,type:x.type,base64:x.base64})}
    const markdown=(record.note?.markdown||'').replace(/\[\[([A-Za-z0-9_-]{1,80})\]\]/g,(m,id)=>keys.has(id)?'[['+keys.get(id)+']]':m).replace(/attachments\/([A-Za-z0-9_-]{1,80})\//g,(m,id)=>keys.has(id)?'attachments/'+keys.get(id)+'/':m);
    out.nodes.push({id:keys.get(n.id),anchor:n.anchor,summary:n.summary,p:n.p,markdown,keyword:record.note?.keyword||'',assets});
   }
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
  $('nodeForm').onsubmit=saveNode;$('newNoteMap').onclick=()=>openEditor();$('exportNetwork').onclick=exportDeck;
  $('dependencySearch').oninput=renderDependencies;$('dependencyKind').onchange=renderDependencies;
  $('dependencyList').onclick=e=>{const b=e.target.closest('[data-remove-dep]');if(b){dependencies.splice(+b.dataset.removeDep,1);renderDependencies()}};
  $('dependencyMatches').onclick=e=>{const b=e.target.closest('[data-add-dep]');if(b){dependencies.push({target:b.dataset.addDep,kind:$('dependencyKind').value});$('dependencySearch').value='';renderDependencies()}};
  document.querySelectorAll('[data-close-editor]').forEach(b=>b.onclick=()=>{if(!working)$(b.dataset.closeEditor).close()});
  for(const id of ['nodeDialog','networkDialog','deleteDialog'])$(id).addEventListener('cancel',e=>{if(working)e.preventDefault()});
 }
 root.AtlasNetworks={init,graph,layout,prepareDeck,placeNode,openEditor,removeNote,showList};
})(typeof globalThis!=='undefined'?globalThis:this);
