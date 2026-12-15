/* Self-directed enrollment + due-only FSRS sessions. All authoritative data are server-side. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id),A=window.AtlasAPI,L=KanjiLearning,N=NotebookCore;
 const dialog=$('reviewDialog'),notes=$('reviewNotes');
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const valid=()=>state!==null;
 const fmt=d=>d?new Date(d).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'}):'—';
 const level=c=>L.levels.find(l=>l.id===c?.level)||L.levels[0];
 let suggestionPending=false,suggestionEpoch=0,suggestionResult=null;
 let dueMarkup='',hooks=null,state=null,rawState=null,busy=false,fetching=false,connectionError='',active=null,revealed=false,revealToken=0,skipped=new Set(),urls=[],pendingRating=null,timer=null,mutationEpoch=0;
 function update(data){
  if(!data||data.schema!==1||!data.cards||!Array.isArray(data.due)||!data.legacy)throw Error('Keine gültige Atlas-Datenbank.');
  rawState=data;
  if(hooks){const cards=Object.create(null),legacy=Object.create(null),known=Object.create(null);for(const [c,v] of Object.entries(data.cards))if(hooks.node(c))cards[c]=v;for(const [c,v] of Object.entries(data.legacy))if(hooks.node(c))legacy[c]=v;for(const [c,v] of Object.entries(data.known||{}))if(hooks.node(c))known[c]=v;data={...data,cards,legacy,known,due:data.due.filter(c=>!!hooks.node(c))};}
  const changed=!state||JSON.stringify(state.cards)!==JSON.stringify(data.cards)||JSON.stringify(state.legacy)!==JSON.stringify(data.legacy)||state.due.join()!==data.due.join()||JSON.stringify(state.known)!==JSON.stringify(data.known);
  state=data;connectionError='';
  if(changed)hooks?.update(data);renderPanel();
 }
 function error(message){connectionError=message;renderPanel();hooks?.notice(message,true)}
 async function sync(){
  if(busy||fetching||window.AtlasScreens?.isNavigating())return;
  fetching=true;const epoch=mutationEpoch;
  try{const hadError=!!connectionError,result=await A.state();if(epoch===mutationEpoch){update(result);if(hadError)hooks?.notice('')}}
  catch(e){if(epoch===mutationEpoch)error('Lokale Datenbank nicht erreichbar. '+e.message)}
  finally{fetching=false}
 }
 function displayError(text){$('reviewError').textContent=text||'';$('reviewError').hidden=!text}
 function renderPanel(){
  $('dueCount').textContent=state?.due.length??'—';
  const badge=$('tabDue');if(badge){badge.hidden=!state?.due.length;badge.textContent=state?.due.length>99?'99+':state?.due.length||'';}
  $('activeCount').textContent=state?Object.values(state.cards).filter(c=>!c.suspended&&!state.known?.[c.character]).length:'—';
  $('reviewStart').disabled=!valid()||!state.due.length||busy||!!connectionError;
  $('studyStatus').textContent=connectionError||(!valid()?'Datenbank wird geladen …':state.due.length?'':Object.values(state.cards).some(c=>!c.suspended&&!state.known?.[c.character])?'Keine Wiederholungen fällig.':hooks?.custom()?'Wähle Notes im Explorer zum Lernen aus.':'Wähle Zeichen im Explorer zum Lernen aus.');
  $('studyStatus').hidden=!$('studyStatus').textContent;
  const dueSet=new Set(state?.due||[]);let future=null;if(state)for(const card of Object.values(state.cards))if(!card.suspended&&!state.known?.[card.character]&&!dueSet.has(card.character)&&(!future||card.due<future.due))future=card;
  $('nextDue').textContent=future?'Nächste Wiederholung: '+fmt(future.due):'';
  const due=state?.due.slice(0,60)||[];
  const markup=due.map(c=>'<button class="chip state-colored" style="--state-color:'+level(state.cards[c]).color+'" data-review-nav="'+esc(c)+'" title="'+esc((hooks?.label(c)||c)+' · fällig')+'">'+(hooks?.glyph(c)||esc(c))+'</button>').join('');if(markup!==dueMarkup){$('duePreview').innerHTML=markup;dueMarkup=markup;}
  $('moreDue').textContent=state&&state.due.length>60?'+'+(state.due.length-60):'';
  $('dueHeading').textContent=hooks?.custom()?'Fällige Notes':'Fällige Zeichen';
  if(document.body.dataset.screen==='learning'&&state&&hooks?.networkId)refreshSuggestions();
 }
 function renderSuggestions(result){
  if(!result||result.id!==hooks.networkId()){$('suggestionsSection').hidden=true;return}
  $('suggestionsSection').hidden=result.count===0;
  $('suggestionQuota').textContent=result.items.length+' / '+result.count;
  const graph=hooks.suggestionGraph(),indices=new Map(graph.nodes.map((n,i)=>[n.c,i]));
  $('suggestionList').innerHTML=result.items.filter(c=>indices.has(c)).map(c=>{
   const n=hooks.node(c),d=AtlasSuggestions.detail(indices.get(c),graph,state);
   const reason=state.known?.[c]?'Beherrscht':state.cards?.[c]?'Im Lernsystem':d.total?d.known+'/'+d.total+' Voraussetzungen beherrscht':d.uncertain?'Keine vollständige Zerlegung':'Keine Voraussetzungen';
   const color=state.known?.[c]?L.levels[6].color:level(state.cards?.[c]).color;
   return '<button class="suggestion-row" data-suggestion-nav="'+esc(c)+'"><span class="suggestion-anchor" style="--state-color:'+color+'">'+(hooks.custom()?esc(hooks.label(c)):hooks.glyph(c))+'</span><span class="suggestion-info"><strong>'+esc((n?.m||[]).join(' · '))+'</strong><small>'+esc(reason)+'</small></span><span class="suggestion-arrow" aria-hidden="true">›</span></button>';
  }).join('');
  $('suggestionStatus').textContent=result.items.length?'':'Keine neuen Notes für heute.';
  $('suggestionStatus').hidden=!!result.items.length;
 }
 async function refreshSuggestions(){
  if(!state||!hooks||suggestionPending||document.body.dataset.screen!=='learning')return;
  const id=hooks.networkId(),epoch=suggestionEpoch;
  if(suggestionResult?.id===id)renderSuggestions(suggestionResult);else $('suggestionsSection').hidden=true;
  suggestionPending=true;
  try{
   const candidates=AtlasSuggestions.rank(hooks.suggestionGraph(),state).slice(0,100);
   const result=await A.suggestions(id,candidates);
   if(epoch===suggestionEpoch&&id===hooks.networkId()){suggestionResult=result;renderSuggestions(result)}
  }catch(e){if(epoch===suggestionEpoch&&id===hooks.networkId()){$('suggestionsSection').hidden=false;$('suggestionQuota').textContent='';$('suggestionList').replaceChildren();$('suggestionStatus').textContent='Vorschläge konnten nicht geladen werden.';$('suggestionStatus').hidden=false}}
  finally{suggestionPending=false;if(epoch!==suggestionEpoch&&document.body.dataset.screen==='learning')refreshSuggestions()}
 }
 function detailHTML(c){
  if(!valid())return '<p class="study-empty">Datenbank wird geladen …</p>';
  const card=state.cards[c],legacy=state.legacy[c],known=!!state.known?.[c];
  const star='<button class="known-toggle'+(known?' checked':'')+'" data-study-action="known" aria-pressed="'+known+'" aria-label="'+(known?'Markierung als beherrscht aufheben':'Als beherrscht markieren')+'" title="'+(known?'Markierung aufheben':'Als beherrscht markieren')+'">'+(known?'★':'☆')+'</button>';
  if(known)return '<div class="enrollment-row"><span class="known-label">Beherrscht</span>'+star+'</div>';
  const prior=legacy?'<p class="assessment-meta">Früher manuell: '+esc(L.legacyLabels[legacy.level]||legacy.level)+'</p>':'';
  if(!card)return '<div class="enrollment-row"><button class="action enroll-action" data-study-action="enroll">+ Lernen</button>'+star+'</div>'+prior;
  const current=level(card),due=state.due.includes(c);
  return '<section class="learning-panel"><div class="learning-heading"><span>ABRUFBARKEIT</span><span class="learning-label" style="--state-color:'+current.color+'"><i></i>'+esc(current.label)+'</span></div><div class="card-info"><span>'+card.streak+' in Folge · '+card.reviews+' Bewertungen</span><span>'+(card.suspended?'Pausiert':due?'Jetzt fällig':'Fällig: '+fmt(card.due))+'</span></div><div class="study-actions">'+(card.suspended?'<button class="secondary-action done-action" data-study-action="enroll">Fortsetzen</button>':(due?'<button class="secondary-action done-action" data-study-action="review">Wiederholen</button>':'')+'<button class="secondary-action" data-study-action="pause">Pausieren</button>')+star+'</div>'+prior+'</section>';
 }
 async function action(c,key){
  if(busy||fetching||!state||connectionError)return;
  if(key==='review'){start(c);return}
  busy=true;mutationEpoch++;renderPanel();
  try{
   if(key==='known')update(await A.known(c,!state.known?.[c]));
   else if(key==='enroll')update(await A.enroll(c));
   else if(key==='pause')update(await A.suspend(c,true));
   hooks?.notice('');
  }catch(e){hooks?.notice('Lernstand konnte nicht gespeichert werden: '+e.message,true)}
  finally{busy=false;renderPanel()}
 }
 function revoke(){for(const url of urls)URL.revokeObjectURL(url);urls=[]}
 function clearBack(){
  ++revealToken;revealed=false;pendingRating=null;revoke();notes.replaceChildren();$('reviewOwn').textContent='';$('reviewOwn').hidden=true;
  $('reviewMeaning').textContent='';$('reviewReadings').textContent='';$('reviewBack').hidden=true;
  $('reviewReveal').hidden=false;$('reviewReveal').disabled=false;$('reviewRatings').hidden=true;$('reviewSkip').hidden=false;
  displayError('');
 }
 function progress(){const remaining=state?.due.filter(c=>!skipped.has(c)).length||0;$('reviewRemaining').textContent=remaining+' fällig'}
 function show(c){
  clearBack();active=c?{character:c,revision:state.cards[c].revision}:null;
  $('reviewGlyph').innerHTML=c?(hooks?.glyph(c)||esc(c)):'✓';
  $('reviewGlyph').classList.toggle('complete',!c);
  $('reviewDone').hidden=!!c;
  $('reviewDone').textContent=state?.due.length?'Für diese Runde fertig. Übersprungene Zeichen bleiben fällig.':'Alle fälligen Zeichen wiederholt.';
  $('reviewReveal').hidden=!c;$('reviewSkip').hidden=!c;
  progress();
  if(c)$('reviewReveal').focus({preventScroll:true});
 }
 function next(){show(state?.due.find(c=>!skipped.has(c))||null)}
 function start(preferred=null){
  if(!state?.due.length||busy||connectionError)return;
  window.AtlasScreens?.show('learning');
  skipped=new Set();dialog.showModal();show(preferred&&state.due.includes(preferred)?preferred:state.due[0]);
 }
 async function reveal(){
  if(!active||revealed||busy)return;
  const c=active.character,token=++revealToken,n=hooks.node(c);
  $('reviewReveal').disabled=true;
  displayError('');
  try{
   const record=await window.KanjiNotebook.reviewData(c);
   if(token!==revealToken||!dialog.open||active?.character!==c)return;
   const note=record.note,paths=new Map();
   for(const a of record.assets){const u=URL.createObjectURL(a.blob);urls.push(u);paths.set(N.assetPath(c,a.name),u)}
   $('reviewMeaning').textContent=n?.m?.length?n.m.join(' · '):'Keine Wörterbuchbedeutung hinterlegt';
   $('reviewReadings').textContent=[n?.on?.length?'音 '+n.on.join('、'):'',n?.kun?.length?'訓 '+n.kun.join('、'):''].filter(Boolean).join('  ·  ');
   $('reviewOwn').textContent=note?.keyword||'';$('reviewOwn').hidden=!note?.keyword;
   const markdown=note?.markdown||'';
   notes.innerHTML=markdown?N.renderMarkdown(window.marked,markdown,p=>paths.get(p),hooks.reference|| (ch=>!!hooks.node(ch)),hooks.label):'';
   // Also show attachments that are not referenced inline.
   for(const a of record.assets){
    const path=N.assetPath(c,a.name);
    if(markdown.includes(path))continue;
    const img=document.createElement('img');img.src=paths.get(path);img.alt=a.name;img.loading='lazy';notes.appendChild(img);
   }
   notes.hidden=!markdown&&!record.assets.length;
   $('reviewBack').hidden=false;$('reviewReveal').hidden=true;$('reviewRatings').hidden=false;
   for(const b of $('reviewRatings').querySelectorAll('button'))b.disabled=false;
   revealed=true;
   $('reviewRatings').querySelector('button')?.focus({preventScroll:true});
  }catch(e){if(token===revealToken){displayError('Notiz konnte nicht geladen werden: '+e.message);$('reviewReveal').disabled=false}}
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
 dialog.addEventListener('close',()=>{clearBack();active=null;sync()});
 notes.addEventListener('click',e=>{const btn=e.target.closest('[data-note-kanji]');if(btn&&!busy){dialog.close();hooks.navigate(btn.dataset.noteKanji)}});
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
  reload:sync
 });
})();
