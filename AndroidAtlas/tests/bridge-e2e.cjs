/* Optional browser smoke test; run against a fresh server with temporary data.
 * Requires Playwright and Chromium, not required to use Kanji Atlas.
 */
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base=process.env.ATLAS_TEST_URL||'http://127.0.0.1:18765';
const mock=()=>{window.AndroidAtlas={request(method,path,body){
 const req=new XMLHttpRequest();req.open(method,path,false);
 if(method==='POST'){req.setRequestHeader('X-Atlas-Request','1');req.setRequestHeader('Content-Type',path.startsWith('/api/asset?')?'application/octet-stream':'application/json');}
 if(path.startsWith('/api/asset?')&&method==='POST')body=Uint8Array.from(atob(body),c=>c.charCodeAt(0));
 req.send(method==='POST'?body:null);return JSON.stringify({status:req.status,data:JSON.parse(req.responseText)});
},backup(){},restore(){},beginExport(){return ''},appendExport(){return ''},finishExport(){return ''},cancelExport(){}}};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const errors=[];
 try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await page.addInitScript(mock);await page.goto(base);
  await page.locator('#loading').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.getElementById('dueCount').textContent!=='—');
  // Old manually rated data migrates without generating artificial FSRS cards.
  await page.locator('#settingsToggle').click();
  const legacy={schema:1,assessments:{休:{level:'reliable',updatedAt:'2026-12-10T12:00:00Z'}},events:[{id:'old-review',character:'休',level:'reliable',at:'2026-12-10T12:00:00Z',source:'manual-assessment'}],studyQueue:{schema:1,items:['休']}};
  await page.locator('#learningFile').setInputFiles({name:'old-learning.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await page.waitForFunction(()=>document.getElementById('migrationStatus').textContent.includes('übernommen'));
  const oldZip=Buffer.from(await page.evaluate(async()=>Array.from(new Uint8Array(await (await NotebookCore.makeBackup([{character:'林',markdown:'# Wald',updatedAt:'2026-12-10T12:00:00Z'}],[])).arrayBuffer()))));
  await page.locator('#notebookFile').setInputFiles({name:'old-notebook.zip',mimeType:'application/zip',buffer:oldZip});
  await page.waitForFunction(()=>document.getElementById('notebookBackupStatus').textContent.includes('1 Notizen importiert'));
  assert.equal((await (await page.request.get(base+'/api/state')).json()).legacy['休'].level,'reliable');
  assert.deepEqual((await (await page.request.get(base+'/api/state')).json()).due,[]);
  assert.equal((await (await page.request.get(base+'/api/notebook?character=%E6%9E%97')).json()).note.markdown,'# Wald');
  await page.locator('#settingsToggle').click();
  const search=async c=>{await page.locator('#search').fill(c);await page.locator('#results .result').first().click();};
  await search('木');
  await page.locator('#tabExplorer').click();
  await page.locator('[data-study-action="enroll"]').waitFor();
  if(process.env.ATLAS_SCREENSHOT)await page.screenshot({path:process.env.ATLAS_SCREENSHOT+'-explorer.png'});
  await page.locator('#tabNotebook').click();
  await page.locator('#noteBody').waitFor({state:'visible'});
  await page.locator('#noteKeyword').fill('Baum – eigenes Stichwort');
  await page.locator('#noteEditor').fill('## Eigene Eselsbrücke\nEin Baum mit Ästen.');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP2kAAAAASUVORK5CYII=','base64');
  await page.locator('#noteImageFile').setInputFiles({name:'baum.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>document.getElementById('noteEditor').value.includes('attachments/'));
  await page.waitForFunction(()=>document.getElementById('noteStatus').textContent==='Lokal gespeichert');
  await page.locator('#notePreviewMode').click();
  await page.locator('#notePreview img').waitFor();
  await page.locator('#tabExplorer').click();
  await page.locator('[data-study-action="enroll"]').click();
  await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
  await search('日');
  await page.locator('[data-study-action="enroll"]').click();
  await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='2');
  await page.locator('#tabLearning').click();
  assert.equal(await page.locator('#explorerScreen').isVisible(),false);
  assert.equal(await page.locator('#mapScreen').isVisible(),false);
  assert.equal(await page.locator('#notebookScreen').isVisible(),false);
  assert.equal(await page.locator('#learningScreen').isVisible(),true);
  await page.locator('#reviewStart').click();
  await page.locator('#reviewDialog[open]').waitFor();
  assert.equal(await page.locator('#reviewGlyph').textContent(),'木');
  assert.equal(await page.locator('#reviewBack').isVisible(),false);
  assert.equal(await page.locator('#reviewRatings').isVisible(),false);
  if(process.env.ATLAS_SCREENSHOT)await page.screenshot({path:process.env.ATLAS_SCREENSHOT+'-front.png'});
  await page.locator('#reviewReveal').click();
  await page.locator('#reviewBack').waitFor();
  assert.match(await page.locator('#reviewOwn').textContent(),/Baum/);
  assert.match(await page.locator('#reviewMeaning').textContent(),/tree/i);
  assert.match(await page.locator('#reviewNotes').textContent(),/Eigene Eselsbrücke/);
  assert.equal(await page.locator('#reviewNotes img').count(),1);
  await page.waitForFunction(()=>document.querySelector('#reviewNotes img')?.naturalWidth>0);
  if(process.env.ATLAS_SCREENSHOT)await page.screenshot({path:process.env.ATLAS_SCREENSHOT+'-back.png'});
  await page.locator('[data-rating="3"]').click();
  await page.waitForFunction(()=>document.getElementById('reviewGlyph').textContent==='日');
  await page.locator('#reviewSkip').click();
  await page.locator('#reviewDone').waitFor();
  await page.locator('#reviewClose').click();
  let state=await (await page.request.get(base+'/api/state')).json();
  assert.equal(state.cards['木'].reviews,1);assert.equal(state.cards['木'].streak,1);
  assert.equal(state.cards['日'].reviews,0);assert.deepEqual(state.due,['日']);
  await page.reload();await page.locator('#loading').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
  await search('木');await page.locator('#tabNotebook').click();
  await page.locator('#noteBody').waitFor({state:'visible'});
  assert.equal(await page.locator('#noteKeyword').inputValue(),'Baum – eigenes Stichwort');
  await page.waitForFunction(()=>document.getElementById('noteEditor').value.includes('Eigene Eselsbrücke'));
  // Verify the front-end does not create any localStorage learning data / IndexedDB DB.
  assert.equal(await page.evaluate(()=>localStorage.length),0);
  const dbNames=await page.evaluate(async()=>indexedDB.databases?await indexedDB.databases():[]);
  assert.equal(dbNames.length,0);
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  mobile.on('pageerror',e=>errors.push(e.message));await mobile.addInitScript(mock);await mobile.goto(base);await mobile.locator('#loading').waitFor({state:'hidden'});
  await mobile.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
  const screenshot=async suffix=>{if(process.env.ATLAS_SCREENSHOT)await mobile.screenshot({path:process.env.ATLAS_SCREENSHOT+'-mobile-'+suffix+'.png'})};
  // Empty note state, no forced graph selection.
  await mobile.locator('#tabNotebook').tap();
  assert.equal(await mobile.locator('#notebookEmpty').isVisible(),true);
  await mobile.locator('#notebookBrowse').tap();
  assert(await mobile.locator('#quick button').count()>0);
  await mobile.locator('#tabMap').tap();
  await screenshot('map');
  // Real touch selection of a projected glyph from the complete graph.
  const point=await mobile.evaluate(()=>{
   project();
   const r=view.getBoundingClientRect();
   for(const p of projected){
    if(!fallbackGlyphs.has(nodes[p.i].c)&&p.visible&&p.x>30&&p.x<W-70&&p.y>40&&p.y<H-150&&getHit(p.x,p.y,true)===p.i)
     return {x:r.left+p.x,y:r.top+p.y,c:nodes[p.i].c};
   }
   throw Error('No tappable graph node');
  });
  await mobile.touchscreen.tap(point.x,point.y);
  await mobile.waitForFunction(c=>selected>=0&&nodes[selected].c===c,point.c);
  await mobile.waitForTimeout(125);
  const camera=await mobile.evaluate(()=>({yaw,pitch,distance,target:[...target]}));
  const frames=await mobile.evaluate(()=>gpu?.frames);
  await mobile.locator('#tabExplorer').tap();
  assert.equal(await mobile.locator('#details .hero-kanji').innerText(),point.c);
  assert.equal(await mobile.locator('#mapScreen').isVisible(),false);
  await mobile.locator('#tabNotebook').tap();
  await mobile.locator('#noteBody').waitFor();
  assert.equal(await mobile.locator('#noteCharacter').innerText(),point.c);
  await mobile.waitForTimeout(200);
  assert.equal(await mobile.evaluate(()=>gpu?.frames),frames);
  await mobile.locator('#tabMap').tap();
  assert.deepEqual(await mobile.evaluate(()=>({yaw,pitch,distance,target:[...target]})),camera);
  // Explore a compound, navigate a component without returning to the map,
  // then open its previously saved notebook entry.
  await mobile.locator('#tabExplorer').tap();
  await mobile.locator('#search').fill('林');
  await mobile.locator('#results .result').first().tap();
  assert.equal(await mobile.locator('#details .hero-kanji').innerText(),'林');
  await screenshot('explorer');
  await mobile.locator('#tabNotebook').tap();
  await mobile.locator('#noteBody').waitFor();
  assert.equal(await mobile.locator('#noteEditor').inputValue(),'# Wald');
  await mobile.locator('#noteExplore').tap();
  await mobile.locator('#details button[data-node]').filter({hasText:'木'}).first().tap();
  assert.equal(await mobile.locator('#details .hero-kanji').innerText(),'木');
  assert.equal(await mobile.locator('#explorerScreen').isVisible(),true);
  await mobile.locator('#tabNotebook').tap();
  await mobile.locator('#noteBody').waitFor();
  assert.equal(await mobile.locator('#noteCharacter').innerText(),'木');
  assert.equal(await mobile.locator('#noteKeyword').inputValue(),'Baum – eigenes Stichwort');
  await screenshot('notebook');
  await mobile.locator('#noteEditor').fill('## Aktualisiert\n[[林]]');
  await mobile.locator('#tabLearning').tap();
  await screenshot('learning');
  await mobile.locator('#tabNotebook').tap();
  assert.equal(await mobile.locator('#noteEditor').inputValue(),'## Aktualisiert\n[[林]]');
  await mobile.locator('#notePreviewMode').tap();
  await mobile.locator('#notePreview [data-note-kanji="林"]').tap();
  await mobile.locator('#noteBody').waitFor();
  assert.equal(await mobile.locator('#noteCharacter').innerText(),'林');
  assert.equal(await mobile.locator('#noteEditor').inputValue(),'# Wald');
  await mobile.locator('#noteExplore').tap();
  await mobile.locator('#centerNode').tap();
  await mobile.waitForFunction(()=>screen==='map'&&!anim);
  assert.equal(await mobile.evaluate(()=>nodes[selected].c),'林');
  await mobile.locator('#tabLearning').tap();
  await mobile.locator('#reviewStart').tap();
  await mobile.locator('#reviewDialog[open]').waitFor();
  if(process.env.ATLAS_SCREENSHOT)await mobile.screenshot({path:process.env.ATLAS_SCREENSHOT+'-mobile.png'});
  assert.equal(await mobile.locator('#reviewGlyph').textContent(),'日');
  assert.deepEqual(errors,[]);
  console.log('Android frontend mock-bridge browser E2E: enrollment, Markdown, real image, hidden answer, FSRS rating, skip, reload, mobile touch selection, four tabs, component navigation, notebook links, camera preservation, no browser persistence passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
