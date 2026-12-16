/* Same-origin API. Browser storage is used only by explicit legacy migration. */
(function(){
 'use strict';
 async function request(path,options={}){
  let res;
  if(window.AndroidAtlas){
   let body=options.body||'';
   const answer=JSON.parse(window.AndroidAtlas.request(options.method||'GET',path,body));
   res=new Response(JSON.stringify(answer.data),{status:answer.status,headers:{'Content-Type':'application/json'}});
  }else res=await fetch(path,{cache:'no-store',...options});
  if(!res.ok){let message='HTTP '+res.status;try{message=(await res.json()).error||message}catch{};const err=Error(message);err.status=res.status;throw err}
  return res;
 }
 const json=async path=>(await request(path)).json();
 const post=async(path,data)=>(await request(path,{method:'POST',headers:{'Content-Type':'application/json','X-Atlas-Request':'1'},body:JSON.stringify(data)})).json();
 window.AtlasAPI=Object.freeze({
  state:()=>json('/api/state'),
  suggestions:(id,candidates)=>post('/api/suggestions',{id,candidates}),
  known:(c,known)=>post('/api/known',{character:c,known}),
  capsule:(c,enabled)=>post('/api/capsule',{character:c,enabled}),
  meaningOnly:(c,enabled)=>post('/api/meaning-only',{character:c,enabled}),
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
   saveRelation:data=>post('/api/network/relation',data),
   deleteRelation:data=>post('/api/network/delete-relation',data),
   save:data=>post('/api/network/node',data),
   remove:data=>post('/api/network/delete-node',data),
   import:data=>post('/api/networks/import',data)
  })
 });
})();
