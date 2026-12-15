/* Notebook controller — no graph redraws or learning-state mutations. */
(function(){
 'use strict';
 const N=NotebookCore,$=id=>document.getElementById(id);
 const box=$('notebook'),editor=$('noteEditor'),preview=$('notePreview'),toolbar=$('noteToolbar'),assetsEl=$('noteAttachments'),status=$('noteStatus'),noteBody=$('noteBody');
 const db=window.AtlasAPI.notebook,keyword=$('noteKeyword');
 const cache=new Map(),loading=new Map(),pending=new Set(),failed=new Set(),unsavedAssets=new Set(),urls=new Map(),saveChains=new Map();
 let active=null,mode='edit',selectionToken=0,cacheEpoch=0,importing=false,validCharacters=null,characterLabel=c=>c,referenceResolver=null;
 const exists=c=>validCharacters?validCharacters.has(c):N.validChar(c);
 const dateName=()=>new Date().toISOString().slice(0,10);
 function stateStatus(message,error=false,c=active){
  if(c!==active)return;
  status.textContent=message;status.classList.toggle('error',error);
 }
 function revoke(){for(const u of urls.values())URL.revokeObjectURL(u);urls.clear()}
 function makeUrls(record){
  revoke();
  for(const a of record.assets)urls.set(N.assetPath(a.character,a.name),URL.createObjectURL(a.blob));
 }
 function tracking(p){
  pending.add(p);p.finally(()=>pending.delete(p)).catch(()=>{});return p;
 }
 async function ensure(c){
  if(cache.has(c))return cache.get(c);
  if(loading.has(c))return loading.get(c);
  const epoch=cacheEpoch;
  const task=(async()=>{
   let record;
   try{const {note,assets}=await db.load(c);record={note:note||N.empty(c),assets,readError:false}}
   catch{record={note:N.empty(c),assets:[],readError:true};failed.add(c)}
   if(epoch===cacheEpoch){cache.set(c,record);loading.delete(c)}return record;
  })();
  loading.set(c,task);return task;
 }
 function stamp(old){return new Date(Math.max(Date.now(),old?Date.parse(old)+1:0)).toISOString()}
 function persist(record,markdown,ownKeyword=record.note.keyword||''){
  const c=record.note.character;
  if(markdown.length>N.maxMarkdown){stateStatus('Maximal 200.000 Zeichen pro Notiz.',true,c);return}
  record.note={character:c,markdown,keyword:ownKeyword,updatedAt:stamp(record.note.updatedAt)};
  const snapshot={...record.note};
  if(record.readError){failed.add(c);stateStatus('Lokale Notiz konnte nicht gelesen werden. Änderungen bleiben als Entwurf; bitte ZIP exportieren.',true,c);return}
  stateStatus('Speichert …',false,c);
  // Serialize per-character writes; fast typing cannot reach SQLite out of order.
  const previous=saveChains.get(c)||Promise.resolve();
  const write=previous.catch(()=>{}).then(()=>db.putNote(snapshot));saveChains.set(c,write);
  write.finally(()=>{if(saveChains.get(c)===write)saveChains.delete(c)}).catch(()=>{});
  tracking(write.then(()=>{
   if(record.note.updatedAt!==snapshot.updatedAt)return;
   if(!record.readError&&!record.assets.some(a=>unsavedAssets.has(a.key))){failed.delete(c);stateStatus('Lokal gespeichert',false,c)}
   else stateStatus('Teile konnten nicht geladen oder gespeichert werden. ZIP-Backup sichern.',true,c);
  }).catch(()=>{if(record.note.updatedAt===snapshot.updatedAt){failed.add(c);stateStatus('Nicht gespeichert. Bitte exportiere die Notiz als Backup.',true,c)}}));
 }
 function renderPreview(record){
  if(!record.note.markdown.trim()){preview.innerHTML='<p class="note-preview-empty">Noch keine Notiz.</p>';return}
  try{preview.innerHTML=N.renderMarkdown(window.marked,record.note.markdown,path=>urls.get(path),referenceResolver||exists,characterLabel)}
  catch{preview.textContent=record.note.markdown;stateStatus('Vorschau konnte nicht gerendert werden.',true)}
 }
 function updateCount(){ $('noteCount').textContent=editor.value.length.toLocaleString('de-DE')+' Zeichen' }
 function renderAssets(record){
  assetsEl.replaceChildren();
  if(!record.assets.length){assetsEl.hidden=true;return}
  assetsEl.hidden=false;
  const heading=document.createElement('div');heading.className='notebook-asset-heading';heading.textContent=record.assets.length+' Bildanhang'+(record.assets.length===1?'':'e');assetsEl.appendChild(heading);
  for(const a of record.assets){
   const row=document.createElement('div');row.className='attachment-row';
   const img=document.createElement('img');img.src=urls.get(N.assetPath(a.character,a.name));img.alt='Bildanhang';img.loading='lazy';
   const label=document.createElement('span');label.textContent=a.name;label.title=a.name;
   const insert=document.createElement('button');insert.type='button';insert.textContent='Einfügen';insert.title='Markdown-Bildverweis einfügen';insert.onclick=()=>{if(active!==a.character)return;setMode('edit');insertText('\n'+N.imageMarkdown(a)+'\n')};
   const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.className='remove-image';remove.title='Nicht verwendeten Bildanhang entfernen';remove.setAttribute('aria-label','Bildanhang entfernen');
   remove.onclick=async()=>{
    if(active!==a.character||importing)return;
    if(record.note.markdown.includes(N.assetPath(a.character,a.name))){stateStatus('Entferne zuerst den Bildverweis aus der Markdown-Notiz.',true);return}
    if(!window.confirm('Diesen unbenutzten Bildanhang endgültig entfernen?'))return;
    try{if(!unsavedAssets.has(a.key))await tracking(db.deleteAsset(a));unsavedAssets.delete(a.key);record.assets=record.assets.filter(x=>x.key!==a.key);if(active===a.character){makeUrls(record);renderAssets(record);if(mode==='preview')renderPreview(record);stateStatus('Bildanhang entfernt.')}}catch{stateStatus('Bildanhang konnte nicht entfernt werden.',true,a.character)}
   };
   row.append(img,label,insert,remove);assetsEl.appendChild(row);
  }
 }
 function setMode(next){
  mode=next;$('noteEditMode').classList.toggle('active',next==='edit');$('notePreviewMode').classList.toggle('active',next==='preview');
  $('noteEditMode').setAttribute('aria-pressed',String(next==='edit'));$('notePreviewMode').setAttribute('aria-pressed',String(next==='preview'));
  editor.hidden=next!=='edit';toolbar.hidden=next!=='edit';preview.hidden=next!=='preview';
  if(next==='preview'&&active&&cache.has(active))renderPreview(cache.get(active));
 }
 function refresh(record){
  if(active!==record.note.character)return;
  editor.value=record.note.markdown;keyword.value=record.note.keyword||'';editor.disabled=importing;keyword.disabled=importing;
  noteBody.hidden=false;makeUrls(record);renderAssets(record);updateCount();setMode(mode);
  stateStatus(record.readError||failed.has(active)?'Lokale Speicherung nicht verfügbar. ZIP-Backup sichern.':record.note.updatedAt?'Lokal gespeichert':'Noch keine Notiz',record.readError||failed.has(active));
 }
 async function select(c){
  const token=++selectionToken;
  active=c&&exists(c)?c:null;revoke();
  if(!active){box.hidden=true;$('notebookEmpty').hidden=false;noteBody.hidden=true;editor.value='';keyword.value='';return}
  box.hidden=false;$('notebookEmpty').hidden=true;
  noteBody.hidden=true;editor.disabled=true;keyword.disabled=true;stateStatus('Lädt …');
  await Promise.allSettled([...pending]);
  if(token!==selectionToken)return;
  if(cache.has(active)&&!failed.has(active)&&!cache.get(active).readError)cache.delete(active);
  const record=await ensure(active);
  if(token!==selectionToken||record.note.character!==active)return;
  refresh(record);
 }
 function insertText(text,before='',after=''){
  const record=active&&cache.get(active);if(!record||importing)return;
  editor.focus();const a=editor.selectionStart??editor.value.length,b=editor.selectionEnd??a,fragment=editor.value.slice(a,b);
  const replacement=text!==null?text:before+fragment+after;
  if(editor.value.length-(b-a)+replacement.length>N.maxMarkdown){stateStatus('Maximal 200.000 Zeichen pro Notiz.',true);return}
  editor.setRangeText(replacement,a,b,'end');persist(record,editor.value);updateCount();
  if(text===null&&fragment==='')editor.setSelectionRange(a+before.length,a+before.length);
 }
 async function addImages(files,c=active){
  if(!c||!exists(c)||importing)return;
  const record=await ensure(c);
  const warnings=[],added=[];
  for(const file of files){
   try{
    const asset=N.makeAsset(c,file);
    if(record.assets.length>=120)throw Error('Maximal 120 Anhänge pro Notiz.');
    if(record.assets.reduce((sum,a)=>sum+a.blob.size,0)+asset.blob.size>100*1024*1024)throw Error('Maximal 100 MB Bilder pro Notiz.');
    record.assets.push(asset);added.push(asset);
    try{if(record.readError)throw Error('Notiz nicht lesbar');await tracking(db.putAsset(asset))}catch{unsavedAssets.add(asset.key);failed.add(c)}
   }catch(e){warnings.push(e.message)}
  }
  if(added.length){
   const markdown=added.map(N.imageMarkdown).join('\n\n');
   if(active===c){setMode('edit');makeUrls(record);renderAssets(record);insertText('\n\n'+markdown+'\n')}
   else persist(record,record.note.markdown+'\n\n'+markdown+'\n');
  }
  if(warnings.length)stateStatus(warnings.join(' '),true,c);
 }
 async function download(blob,name){
  if(window.AndroidAtlas){return window.AtlasAndroidExport(blob,name);}
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 async function collect(only=null){
  await Promise.allSettled([...pending]);let saved={notes:[],assets:[]};
  try{if(only){const b=await db.load(only);saved={notes:b.note?[b.note]:[],assets:b.assets}}else saved=await db.getAll()}catch{if(!only||!cache.has(only))throw Error('Notebook-Datenbank nicht lesbar.')}
  const list=new Map(saved.notes.map(n=>[n.character,n])),images=new Map(saved.assets.map(a=>[a.key,a]));
  for(const [c,r] of cache){
   if(only&&c!==only)continue;
   if(r.note.updatedAt&&(!list.has(c)||r.note.updatedAt>=list.get(c).updatedAt))list.set(c,r.note);
   for(const a of r.assets)images.set(a.key,a);
  }
  return {notes:[...list.values()],assets:[...images.values()]};
 }
 async function exportNotes(only=null){
  const buttons=[$('noteExport'),$('exportNotebook')];buttons.forEach(b=>b.disabled=true);
  try{
   const bundle=await collect(only),notes=only?bundle.notes.filter(n=>n.character===only):bundle.notes;
   if(!notes.length)throw Error('Noch keine Notizen zum Exportieren.');
   const selected=new Set(notes.map(n=>n.character)),blob=await N.makeBackup(notes,bundle.assets.filter(a=>selected.has(a.character)));
   await download(blob,(only?'Kanji_'+only:'Kanji_Atlas_Notizbuch')+'_'+dateName()+'.zip');if(!window.AndroidAtlas){globalStatus('Notebook-Backup erstellt.');stateStatus('ZIP exportiert.');}
  }catch(e){globalStatus(e.message,true);stateStatus(e.message,true)}
  finally{buttons.forEach(b=>b.disabled=false)}
 }
 function globalStatus(text,error=false){const el=$('notebookBackupStatus');el.textContent=text;el.classList.toggle('error',error)}
 async function importBackup(file){
  if(!file||importing)return;
  importing=true;editor.disabled=true;keyword.disabled=true;
  try{
   globalStatus('Liest Notebook-Backup …');
   const bundle=await N.readBackup(file,N.validChar);
   await Promise.allSettled([...pending]);if(failed.size)throw Error('Nicht alle lokalen Änderungen sind gespeichert. Sichere diese zuerst als ZIP.');
   const result=await db.merge(bundle);
   // UI drafts were persisted before the merge; reload current note from the new DB state.
   cacheEpoch++;cache.clear();loading.clear();if(active)await select(active);
   globalStatus(result.changed+' Notizen importiert, '+result.kept+' neuere oder gleiche Notizen beibehalten.');
  }catch(e){globalStatus('Import fehlgeschlagen: '+e.message,true)}finally{importing=false;if(active&&cache.has(active)){editor.disabled=false;keyword.disabled=false}}
 }
 editor.addEventListener('input',()=>{if(!importing&&active&&cache.has(active)){persist(cache.get(active),editor.value,keyword.value);updateCount()}});
 keyword.addEventListener('input',()=>{if(!importing&&active&&cache.has(active))persist(cache.get(active),editor.value,keyword.value)});
 editor.addEventListener('paste',e=>{const files=Array.from(e.clipboardData?.items||[]).filter(i=>i.kind==='file'&&i.type.startsWith('image/')).map(i=>i.getAsFile()).filter(Boolean);if(files.length){e.preventDefault();addImages(files)}});
 editor.addEventListener('dragover',e=>{if(Array.from(e.dataTransfer?.types||[]).includes('Files'))e.preventDefault()});
 editor.addEventListener('drop',e=>{const files=Array.from(e.dataTransfer?.files||[]);if(files.length){e.preventDefault();addImages(files)}});
 $('noteEditMode').onclick=()=>setMode('edit');$('notePreviewMode').onclick=()=>setMode('preview');
 toolbar.addEventListener('click',e=>{
  const btn=e.target.closest('[data-md]');if(!btn)return;
  switch(btn.dataset.md){
   case 'heading':insertText(null,'## ','');break;
   case 'bold':insertText(null,'**','**');break;
   case 'italic':insertText(null,'*','*');break;
   case 'list':insertText(null,'- ','');break;
   case 'link':insertText(null,'[[',']]');break;
  }
 });
 $('noteAddImage').onclick=()=>$('noteImageFile').click();
 $('noteImageFile').onchange=e=>{const files=Array.from(e.target.files||[]);e.target.value='';addImages(files)};
 $('noteExport').onclick=()=>active&&exportNotes(active);
 $('noteMarkdown').onclick=()=>{if(active&&cache.has(active)){const r=cache.get(active);download(new Blob([r.note.markdown],{type:'text/markdown;charset=utf-8'}),(characterLabel(active).replace(/[^\p{L}\p{N}._-]+/gu,'_').slice(0,80)||'Note')+'.md').catch(e=>stateStatus(e.message,true));if(r.assets.length)stateStatus('Nur Markdown exportiert. Für Bilder bitte das ZIP verwenden.')}};
 $('exportNotebook').onclick=()=>exportNotes();
 $('importNotebook').onclick=()=>$('notebookFile').click();
 $('notebookFile').onchange=e=>{const file=e.target.files?.[0];e.target.value='';importBackup(file)};
 preview.addEventListener('click',e=>{const btn=e.target.closest('[data-note-kanji]');if(btn&&exists(btn.dataset.noteKanji))window.KanjiNotebookNavigate?.(btn.dataset.noteKanji)});
 async function reviewData(c){
  await Promise.allSettled([...pending]);
  if(failed.has(c))throw Error('Notiz enthält nicht gespeicherte Änderungen. Bitte zuerst sichern.');
  return db.load(c);
 }
 async function migrateBrowser(){
  if(importing)throw Error('Import läuft bereits.');
  importing=true;editor.disabled=true;keyword.disabled=true;
  try{
   await Promise.allSettled([...pending]);if(failed.size)throw Error('Nicht alle Änderungen gespeichert.');
   const old=N.openStore(window.indexedDB);const bundle=await old.getAll();
   if(!bundle.notes.length&&!bundle.assets.length)return {changed:0,kept:0};
   const result=await db.merge(bundle);cacheEpoch++;cache.clear();loading.clear();if(active)await select(active);return result;
  }finally{importing=false;if(active&&cache.has(active)){editor.disabled=false;keyword.disabled=false}}
 }
 window.KanjiNotebook=Object.freeze({select,reviewData,migrateBrowser,flush:async()=>{await Promise.allSettled([...pending]);if(failed.size)throw Error('Ungespeicherte Notizen vorhanden.');},setCharacters:(list,label,reference)=>{validCharacters=new Set(list);characterLabel=label|| (c=>c);referenceResolver=reference||null},forget:c=>{cache.delete(c);loading.delete(c);if(active===c)select(null)}});
})();
