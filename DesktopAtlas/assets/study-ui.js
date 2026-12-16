/* Self-directed enrollment + due-only FSRS sessions. All authoritative data are server-side. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id),A=window.AtlasAPI,L=KanjiLearning;
 const dialog=$('reviewDialog');
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const valid=()=>state!==null;
 const fmt=d=>d?new Date(d).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'}):'—';
 const level=c=>L.levels.find(l=>l.id===c?.level)||L.levels[0];
 let suggestionPending=false,suggestionEpoch=0,suggestionResult=null;
 let preferredAnchor=null,dueMarkup='',hooks=null,state=null,rawState=null,busy=false,fetching=false,connectionError='',active=null,revealed=false,revealToken=0,skipped=new Set(),urls=[],pendingRating=null,timer=null,mutationEpoch=0;
 function update(data){
  if(!data||data.schema!==1||!data.cards||!Array.isArray(data.due)||!data.legacy)throw Error('Keine gültige Atlas-Datenbank.');
  rawState=data;
  if(hooks){
   const items=Object.fromEntries(Object.entries(data.items||{}).filter(([id,v])=>hooks.node(v.anchor)));
   const cards=Object.fromEntries(Object.entries(data.cards).filter(([id])=>items[id]));
   const groups=Object.fromEntries(Object.entries(data.groups||{}).filter(([id])=>hooks.node(id)));
   const preferences=Object.fromEntries(Object.entries(data.preferences||{}).filter(([id])=>hooks.node(id)));
   const meaningOnly=Object.fromEntries(Object.entries(data.meaningOnly||{}).filter(([id])=>hooks.node(id)));
   const known=Object.fromEntries(Object.entries(data.known||{}).filter(([id])=>hooks.node(id)));
   const legacy=Object.fromEntries(Object.entries(data.legacy||{}).filter(([id])=>hooks.node(id)));
   const oldCards=Object.fromEntries(Object.entries(data.cards).filter(([id])=>hooks.node(id)));
   data={...data,cards,items,groups,preferences,meaningOnly,known,legacy,oldCards,due:data.due.filter(id=>items[id])};
  }
  const changed=!state||JSON.stringify(state.cards)!==JSON.stringify(data.cards)||JSON.stringify(state.legacy)!==JSON.stringify(data.legacy)||state.due.join()!==data.due.join()||JSON.stringify(state.known)!==JSON.stringify(data.known)||JSON.stringify(state.groups)!==JSON.stringify(data.groups)||JSON.stringify(state.preferences)!==JSON.stringify(data.preferences)||JSON.stringify(state.items)!==JSON.stringify(data.items)||JSON.stringify(state.meaningOnly)!==JSON.stringify(data.meaningOnly);
  state=data;connectionError='';
  if(changed)hooks?.update(data);renderPanel();
 }
 function error(message){connectionError=message;renderPanel();hooks?.notice(message,true)}
 async function sync(force=false){
  if(busy||fetching||(!force&&window.AtlasScreens?.isNavigating()))return;
  fetching=true;const epoch=mutationEpoch;
  try{const hadError=!!connectionError,result=await A.state();if(epoch===mutationEpoch){update(result);if(hadError)hooks?.notice('')}}
  catch(e){if(epoch===mutationEpoch)error('Lokale Datenbank nicht erreichbar. '+e.message)}
  finally{fetching=false}
 }
 function displayError(text){$('reviewError').textContent=text||'';$('reviewError').hidden=!text}
 function renderPanel(){
  $('dueCount').textContent=state?.due.length??'—';
  const badge=$('tabDue');if(badge){badge.hidden=!state?.due.length;badge.textContent=state?.due.length>99?'99+':state?.due.length||'';}
  $('activeCount').textContent=state?Object.values(state.items||{}).filter(c=>c.active).length:'—';
  $('reviewStart').disabled=!valid()||!state.due.length||busy||!!connectionError;
  $('studyStatus').textContent=connectionError||(!valid()?'Datenbank wird geladen …':state.due.length?'':Object.values(state.items||{}).some(c=>c.active)?'Keine Wiederholungen fällig.':'Wähle einen Ausdruck im Explorer zum Lernen aus.');
  $('studyStatus').hidden=!$('studyStatus').textContent;
  const dueSet=new Set(state?.due||[]);let future=null;if(state)for(const card of Object.values(state.cards))if(state.items?.[card.character]?.active&&!dueSet.has(card.character)&&(!future||card.due<future.due))future=card;
  $('nextDue').textContent=future?'Nächste Wiederholung: '+fmt(future.due):'';
  const due=state?.due.slice(0,60)||[];
  const markup=due.map(c=>'<button class="chip state-colored" style="--state-color:'+level(state.cards[c]).color+'" data-review-nav="'+esc(state.items[c].anchor)+'" title="'+esc(hooks.label(state.items[c].anchor)+' · fällig')+'">'+esc(hooks.label(state.items[c].anchor))+'</button>').join('');if(markup!==dueMarkup){$('duePreview').innerHTML=markup;dueMarkup=markup;}
  $('moreDue').textContent=state&&state.due.length>60?'+'+(state.due.length-60):'';
  $('dueHeading').textContent='Fällige Karten';
  if(document.body.dataset.screen==='learning'&&state&&hooks?.networkId)refreshSuggestions();
 }
 function renderSuggestions(result){
  if(!result||result.id!==hooks.networkId()){$('suggestionsSection').hidden=true;return}
  $('suggestionsSection').hidden=result.count===0;
  $('suggestionQuota').textContent=result.items.length+' / '+result.count;
  const graph=hooks.suggestionGraph(),indices=new Map(graph.nodes.map((n,i)=>[n.c,i]));
  $('suggestionList').innerHTML=result.items.filter(c=>indices.has(c)).map(c=>{
   const n=hooks.node(c),d=AtlasSuggestions.detail(indices.get(c),graph,{...state,mastered: c=>hooks.color?.(c)===L.levels[5].color});
   const reason=state.known?.[c]?'Beherrscht':state.groups?.[c]?'Im Lernsystem':d.total?d.known+'/'+d.total+' Voraussetzungen beherrscht':d.uncertain?'Keine vollständige Zerlegung':'Keine Voraussetzungen';
   const color=state.known?.[c]?L.levels[6].color:(hooks.color?.(c)||L.levels[0].color);
   return '<button class="suggestion-row" data-suggestion-nav="'+esc(c)+'"><span class="suggestion-anchor" style="--state-color:'+color+'">'+(hooks.custom()?esc(hooks.label(c)):hooks.glyph(c))+'</span><span class="suggestion-info"><strong>'+esc((n?.m||[]).join(' · '))+'</strong><small>'+esc(reason)+'</small></span><span class="suggestion-arrow" aria-hidden="true">›</span></button>';
  }).join('');
  $('suggestionStatus').textContent=result.items.length?'':'Keine neuen Ausdrücke für heute.';
  $('suggestionStatus').hidden=!!result.items.length;
 }
 async function refreshSuggestions(){
  if(!state||!hooks||suggestionPending||document.body.dataset.screen!=='learning')return;
  const id=hooks.networkId(),epoch=suggestionEpoch;
  if(suggestionResult?.id===id)renderSuggestions(suggestionResult);else $('suggestionsSection').hidden=true;
  suggestionPending=true;
  try{
   const candidates=AtlasSuggestions.rank(hooks.suggestionGraph(),{...state,mastered: c=>hooks.color?.(c)===L.levels[5].color}).slice(0,100);
   const result=await A.suggestions(id,candidates);
   if(epoch===suggestionEpoch&&id===hooks.networkId()){suggestionResult=result;renderSuggestions(result)}
  }catch(e){if(epoch===suggestionEpoch&&id===hooks.networkId()){$('suggestionsSection').hidden=false;$('suggestionQuota').textContent='';$('suggestionList').replaceChildren();$('suggestionStatus').textContent='Vorschläge konnten nicht geladen werden.';$('suggestionStatus').hidden=false}}
  finally{suggestionPending=false;if(epoch!==suggestionEpoch&&document.body.dataset.screen==='learning')refreshSuggestions()}
 }
 function expressionMarkup(c,visible=true){
  if(!visible)return '<span class="prompt-expression">?</span>';
  const meaning=hooks.meaning(c);
  return '<span class="prompt-expression"><span>'+esc(hooks.label(c))+'</span>'+(meaning?'<small class="prompt-meaning">'+esc(meaning)+'</small>':'')+'</span>';
 }
 function relationMarkup(anchor,r,other,showOther=true,showRelation=true){
  const arrow=!showRelation?'?':r.direction==='undirected'?'↔':r.source===anchor?'→':'←';
  return '<div class="relation-prompt">'+expressionMarkup(anchor)+'<span class="prompt-link"><small>'+esc(showRelation?(hooks.relationLabel?.(r)||r.kind):'?')+'</small><b>'+arrow+'</b></span>'+expressionMarkup(other,showOther)+'</div>';
 }
 function detailHTML(c){
  if(!valid())return '<p class="study-empty">Datenbank wird geladen …</p>';
  const g=state.groups?.[c],known=!!state.known?.[c],capsule=!!state.preferences?.[c],hasMeaning=!!hooks.meaning(c),onlyMeaning=!!state.meaningOnly?.[c];
  const rels=hooks.relations(c),ids=Object.keys(state.items||{}).filter(id=>state.items[id].anchor===c);
  const due=ids.filter(id=>state.due.includes(id)).length;
  const menu='<details class="study-options"><summary aria-label="Lernoptionen" title="Lernoptionen">⋮</summary><div class="study-dial"><label class="switch-row">Komplett gelernt <input type="checkbox" role="switch" data-study-action="known" '+(known?'checked':'')+'></label><label class="switch-row">Kapselung zulassen <input type="checkbox" role="switch" data-study-action="capsule" '+(capsule?'checked':'')+' '+(onlyMeaning?'disabled':'')+'></label><label class="switch-row">Nur Bedeutung lernen <input type="checkbox" role="switch" data-study-action="meaning-only" '+(onlyMeaning?'checked':'')+'></label></div></details>';
  const archived=state.oldCards?.[c],canEnroll=onlyMeaning?hasMeaning:rels.length||hasMeaning;
  const prior=archived?'<p class="assessment-meta">Früherer Kartenstand: '+archived.reviews+' Bewertungen (Historie erhalten)</p>':'';
  const knownLabel='<span class="known-label">Komplett gelernt</span>';
  if(known&&(onlyMeaning||!capsule||!rels.length))return '<div class="enrollment-row">'+knownLabel+menu+'</div>'+prior;
  if(!g)return '<div class="enrollment-row"><button class="action enroll-action" data-study-action="enroll" '+(!canEnroll?'disabled title="Zuerst eine Relation oder Bedeutung hinzufügen"':'')+'>+ Lernen</button>'+menu+'</div>'+(known?knownLabel:'')+(canEnroll?'':'<p class="assessment-meta">'+(onlyMeaning?'Zuerst eine Bedeutung hinterlegen.':'Noch keine Relationen oder Bedeutung zum Lernen.')+'</p>')+prior;
  const counts=[...(onlyMeaning?[]:g.capsule?['1 Kapselkarte']:rels.length?[rels.length+' Ausdruckskarten',rels.length+' Relationskarten']:[]),...(hasMeaning?['1 Bedeutungskarte']:[])].join(' · ')||'Keine Karten';
  const pending=!onlyMeaning&&capsule&&!g.capsule&&rels.length?'<p class="assessment-meta">Kapselung vorgemerkt: '+g.green+'/'+g.total+' Karten grün.</p>':'';
  return '<section class="learning-panel"><div class="learning-heading"><span>'+counts+'</span><span class="learning-label">'+(g.paused?'Pausiert':due+' fällig')+'</span></div><div class="study-actions">'+(g.paused?'<button class="secondary-action" data-study-action="enroll">Fortsetzen</button>':(due?'<button class="secondary-action" data-study-action="review">Wiederholen</button>':'')+'<button class="secondary-action" data-study-action="pause">Pausieren</button>')+menu+'</div>'+(known?knownLabel:'')+pending+prior+'</section>';
 }
 async function action(c,key){
  if(busy||fetching||!state||connectionError)return;
  if(key==='review'){start(c);return}
  busy=true;mutationEpoch++;renderPanel();
  try{
   if(key==='known')update(await A.known(c,!state.known?.[c]));
   else if(key==='capsule')update(await A.capsule(c,!state.preferences?.[c]));
   else if(key==='meaning-only')update(await A.meaningOnly(c,!state.meaningOnly?.[c]));
   else if(key==='enroll')update(await A.enroll(c));
   else if(key==='pause')update(await A.suspend(c,true));
   hooks?.notice('');
  }catch(e){hooks?.notice('Lernstand konnte nicht gespeichert werden: '+e.message,true);hooks?.update(state)}
  finally{busy=false;renderPanel()}
 }
 function revoke(){for(const url of urls)URL.revokeObjectURL(url);urls=[]}
 function clearBack(){
  ++revealToken;revealed=false;pendingRating=null;revoke();
  $('reviewMeaning').textContent='';$('reviewBack').hidden=true;
  $('reviewReveal').hidden=false;$('reviewReveal').disabled=false;$('reviewRatings').hidden=true;$('reviewSkip').hidden=false;
  displayError('');
 }
 function queue(){return (state?.due||[]).filter(id=>!preferredAnchor||state.items[id]?.anchor===preferredAnchor)}
 function progress(){const remaining=queue().filter(c=>!skipped.has(c)).length;$('reviewRemaining').textContent=remaining+' fällig'}
 function show(c){
  clearBack();active=c?{character:c,revision:state.cards[c].revision}:null;
  const item=c?state.items[c]:null,rel=item?.relationId?hooks.relation(item.relationId):null;
  $('reviewGlyph').classList.add('atlas-review-prompt');
  $('reviewGlyph').innerHTML=!item?'✓':item.kind==='capsule'?'<div class="capsule-front">'+esc(hooks.label(item.anchor))+'</div>':
   item.kind==='meaning'?'<div class="card-kind">Bedeutungskarte</div><div class="capsule-front">'+esc(hooks.label(item.anchor))+'</div>':
   '<div class="card-kind">'+(item.kind==='expression'?'Ausdruckskarte':'Relationskarte')+'</div>'+relationMarkup(item.anchor,rel,item.answer,item.kind!=='expression',item.kind==='expression');
  $('reviewGlyph').classList.toggle('complete',!c);
  $('reviewDone').hidden=!!c;$('reviewDone').textContent='Für diese Runde fertig.';
  $('reviewReveal').hidden=!c;$('reviewSkip').hidden=!c;progress();
  if(c)$('reviewReveal').focus({preventScroll:true});
 }
 function next(){show(queue().find(c=>!skipped.has(c))||null)}
 function start(preferred=null){
  if(!state?.due.length||busy||connectionError)return;
  preferredAnchor=preferred;window.AtlasScreens?.show('learning');skipped=new Set();dialog.showModal();next();
 }
 async function reveal(){
  if(!active||revealed||busy)return;
  const item=state.items[active.character];if(!item)return;
  const r=item.relationId?hooks.relation(item.relationId):null;
  if(item.kind==='capsule'){
    $('reviewMeaning').innerHTML=hooks.relations(item.anchor).map(r=>relationMarkup(item.anchor,r,r.source===item.anchor?r.target:r.source)).join('');
  }else if(item.kind==='meaning')$('reviewMeaning').innerHTML='<div class="meaning-answer">'+esc(hooks.meaning(item.anchor))+'</div>';
  else $('reviewMeaning').innerHTML=relationMarkup(item.anchor,r,item.answer);
  $('reviewBack').hidden=false;$('reviewReveal').hidden=true;$('reviewRatings').hidden=false;
  for(const b of $('reviewRatings').querySelectorAll('button'))b.disabled=false;revealed=true;
 }
 function uuid(){
  if(globalThis.crypto?.randomUUID)return crypto.randomUUID();
  const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const s=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return s.slice(0,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20);
 }
 async function rate(rating){
  if(!active||!revealed||busy)return;
  if(!pendingRating)pendingRating={rating,requestId:uuid(),...active};
  if(pendingRating.rating!==rating)return;
  const op=pendingRating;
  busy=true;mutationEpoch++;displayError('');
  for(const b of $('reviewRatings').querySelectorAll('button'))b.disabled=true;
  $('reviewSkip').disabled=true;
  try{
   update(await A.review(op.character,op.rating,op.revision,op.requestId));
   if(dialog.open)next();
  }catch(e){
   if(e.status===409){
    try{update(await A.state());if(dialog.open){next();displayError('Karte wurde geändert. Aktuell fällige Karten geladen.')}}catch(err){displayError(err.message)}
   }else if(dialog.open){
    displayError('Bewertung nicht bestätigt. Dieselbe Bewertung erneut anklicken.');
    for(const b of $('reviewRatings').querySelectorAll('button'))b.disabled=Number(b.dataset.rating)!==rating;
   }
  }finally{
   busy=false;$('reviewSkip').disabled=false;renderPanel();
   if(!dialog.open)sync();
  }
 }
 $('reviewStart').onclick=()=>start();
 $('reviewPanelRefresh').onclick=sync;
 $('reviewReveal').onclick=reveal;
 $('reviewSkip').onclick=()=>{if(!active||busy)return;skipped.add(active.character);next()};
 $('reviewRatings').addEventListener('click',e=>{const b=e.target.closest('[data-rating]');if(b&&!b.disabled)rate(Number(b.dataset.rating))});
 $('reviewClose').onclick=()=>{if(!busy)dialog.close()};
 dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
 dialog.addEventListener('close',()=>{preferredAnchor=null;clearBack();active=null;sync()});
 $('suggestionList').addEventListener('click',e=>{const b=e.target.closest('[data-suggestion-nav]');if(b)hooks?.navigate(b.dataset.suggestionNav)});
 $('duePreview').addEventListener('click',e=>{const b=e.target.closest('[data-review-nav]');if(b)hooks?.navigate(b.dataset.reviewNav)});
 document.addEventListener('keydown',e=>{
  if(!dialog.open||busy||e.repeat||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.key===' '&&!revealed&&active&&e.target?.tagName!=='BUTTON'){e.preventDefault();reveal()}
  if(revealed&&/^[1-4]$/.test(e.key)){e.preventDefault();rate(Number(e.key))}
 });
 window.KanjiStudy=Object.freeze({
  async connect(api){hooks=api;await sync();timer=setInterval(sync,30000)},
  refresh:renderPanel,scope(){suggestionEpoch++;suggestionResult=null;$('suggestionsSection').hidden=true;if(rawState){state=null;update(rawState)}else renderPanel()},detailHTML,action,
  async importLegacy(raw){if(busy||fetching)throw Error('Bitte kurz warten.');busy=true;mutationEpoch++;try{update(await A.importLegacy(raw))}finally{busy=false;renderPanel()}},
  reload:()=>sync(true)
 });
})();
