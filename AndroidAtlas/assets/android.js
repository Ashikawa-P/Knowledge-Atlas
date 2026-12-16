/* Native Android document export. No blob URL downloads depend on browser support. */
window.AtlasAndroidExport=async function(blob,name){
 const bridge=window.AndroidAtlas;if(!bridge)throw Error('Android-Dateiverwaltung fehlt.');
 const check=err=>{if(err)throw Error(err)};
 check(bridge.beginExport(name,blob.type.split(';')[0]||'application/octet-stream'));
 try{
  for(let offset=0;offset<blob.size;offset+=262144){
   const buffer=new Uint8Array(await blob.slice(offset,offset+262144).arrayBuffer());let binary='';
   for(let p=0;p<buffer.length;p+=0x8000)binary+=String.fromCharCode(...buffer.subarray(p,p+0x8000));
   check(bridge.appendExport(btoa(binary)));
  }
  check(bridge.finishExport());
 }catch(e){bridge.cancelExport();throw e}
};
