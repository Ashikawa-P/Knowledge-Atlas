/* Kanji Atlas learning colors and legacy backup reader.
 * Deliberately separates a manual assessment from a measured review result
 * and from an inferred memory stability or understanding score.
 */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.KanjiLearning=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const schema=1, key='kanji-atlas/learning/v1';
  const legacyLabels=Object.freeze({unrated:'Nicht bewertet',failed:'Nicht abrufbar',cued:'Nur mit Hilfe',effortful:'Mühsam abrufbar',recalled:'Selbstständig',reliable:'Sicher abrufbar',durable:'Langfristig bestätigt'});
  const levels=Object.freeze([
    {id:'unrated',label:'Neu',color:'#9aa3b0',description:'Noch keine echte Wiederholung bewertet.'},
    {id:'failed',label:'Nicht erinnert',color:'#ef676c',description:'Letzte Wiederholung mit Falsch bewertet.'},
    {id:'cued',label:'1 richtig',color:'#f39b57',description:'Eine erfolgreiche Wiederholung in Folge.'},
    {id:'effortful',label:'2 richtig',color:'#ecd064',description:'Zwei erfolgreiche Wiederholungen in Folge.'},
    {id:'recalled',label:'3 richtig',color:'#a7d66e',description:'Drei erfolgreiche Wiederholungen in Folge.'},
    {id:'reliable',label:'4+ richtig',color:'#58cb86',description:'Mindestens vier erfolgreiche Wiederholungen in Folge.'},
    {id:'durable',label:'4+ richtig',color:'#58cb86',description:'Mindestens fünf erfolgreiche Wiederholungen in Folge.'}
  ].map(Object.freeze));
  const map=new Map(levels.map((v,i)=>[v.id,i]));
  const validLevel=id=>map.has(id);
  const fresh=()=>({schema,assessments:Object.create(null),events:[]});
  const validChar=c=>typeof c==='string'&&Array.from(c).length===1;
  const validDate=d=>typeof d==='string'&&Number.isFinite(Date.parse(d));
  function decode(raw){
    const src=typeof raw==='string'?JSON.parse(raw):raw;
    if(!src||src.schema!==schema||!src.assessments||typeof src.assessments!=='object'||Array.isArray(src.assessments)||!Array.isArray(src.events))throw Error('Dieses Format wird nicht unterstützt.');
    const dst=fresh();
    for(const [c,a] of Object.entries(src.assessments)){
      if(!validChar(c)||!a||!validLevel(a.level)||!validDate(a.updatedAt))throw Error('Ungültiger Lernstand im Backup.');
      dst.assessments[c]={level:a.level,updatedAt:new Date(a.updatedAt).toISOString()};
    }
    const ids=new Set();
    for(const e of src.events){
      if(!e||!validChar(e.character)||!validLevel(e.level)||!validDate(e.at)||e.source!=='manual-assessment'||typeof e.id!=='string'||e.id.length>120)throw Error('Ungültiges Bewertungsereignis.');
      if(!ids.has(e.id)){ids.add(e.id);dst.events.push({id:e.id,character:e.character,level:e.level,at:new Date(e.at).toISOString(),source:e.source})}
    }
    return dst;
  }
  function load(storage){
    try{const raw=storage.getItem(key);return {state:raw?decode(raw):fresh(),error:null}}
    catch(e){return {state:fresh(),error:'Der lokale Lernstand ist nicht lesbar. Änderungen können möglicherweise nicht gespeichert werden.'}}
  }
  function assessment(state,c){return state.assessments[c]||{level:'unrated',updatedAt:null}}
  function getLevel(state,c){return levels[map.get(assessment(state,c).level)??0]}
  function rank(state,c){return map.get(assessment(state,c).level)??0}
  function assess(state,c,id,at=new Date().toISOString()){
    if(!validChar(c)||!validLevel(id)||!validDate(at))throw Error('Ungültige Bewertung.');
    at=new Date(at).toISOString();
    const eventId=(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function')?crypto.randomUUID():at+'-'+Math.random().toString(36).slice(2);
    state.assessments[c]={level:id,updatedAt:at};
    state.events.push({id:eventId,character:c,level:id,at,source:'manual-assessment'});
    return state;
  }
  function save(storage,state){storage.setItem(key,JSON.stringify(state))}
  function merge(a,b){
    const result=decode(a), incoming=decode(b);
    for(const [c,x] of Object.entries(incoming.assessments)){
      const former=result.assessments[c];
      if(!former||x.updatedAt>former.updatedAt)result.assessments[c]=x;
    }
    const ids=new Set(result.events.map(x=>x.id));
    for(const event of incoming.events)if(!ids.has(event.id)){result.events.push(event);ids.add(event.id)}
    result.events.sort((a,b)=>a.at.localeCompare(b.at));
    return result;
  }
  function edgeLevel(state,parent,component,isVariant=false){
    // Structural edge pair is [compound, component]. An edge visualizes the
    // component's assessed availability, not independent relationship mastery.
    return isVariant?levels[Math.min(rank(state,parent),rank(state,component))]:getLevel(state,component);
  }
  return Object.freeze({schema,key,levels,legacyLabels,fresh,decode,load,save,assess,assessment,getLevel,rank,edgeLevel,merge});
});
