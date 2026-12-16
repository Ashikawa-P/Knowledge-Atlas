const assert=require('node:assert/strict'),{chromium}=require('playwright'),fs=require('node:fs');
const base=process.env.ATLAS_TEST_URL||'http://127.0.0.1:18765';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='warning')console.log(m.text())});
 await page.goto(base);await page.locator('#loading').waitFor({state:'hidden'});await page.waitForFunction(()=>document.getElementById('dueCount').textContent!=='—');
 const tap=id=>page.locator(id).click(),fill=(id,v)=>page.locator(id).fill(v),waitAnchor=s=>page.waitForFunction(s=>currentNet&&selected>=0&&nodes[selected].title===s&&!anim,s);
 const capture=async n=>{if(process.env.ATLAS_SCREENSHOT)await page.screenshot({path:process.env.ATLAS_SCREENSHOT+'-'+n+'.png'})};
 // Existing Kanji card must not leak into other networks.
 await fill('#search','木');await tap('#results .result');await tap('#tabExplorer');await tap('[data-study-action="enroll"]');
 await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
 await tap('#networkSwitcher');await page.locator('[data-network="kanji"]').waitFor();await capture('networks');
 await tap('#newNetwork');await fill('#networkName','Mathe – eigenes Netz');await fill('#networkIcon','📐');await tap('#createNetwork');
 await page.waitForFunction(()=>currentNet?.name==='Mathe – eigenes Netz'&&screen==='map'&&nodes.length===0);await page.locator('#loading').waitFor({state:'hidden'});
 assert.equal(await page.locator('#dueCount').textContent(),'0');
 assert.equal(await page.locator('#networkSwitcher').textContent(),'📐');
 async function create(anchor,summary,dependency,kind){
  await tap('#newNoteMap');await fill('#nodeAnchor',anchor);await fill('#nodeSummary',summary);
  if(dependency){await page.locator('#dependencyKind').selectOption(kind);await fill('#dependencySearch',dependency);await tap('#dependencyMatches .dependency-match');}
  await capture('editor');await tap('#saveNode');await waitAnchor(anchor);
 }
 await create('Potenz','Eine Potenz beschreibt Produkte gleicher Faktoren.');
 await create('Logarithmus','Der Logarithmus bestimmt den Exponenten.','Potenz','prerequisite');
 await create('ln(x) / ln(a)','Basiswechsel für Logarithmen.','Logarithmus','part');
 assert.equal(await page.evaluate(()=>nodes.length),3);assert.equal(await page.evaluate(()=>edges.length),2);
 assert.equal(await page.evaluate(()=>view.dataset.renderer),'webgl');
 await capture('graph');
 const id=await page.evaluate(()=>currentNet.id);
 await tap('#tabExplorer');assert.equal(await page.locator('.generic-anchor').textContent(),'ln(x) / ln(a)');
 await capture('explorer');
 await page.locator('#details [data-node]').filter({hasText:'Logarithmus'}).click();
 assert.equal(await page.locator('.generic-anchor').textContent(),'Logarithmus');
 await tap('#tabNotebook');await page.locator('#noteBody').waitFor();
 await fill('#noteEditor','## Erklärung\n[[Potenz]] ist die Voraussetzung.');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP2kAAAAASUVORK5CYII=','base64');
 await page.locator('#noteImageFile').setInputFiles({name:'bild.png',mimeType:'image/png',buffer:png});
 await page.waitForFunction(()=>document.getElementById('noteEditor').value.includes('attachments/')&&document.getElementById('noteStatus').textContent==='Lokal gespeichert');
 await tap('#notePreviewMode');await page.locator('#notePreview img').waitFor();assert.equal(await page.locator('#notePreview [data-note-kanji]').textContent(),'Potenz');
 await capture('notebook');await tap('#noteExplore');
 await tap('[data-study-action="enroll"]');await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
 await tap('#tabLearning');await capture('learning');await tap('#reviewStart');
 assert.equal(await page.locator('#reviewGlyph').textContent(),'Logarithmus');await tap('#reviewReveal');await page.locator('#reviewBack').waitFor();
 assert.match(await page.locator('#reviewMeaning').textContent(),/Exponenten/);await page.locator('#reviewNotes img').waitFor();await capture('review');
 await tap('[data-rating="3"]');await page.locator('#reviewDone').waitFor();await tap('#reviewClose');
 // Export and merge the same network with stable identity, then apply an extension-only deck.
 await tap('#tabMap');await tap('#settingsToggle');
 const downloadPromise=page.waitForEvent('download');await tap('#exportNetwork');const downloaded=await downloadPromise;
 const exported=JSON.parse(fs.readFileSync(await downloaded.path(),'utf8'));
 assert.equal(exported.icon,'📐');assert.equal(exported.format,'knowledge-atlas');assert.equal(exported.networkKey,id);assert.equal(exported.nodes.length,3);assert.equal(exported.edges.length,2);
 const log=exported.nodes.find(n=>n.anchor==='Logarithmus'),pot=exported.nodes.find(n=>n.anchor==='Potenz');
 assert.equal(log.assets.length,1);
 const localLog=await page.evaluate(()=>nodes.find(n=>n.title==='Logarithmus').c),before=await page.evaluate(()=>AtlasAPI.state());
 async function importRaw(raw,expected){
  await tap('#networkSwitcher');await page.locator('#networkFile').setInputFiles({name:'copy.atlas.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
  await page.waitForFunction(expected);await page.locator('#loading').waitFor({state:'hidden'});
 }
 const extension={format:'knowledge-atlas',version:1,networkKey:exported.networkKey,name:'Remote rename',nodes:[{...log,summary:'remote override'}, {id:'new-topic',anchor:'Exponentialfunktion',summary:'Wachstum',markdown:'[['+pot.id+']]'}],edges:[{source:'new-topic',target:pot.id,kind:'prerequisite'}]};
 await importRaw(extension,()=>currentNet?.name==='Mathe – eigenes Netz'&&screen==='map'&&nodes.length===4);
 assert.equal(await page.evaluate(()=>currentNet.id),id);
 assert.equal(await page.evaluate(()=>edges.length),3);
 assert.equal(await page.evaluate(()=>nodes.find(n=>n.title==='Logarithmus').m[0]),log.summary);
 const after=await page.evaluate(()=>AtlasAPI.state());assert.deepEqual(after.cards[localLog],before.cards[localLog]);
 await importRaw(extension,()=>currentNet?.name==='Mathe – eigenes Netz'&&screen==='map'&&nodes.length===4);
 assert.equal(await page.evaluate(()=>edges.length),3);
 assert.equal((await page.evaluate(()=>AtlasAPI.networks.list())).networks.length,1);
 await fill('#search','Exponentialfunktion');await tap('#results .result');await tap('#tabNotebook');await page.locator('#noteBody').waitFor();
 assert.equal(await page.locator('#notePreview [data-note-kanji]').textContent(),'Potenz');await tap('#tabMap');
 await fill('#search','Logarithmus');await tap('#results .result');await tap('#tabNotebook');await page.locator('#noteBody').waitFor();await page.locator('#notePreview img').waitFor();
 assert.match(await page.locator('#noteEditor').inputValue(),/Erklärung/);
 // A different key deliberately creates an independent graph.
 await importRaw({...exported,networkKey:'independent-math-test'},()=>currentNet?.networkKey==='independent-math-test'&&screen==='map');
 assert.notEqual(await page.evaluate(()=>currentNet.id),id);assert.equal(await page.locator('#dueCount').textContent(),'0');
 await tap('#networkSwitcher');await tap('[data-network="kanji"]');await page.waitForFunction(()=>!currentNet&&nodes.length===2538);await page.locator('#loading').waitFor({state:'hidden'});
 assert.equal(await page.locator('#dueCount').textContent(),'1');
 // Built-in file remains untouched; import sample as new graph, including Markdown ID links.
 await tap('#networkSwitcher');await page.locator('#networkFile').setInputFiles(require('node:path').resolve(__dirname,'../examples/Mathematik.atlas.json'));
 await page.waitForFunction(()=>currentNet?.name==='Mathematik');await page.locator('#loading').waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>nodes.length),7);assert.equal(await page.evaluate(()=>edges.length),8);
 await fill('#search','t = ln');await tap('#results .result');await tap('#tabNotebook');await page.locator('#noteBody').waitFor();
 assert.equal(await page.locator('#notePreview [data-note-kanji]').first().textContent(),'Kₜ = K₀ · (1+i)ᵗ');
 // Edit metadata and dependency, preserving stable ID and original notebook.
 await tap('#noteExplore');await tap('[data-edit-note]');await fill('#nodeAnchor','Laufzeit berechnen');await tap('#saveNode');await waitAnchor('Laufzeit berechnen');
 await tap('#tabNotebook');await page.locator('#noteBody').waitFor();assert.match(await page.locator('#noteEditor').inputValue(),/Logarithmieren/);
 await page.reload();await page.locator('#loading').waitFor({state:'hidden'});await tap('#networkSwitcher');await page.locator('#networkList .network-card').filter({hasText:'Mathematik'}).click();await page.waitForFunction(()=>currentNet?.name==='Mathematik');
 assert(await page.evaluate(()=>nodes.some(n=>n.title==='Laufzeit berechnen')));
 // New release: edit icon/name, mark known with/without existing card, delete nodes and networks.
 const mathId=await page.evaluate(()=>currentNet.id);
 await tap('#networkSwitcher');await tap('[data-edit-network="'+mathId+'"]');
 await fill('#networkName','Mathe ✨');await fill('#networkIcon','∑');await fill('#networkSuggestionCount','2');await tap('#createNetwork');
 await page.locator('#networkDialog').waitFor({state:'hidden'});
 await page.locator('[data-network="'+mathId+'"]').filter({hasText:'Mathe ✨'}).waitFor();
 await tap('[data-network="'+mathId+'"]');
 assert.equal(await page.locator('#networkSwitcher').textContent(),'∑');
 await tap('#tabLearning');await page.locator('#suggestionList .suggestion-row').first().waitFor();
 assert.equal(await page.locator('#suggestionList .suggestion-row').count(),2);
 const daily=await page.locator('[data-suggestion-nav]').evaluateAll(els=>els.map(x=>x.dataset.suggestionNav));
 assert.equal(await page.locator('#activeCount').textContent(),'0');
 await tap('#suggestionList .suggestion-row:first-child');await page.waitForFunction(()=>screen==='explorer');
 assert.equal(await page.evaluate(()=>nodes[selected].c),daily[0]);
 await tap('#tabLearning');await page.locator('#suggestionList .suggestion-row').first().waitFor();
 assert.deepEqual(await page.locator('[data-suggestion-nav]').evaluateAll(els=>els.map(x=>x.dataset.suggestionNav)),daily);
 await tap('#tabMap');
 await fill('#search','Laufzeit berechnen');await tap('#results .result');await tap('#tabExplorer');
 const knownId=await page.evaluate(()=>nodes[selected].c);
 await tap('[data-study-action="known"]');
 await page.locator('[data-study-action="known"][aria-pressed="true"]').waitFor();
 assert.equal(await page.locator('.known-label').textContent(),'Beherrscht');
 assert.equal(await page.evaluate(()=>nodeColor(selected)),'#f4f7fc');
 let st=await page.evaluate(()=>AtlasAPI.state());
 assert(st.known[knownId]);assert(!st.cards[knownId]);assert(!st.due.includes(knownId));
 await page.reload();await page.locator('#loading').waitFor({state:'hidden'});
 await tap('#networkSwitcher');await tap('[data-network="'+mathId+'"]');await page.waitForFunction(id=>currentNet?.id===id&&screen==='map',mathId);await page.locator('#loading').waitFor({state:'hidden'});
 assert.equal(await page.locator('#networkSwitcher').textContent(),'∑');
 await tap('#tabLearning');await page.locator('#suggestionList .suggestion-row').first().waitFor();
 assert.deepEqual(await page.locator('[data-suggestion-nav]').evaluateAll(els=>els.map(x=>x.dataset.suggestionNav)),daily);
 await tap('#tabMap');await fill('#search','Laufzeit berechnen');await tap('#results .result');await tap('#tabExplorer');
 await page.locator('[data-study-action="known"][aria-pressed="true"]').waitFor();
 await tap('[data-study-action="known"]');await page.locator('[data-study-action="enroll"]').waitFor();
 await tap('[data-study-action="enroll"]');await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
 st=await page.evaluate(()=>AtlasAPI.state());const original=st.cards[knownId];assert(original);
 await tap('[data-study-action="known"]');await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='0');
 st=await page.evaluate(()=>AtlasAPI.state());assert.deepEqual(st.cards[knownId],original);
 await tap('[data-study-action="known"]');await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
 st=await page.evaluate(()=>AtlasAPI.state());assert.deepEqual(st.cards[knownId],original);
 await tap('[data-study-action="known"]');await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='0');
 await tap('[data-delete-note]');await page.locator('#deleteDialog').waitFor();await tap('[data-close-editor="deleteDialog"]');
 assert.equal(await page.evaluate(()=>nodes.length),7);
 await tap('[data-delete-note]');await tap('#confirmDelete');
 await page.waitForFunction(()=>nodes.length===6&&screen==='map');await page.locator('#loading').waitFor({state:'hidden'});
 st=await page.evaluate(()=>AtlasAPI.state());assert(!st.known[knownId]&&!st.cards[knownId]);
 const net=await page.evaluate(id=>AtlasAPI.networks.get(id),mathId);
 assert(!net.edges.some(e=>e.source===knownId||e.target===knownId));
 await tap('#networkSwitcher');await tap('[data-edit-network="'+mathId+'"]');await tap('#deleteNetwork');
 await tap('[data-close-editor="deleteDialog"]');assert(await page.locator('#networkDialog').isVisible());
 await tap('#deleteNetwork');await tap('#confirmDelete');
 await page.locator('#deleteDialog').waitFor({state:'hidden'});
 await page.waitForFunction(()=>!currentNet&&screen==='networks');
 await page.locator('[data-network="'+mathId+'"]').waitFor({state:'detached'});
 // Built-in network's icon is customizable; original Kanji card survives.
 await tap('[data-edit-network="kanji"]');await fill('#networkIcon','漢');await tap('#createNetwork');
 await page.locator('#networkDialog').waitFor({state:'hidden'});await page.waitForFunction(()=>document.querySelector('[data-network="kanji"] .network-symbol')?.textContent==='漢');await tap('[data-network="kanji"]');await page.waitForFunction(()=>screen==='map');
 assert.equal(await page.locator('#networkSwitcher').textContent(),'漢');
 assert.equal(await page.locator('#dueCount').textContent(),'1');
 await tap('#tabLearning');await page.locator('#suggestionList .suggestion-row').first().waitFor();assert.equal(await page.locator('#suggestionList .suggestion-row').count(),5);
 await tap('#tabMap');
 await fill('#search','木');await tap('#results .result');await tap('#tabExplorer');
 await tap('[data-study-action="known"]');await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='0');
 await tap('[data-study-action="known"]');await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
 async function setKanjiQuota(n){
  await tap(await page.evaluate(()=>screen==='learning')?'#networkLearning':'#networkSwitcher');await tap('[data-edit-network="kanji"]');await fill('#networkSuggestionCount',String(n));await tap('#createNetwork');
  await page.locator('#networkDialog').waitFor({state:'hidden'});
  await page.waitForFunction(async n=>(await AtlasAPI.networks.list()).kanjiSuggestionCount===n,n);
  await tap('[data-network="kanji"]');await page.waitForFunction(()=>screen==='map');await tap('#tabLearning');
 }
 await setKanjiQuota(10);await page.waitForFunction(()=>document.querySelectorAll('#suggestionList .suggestion-row').length===10&&!document.getElementById('suggestionsSection').hidden);
 await setKanjiQuota(0);await page.waitForFunction(()=>document.getElementById('suggestionsSection').hidden);
 // Actual browser file download and confirmed SQLite restore.
 await tap('#tabMap');await tap('#settingsToggle');
 const backupPromise=page.waitForEvent('download');await tap('#exportLearning');const backup=await backupPromise;
 const path=await backup.path();assert(fs.readFileSync(path).subarray(0,16).equals(Buffer.from('SQLite format 3\0')));
 await tap('#settingsToggle');await fill('#search','木');await tap('#results .result');await tap('#tabExplorer');await tap('[data-study-action="known"]');
 await page.waitForFunction(async()=>!!(await AtlasAPI.state()).known['木']);
 await tap('#tabMap');await tap('#settingsToggle');await page.locator('#restoreFile').setInputFiles({name:'invalid.sqlite3',mimeType:'application/octet-stream',buffer:Buffer.from('this is not SQLite at all')});await tap('#confirmRestore');await page.locator('#restoreError').waitFor();
 assert(await page.evaluate(async()=>!!(await AtlasAPI.state()).known['木']));await tap('#cancelRestore');
 await page.locator('#restoreFile').setInputFiles(path);await tap('#confirmRestore');
 await page.waitForLoadState('domcontentloaded');await page.waitForFunction(async()=>!((await AtlasAPI.state()).known['木']));await page.locator('#loading').waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>AtlasAPI.state())).due.length,1);
 assert.deepEqual(errors,[]);
 console.log('Desktop real HTTP E2E incl. backup/restore: create, dependency navigation, automatic selection, Markdown/image, scoped FSRS, export/reimport with fresh IDs, Kanji preservation, example import, keyed merge/idempotency, isolated copy, daily per-network suggestions and persistence, known status, deletion and cancellation passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
