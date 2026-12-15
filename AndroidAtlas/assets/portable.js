/* Same-origin API. Browser storage is used only by explicit legacy migration. */
(function(){
 'use strict';
 const chars=c=>new URLSearchParams({character:c}).toString();
 const N=NotebookCore;
 async function request(path,options={}){
  let res;
  if(window.AndroidAtlas && (options.method==='POST'||!path.startsWith('/api/asset?'))){
   let body=options.body||'';
   if(body instanceof Blob){
    const bytes=new Uint8Array(await body.arrayBuffer());let binary='';
    for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
    body=btoa(binary);
   }
   const answer=JSON.parse(window.AndroidAtlas.request(options.method||'GET',path,body));
   res=new Response(JSON.stringify(answer.data),{status:answer.status,headers:{'Content-Type':'application/json'}});
  }else res=await fetch(path,{cache:'no-store',...options});
  if(!res.ok){let message='HTTP '+res.status;try{message=(await res.json()).error||message}catch{};const err=Error(message);err.status=res.status;throw err}
  return res;
 }
 const json=async path=>(await request(path)).json();
 const post=async(path,data)=>(await request(path,{method:'POST',headers:{'Content-Type':'application/json','X-Atlas-Request':'1'},body:JSON.stringify(data)})).json();
 async function fetchAsset(a){
  const q=new URLSearchParams({character:a.character,name:a.name});
  const response=await request('/api/asset?'+q);
  const blob=await response.blob();
  return N.validateAsset({...a,blob:new Blob([blob],{type:a.type})});
 }
 async function loadNotebook(c){
  const b=await json('/api/notebook?'+chars(c));
  return {note:b.note,assets:await Promise.all(b.assets.map(fetchAsset))};
 }
 async function encodedAsset(a){
  const bytes=new Uint8Array(await a.blob.arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {character:a.character,name:a.name,type:a.type,base64:btoa(binary)};
 }
 const notebook=Object.freeze({
  getNote:async c=>(await json('/api/notebook?'+chars(c))).note,
  getAssets:async c=>loadNotebook(c).then(b=>b.assets),
  load:loadNotebook,
  putNote:n=>post('/api/note',n),
  putAsset:async a=>{
   const q=new URLSearchParams({character:a.character,name:a.name,type:a.type});
   return (await request('/api/asset?'+q,{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Atlas-Request':'1'},body:a.blob})).json();
  },
  deleteAsset:a=>post('/api/asset/delete',{character:a.character,name:a.name}),
  getAll:async()=>{const b=await json('/api/notebook/all');return {notes:b.notes,assets:await Promise.all(b.assets.map(fetchAsset))}},
  merge:async bundle=>{
   const assets=[];for(const a of bundle.assets)assets.push(await encodedAsset(a));
   return post('/api/notebook/merge',{notes:bundle.notes,assets});
  }
 });
 window.AtlasAPI=Object.freeze({
  state:()=>json('/api/state'),
  suggestions:(id,candidates)=>post('/api/suggestions',{id,candidates}),
  known:(c,known)=>post('/api/known',{character:c,known}),
  enroll:c=>post('/api/enroll',{character:c}),
  suspend:(c,suspended)=>post('/api/suspend',{character:c,suspended}),
  review:(character,rating,revision,requestId)=>post('/api/review',{character,rating,revision,requestId}),
  importLegacy:raw=>post('/api/legacy/import',raw),
  networks:Object.freeze({
   list:()=>json('/api/networks'),
   get:id=>json('/api/network?'+new URLSearchParams({id})),
   byKey:key=>json('/api/network/key?'+new URLSearchParams({key})),
   create:data=>post('/api/networks/create',data),
   edit:data=>post('/api/networks/edit',data),
   delete:data=>post('/api/networks/delete',data),
   save:data=>post('/api/network/node',data),
   remove:data=>post('/api/network/delete-node',data),
   import:data=>post('/api/networks/import',data),
   encodeAsset:encodedAsset
  }),
  notebook
 });
})();
