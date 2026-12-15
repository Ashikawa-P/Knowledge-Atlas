/* Kanji Atlas 0.3: portable Markdown notebook data, rendering, ZIP and storage. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.NotebookCore=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const schema=1,maxImage=12*1024*1024,maxArchive=150*1024*1024,maxMarkdown=200000;
 const mimeExt=Object.freeze({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif','image/bmp':'bmp'});
 const validChar=c=>typeof c==='string'&&(/^n_[0-9a-f]{32}$/.test(c)||Array.from(c).length===1&&/^[\p{L}\p{S}]$/u.test(c)&&!/[\\/:*?"<>|]/.test(c));
 const validDate=d=>typeof d==='string'&&Number.isFinite(Date.parse(d));
 const code=c=>/^n_[0-9a-f]{32}$/.test(c)?c:c.codePointAt(0).toString(16).toUpperCase();
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const empty=c=>({character:c,markdown:'',updatedAt:null,keyword:''});
 const assetKey=(c,name)=>c+'|'+name;
 const assetPath=(c,name)=>'attachments/'+code(c)+'/'+name;
 const validName=name=>typeof name==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(name)&&!name.includes('..');
 function validateNote(n){
  if(!n||!validChar(n.character)||typeof n.markdown!=='string'||n.markdown.length>maxMarkdown||!validDate(n.updatedAt))throw Error('Ungültige Markdown-Notiz.');
  if(n.keyword!==undefined&&(typeof n.keyword!=='string'||n.keyword.length>500))throw Error('Ungültige eigene Bedeutung.');
  const result={character:n.character,markdown:n.markdown,updatedAt:new Date(n.updatedAt).toISOString()};
  if(n.keyword!==undefined)result.keyword=n.keyword;return result;
 }
 function validateAsset(a){
  if(!a||!validChar(a.character)||!validName(a.name)||!Object.hasOwn(mimeExt,a.type)||!(a.blob instanceof Blob)||a.blob.size>maxImage||a.blob.size===0||!a.name.endsWith('.'+mimeExt[a.type]))throw Error('Ungültiger Bildanhang.');
  return {key:assetKey(a.character,a.name),character:a.character,name:a.name,type:a.type,blob:a.blob};
 }
 function makeAsset(c,file){
  const extension=mimeExt[file.type];
  if(!extension)throw Error('Bitte PNG, JPEG, WebP, GIF, AVIF oder BMP verwenden.');
  if(file.size>maxImage||!file.size)throw Error('Ein Bild darf maximal 12 MB groß und nicht leer sein.');
  const base=(file.name||'bild').replace(/\.[^.]*$/,'').normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,55)||'bild';
  const id=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  return validateAsset({character:c,name:base+'-'+id+'.'+extension,type:file.type,blob:file});
 }
 function imageMarkdown(asset){return '!['+asset.name.replace(/-[a-f0-9-]{30,}\.[^.]+$/i,'').replace(/\]/g,'')+']('+assetPath(asset.character,asset.name)+')'}
 function renderMarkdown(markedApi,markdown,resolveImage,resolveChar=validChar,labelChar=c=>c){
  // The parser runs locally; raw HTML is escaped and user URLs are never interpreted
  // as scripts. Images only point to our own in-memory attachment URLs.
  const md=new markedApi.Marked();
  md.use({gfm:true,breaks:true,renderer:{
   html({text}){return escape(text)},
   link({href,title,tokens}){
    const label=this.parser.parseInline(tokens);
    if(typeof href==='string'&&/^(https?:\/\/|mailto:)/i.test(href)&&!/[\x00-\x20\x7f]/.test(href)){
      return '<a href="'+escape(href)+'" target="_blank" rel="noopener noreferrer"'+(title?' title="'+escape(title)+'"':'')+'>'+label+'</a>';
    }
    return '<span class="note-unsafe-link">'+label+'</span>';
   },
   image({href,text,title}){
    const src=typeof href==='string'?resolveImage(href):null;
    return typeof src==='string'&&src.startsWith('blob:')?'<img src="'+escape(src)+'" alt="'+escape(text)+'"'+(title?' title="'+escape(title)+'"':'')+' loading="lazy">':'<span class="note-missing-image">[Bild: '+escape(text||'Anhang nicht vorhanden')+']</span>';
   }
  },extensions:[{
   name:'kanjiReference',level:'inline',start(src){return src.indexOf('[[')},
   tokenizer(src){const m=/^\[\[([^\[\]\n]+)\]\]/u.exec(src);if(m){const ref=resolveChar(m[1]);if(ref)return {type:'kanjiReference',raw:m[0],character:typeof ref==='string'?ref:m[1]}}},
   renderer(token){return '<button type="button" class="note-kanji-reference" data-note-kanji="'+escape(token.character)+'">'+escape(labelChar(token.character))+'</button>'}
  }]});
  return md.parse(markdown||'');
 }
 // Standard uncompressed ZIP (STORE). Files are portable UTF-8 Markdown and raster
 // images; the JSON manifest holds only metadata for reversible notebook backups.
 const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
 const crcTable=new Uint32Array(256);
 for(let i=0;i<256;i++){let n=i;for(let j=0;j<8;j++)n=(n&1)?(0xedb88320^(n>>>1)):n>>>1;crcTable[i]=n>>>0}
 function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
 const put16=(v,p,n)=>v.setUint16(p,n,true),put32=(v,p,n)=>v.setUint32(p,n,true);
 const safePath=p=>typeof p==='string'&&p.length<400&&!p.includes('\\')&&!p.startsWith('/')&&!p.split('/').some(x=>!x||x==='.'||x==='..');
 async function zip(files){
  const blocks=[],central=[],names=new Set();let offset=0,centralSize=0;
  if(files.length>65535)throw Error('Zu viele Dateien für das ZIP.');
  for(const f of files){
   if(!safePath(f.path)||names.has(f.path))throw Error('Ungültiger oder doppelter Dateiname.');names.add(f.path);
   const name=encoder.encode(f.path),bytes=typeof f.bytes==='string'?encoder.encode(f.bytes):f.bytes instanceof Uint8Array?f.bytes:new Uint8Array(await f.bytes.arrayBuffer());
   if(offset+30+name.length+bytes.length>maxArchive)throw Error('Das Notebook-ZIP überschreitet 150 MB. Bitte einzelne Notizen exportieren.');
   const checksum=crc32(bytes),loc=new Uint8Array(30+name.length),l=new DataView(loc.buffer);
   put32(l,0,0x04034b50);put16(l,4,20);put16(l,6,0x0800);put16(l,8,0);put16(l,12,0x21);put32(l,14,checksum);put32(l,18,bytes.length);put32(l,22,bytes.length);put16(l,26,name.length);loc.set(name,30);
   const cen=new Uint8Array(46+name.length),v=new DataView(cen.buffer);
   put32(v,0,0x02014b50);put16(v,4,20);put16(v,6,20);put16(v,8,0x0800);put16(v,10,0);put16(v,14,0x21);put32(v,16,checksum);put32(v,20,bytes.length);put32(v,24,bytes.length);put16(v,28,name.length);put32(v,42,offset);cen.set(name,46);
   blocks.push(loc,bytes);central.push(cen);offset+=loc.length+bytes.length;centralSize+=cen.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);put32(e,0,0x06054b50);put16(e,8,files.length);put16(e,10,files.length);put32(e,12,centralSize);put32(e,16,offset);
  if(offset+centralSize+22>maxArchive)throw Error('ZIP zu groß.');
  return new Blob([...blocks,...central,end],{type:'application/zip'});
 }
 async function unzip(blob){
  if(blob.size>maxArchive||blob.size<22)throw Error('Das ZIP ist leer oder zu groß.');
  const bytes=new Uint8Array(await blob.arrayBuffer()),v=new DataView(bytes.buffer),files=new Map();
  let eocd=-1;
  for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(v.getUint32(p,true)===0x06054b50&&p+22+v.getUint16(p+20,true)===bytes.length){eocd=p;break}
  if(eocd<0||v.getUint16(eocd+4,true)||v.getUint16(eocd+6,true))throw Error('Ungültiges ZIP-Verzeichnis.');
  const count=v.getUint16(eocd+10,true),centralSize=v.getUint32(eocd+12,true),offset=v.getUint32(eocd+16,true);
  if(count>10000||offset+centralSize!==eocd)throw Error('Ungültiges ZIP-Verzeichnis.');
  let p=offset,total=0;
  for(let i=0;i<count;i++){
   if(p+46>eocd||v.getUint32(p,true)!==0x02014b50)throw Error('Ungültiger ZIP-Eintrag.');
   const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),checksum=v.getUint32(p+16,true),packed=v.getUint32(p+20,true),size=v.getUint32(p+24,true),nl=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),local=v.getUint32(p+42,true);
   if(p+46+nl+extra+comment>eocd||flags&1||local+30>offset||v.getUint32(local,true)!==0x04034b50)throw Error('Ungültiger ZIP-Eintrag.');
   const path=decoder.decode(bytes.subarray(p+46,p+46+nl));p+=46+nl+extra+comment;
   if(path.endsWith('/')&&packed===0)continue;
   if(!safePath(path)||files.has(path)||size>maxArchive||total+size>maxArchive)throw Error('Ungültiger ZIP-Dateiname oder Größenlimit.');
   const localNameLen=v.getUint16(local+26,true),localExtraLen=v.getUint16(local+28,true),start=local+30+localNameLen+localExtraLen;
   if(start+packed>offset||decoder.decode(bytes.subarray(local+30,local+30+localNameLen))!==path||v.getUint16(local+8,true)!==method)throw Error('Ungültiger lokaler ZIP-Eintrag.');
   let result;
   if(method===0&&packed===size)result=bytes.slice(start,start+packed);
   else if(method===8&&typeof DecompressionStream==='function'){
    const stream=new Blob([bytes.subarray(start,start+packed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const chunks=[];let length=0;const reader=stream.getReader();
    try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>size)throw Error('ZIP-Größenlimit überschritten.');chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
    result=new Uint8Array(length);let pos=0;for(const chunk of chunks){result.set(chunk,pos);pos+=chunk.length}
   }else throw Error('Nicht unterstützte ZIP-Kompression.');
   if(result.length!==size||crc32(result)!==checksum)throw Error('ZIP-Prüfsumme stimmt nicht.');
   files.set(path,result);total+=size;
  }
  if(p!==eocd)throw Error('Ungültige ZIP-Verzeichnisgröße.');
  return files;
 }
 async function makeBackup(notes,assets){
  const records=notes.map(validateNote),byChar=new Map(records.map(n=>[n.character,n]));
  const validated=assets.map(validateAsset).filter(a=>byChar.has(a.character));
  const manifest={schema,notes:records.map(n=>({character:n.character,updatedAt:n.updatedAt,keyword:n.keyword||undefined,file:'notes/'+n.character+'.md'})),assets:validated.map(a=>({character:a.character,name:a.name,type:a.type,file:'notes/'+assetPath(a.character,a.name)}))};
  const files=[{path:'kanji-atlas-notebook.json',bytes:JSON.stringify(manifest,null,2)},...records.map(n=>({path:'notes/'+n.character+'.md',bytes:n.markdown})),...validated.map(a=>({path:'notes/'+assetPath(a.character,a.name),bytes:a.blob}))];
  return zip(files);
 }
 async function readBackup(blob,allowed=validChar){
  const files=await unzip(blob),raw=files.get('kanji-atlas-notebook.json');
  if(!raw)throw Error('Kein Kanji-Atlas-Notebook-Backup.');
  const m=JSON.parse(decoder.decode(raw));
  if(m.schema!==schema||!Array.isArray(m.notes)||!Array.isArray(m.assets))throw Error('Unbekanntes Notebook-Format.');
  const chars=new Set(),keys=new Set(),notes=[],assets=[];
  for(const n of m.notes){
   if(!validChar(n.character)||!allowed(n.character)||chars.has(n.character)||n.file!=='notes/'+n.character+'.md'||!files.has(n.file))throw Error('Ungültige Notiz im Backup.');
   chars.add(n.character);notes.push(validateNote({character:n.character,markdown:decoder.decode(files.get(n.file)),updatedAt:n.updatedAt,...(n.keyword!==undefined?{keyword:n.keyword}:{})}));
  }
  for(const a of m.assets){
   if(!chars.has(a.character)||!validName(a.name)||a.file!=='notes/'+assetPath(a.character,a.name)||!files.has(a.file)||keys.has(assetKey(a.character,a.name)))throw Error('Ungültiger Bildanhang im Backup.');
   keys.add(assetKey(a.character,a.name));assets.push(validateAsset({character:a.character,name:a.name,type:a.type,blob:new Blob([files.get(a.file)],{type:a.type})}));
  }
  return {notes,assets};
 }
 function openStore(indexedDB){
  let dbPromise;
  function db(){
   if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
    if(!indexedDB){reject(Error('IndexedDB nicht verfügbar.'));return}
    const req=indexedDB.open('kanji-atlas-notebook',1);
    req.onupgradeneeded=()=>{const d=req.result;d.createObjectStore('notes',{keyPath:'character'});d.createObjectStore('assets',{keyPath:'key'}).createIndex('character','character')};
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('Notebook-Datenbank nicht erreichbar.'));req.onblocked=()=>reject(Error('Notebook-Datenbank ist blockiert.'));
   });
   return dbPromise;
  }
  function request(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}
  async function transact(names,mode,callback){
   const d=await db(),tx=d.transaction(names,mode);
   const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('Notebook-Transaktion abgebrochen.'));tx.onerror=()=>reject(tx.error||Error('Speichern fehlgeschlagen.'))});
   // Consume errors from completion even if callback fails first.
   done.catch(()=>{});
   try{const result=await callback(tx);await done;return result}catch(e){try{tx.abort()}catch{}throw e}
  }
  return Object.freeze({
   getNote:c=>transact(['notes'],'readonly',tx=>request(tx.objectStore('notes').get(c))),
   getAssets:c=>transact(['assets'],'readonly',tx=>request(tx.objectStore('assets').index('character').getAll(c))),
   putNote:n=>{const value=validateNote(n);return transact(['notes'],'readwrite',tx=>request(tx.objectStore('notes').put(value)))},
   putAsset:a=>{const value=validateAsset(a);return transact(['assets'],'readwrite',tx=>request(tx.objectStore('assets').put(value)))},
   deleteAsset:a=>transact(['assets'],'readwrite',tx=>request(tx.objectStore('assets').delete(a.key))),
   getAll:()=>transact(['notes','assets'],'readonly',async tx=>{const [notes,assets]=await Promise.all([request(tx.objectStore('notes').getAll()),request(tx.objectStore('assets').getAll())]);return {notes,assets}}),
   merge:bundle=>transact(['notes','assets'],'readwrite',async tx=>{
    const ns=tx.objectStore('notes'),as=tx.objectStore('assets');
    const [notes,assets]=await Promise.all([request(ns.getAll()),request(as.getAll())]);
    const existing=new Map(notes.map(n=>[n.character,n])),assetKeys=new Set(assets.map(a=>a.key));let changed=0,kept=0;
    for(const n of bundle.notes){const value=validateNote(n),old=existing.get(n.character);if(!old||n.updatedAt>old.updatedAt){ns.put(value);changed++}else kept++}
    for(const a of bundle.assets){const value=validateAsset(a);if(!assetKeys.has(value.key)){as.put(value);assetKeys.add(value.key)}}
    return {changed,kept};
   })
  });
 }
 return Object.freeze({schema,maxImage,maxArchive,maxMarkdown,mimeExt,validChar,empty,validateNote,validateAsset,assetPath,makeAsset,imageMarkdown,renderMarkdown,zip,unzip,makeBackup,readBackup,openStore});
});
