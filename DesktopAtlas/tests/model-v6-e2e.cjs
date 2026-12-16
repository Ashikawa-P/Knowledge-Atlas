const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const path=require('node:path');
(async()=>{
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
 const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 let errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});p.on('console',m=>{if(m.type()==='warning'||m.type()==='error')console.log(m.text())});
 await p.goto('http://127.0.0.1:18765');await p.waitForFunction(()=>typeof currentNet!=='undefined'&&currentNet?.id==='kanji'&&document.getElementById('loading').hidden);await p.waitForFunction(()=>document.getElementById('dueCount').textContent!=='—');
 assert.equal(await p.evaluate(()=>nodes.length),2538);assert.equal(await p.locator('#tabNotebook').count(),0);assert.ok(await p.evaluate(()=>nodes.filter(n=>n.meaning).length>2400));assert.equal(await p.evaluate(()=>edges.length+variants.length),5006);
 console.log('Kanji ready',await p.evaluate(()=>view.dataset.renderer));assert.equal(await p.evaluate(()=>view.dataset.renderer),'webgl');
 const click=s=>p.locator(s).click(),fill=(s,v)=>p.locator(s).fill(v);
 await click('#networkSwitcher');await click('#newNetwork');await fill('#networkName','Transformationsbeispiel');await click('#createNetwork');await p.waitForFunction(()=>currentNet?.name==='Transformationsbeispiel'&&document.getElementById('loading').hidden);
 const names=['Transformationsregel','Ausgangszustand','Zielzustand','Basis','Potenz'];
 for(const n of names){await click('#newNoteMap');await click('#addExpression');await fill('#nodeAnchor',n);await fill('#nodeMeaning','Bedeutung zu '+n);await click('#saveNode');await p.waitForFunction(n=>selected>=0&&nodes[selected]?.title===n&&document.getElementById('loading').hidden,n);console.log('created',n)}
 const ids=await p.evaluate(()=>Object.fromEntries(currentNet.nodes.map(n=>[n.anchor,n.id])));
 for(const [i,n] of names.slice(1).entries()){
  await click('#newNoteMap');await click('#addRelation');await p.locator('#relationSource').selectOption(ids[names[0]]);await p.locator('#relationTarget').selectOption(ids[n]);await fill('#relationKind',['angewendet auf','erzeugt','vereinigt','addiert'][i]);await p.locator('#relationDirection').selectOption('target');await click('#saveRelation');await p.waitForFunction(k=>currentNet.edges.length===k&&document.getElementById('loading').hidden,i+1);console.log('relation',n)
 }
 await fill('#search',names[0]);await click('#results .result');await click('#tabExplorer');await p.locator('.atlas-relation-row').first().waitFor();assert.equal(await p.locator('.atlas-relation-row').count(),4);
 assert.ok(await p.locator('.expression-meaning').textContent()==='Bedeutung zu '+names[0]);assert.equal(await p.locator('.relation-neighbor small').count(),4);
 await p.screenshot({path:'.build-cache/v120-explorer.png'});await click('.study-options summary');await click('input[data-study-action=meaning-only]');await p.waitForFunction(()=>document.querySelector('input[data-study-action=meaning-only]').checked);
 await click('[data-study-action=enroll]');await p.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
 await click('.study-options summary');assert.equal(await p.locator('input[data-study-action=capsule]').isDisabled(),true);await p.screenshot({path:'.build-cache/v120-menu.png'});await click('input[data-study-action=meaning-only]');await p.waitForFunction(()=>document.getElementById('dueCount').textContent==='9');
 await click('.study-options summary');await click('input[data-study-action=capsule]');await p.locator('.assessment-meta').filter({hasText:'Kapselung vorgemerkt: 0/8'}).waitFor();
 assert.equal(await p.locator('#dueCount').textContent(),'9');
 await click('#tabLearning');await click('#reviewStart');await p.locator('#reviewGlyph .card-kind').waitFor();
 let seen=[];
 for(let i=0;i<9;i++){
   const k=await p.locator('#reviewGlyph .card-kind').textContent();seen.push(k);
   const meanings=await p.locator('#reviewGlyph .prompt-meaning').count();
   assert.equal(meanings,k==='Ausdruckskarte'?1:k==='Relationskarte'?2:0);
   if(k==='Bedeutungskarte'){assert.ok(!(await p.locator('#reviewGlyph').textContent()).includes('Bedeutung zu'));await p.screenshot({path:'.build-cache/v120-meaning.png'})}
   else if(k==='Ausdruckskarte')await p.screenshot({path:'.build-cache/v120-expression.png'});
   else await p.screenshot({path:'.build-cache/v120-relation.png'});
   await click('#reviewReveal');await p.locator(k==='Bedeutungskarte'?'#reviewMeaning .meaning-answer':'#reviewMeaning .relation-prompt').waitFor();await click('[data-rating="3"]');if(i<8)await p.locator('#reviewReveal').waitFor();
 }
 assert.equal(seen.filter(x=>x==='Ausdruckskarte').length,4);assert.equal(seen.filter(x=>x==='Relationskarte').length,4);assert.equal(seen.filter(x=>x==='Bedeutungskarte').length,1);
 await click('#reviewClose');await click('#tabExplorer');await click('.study-options summary');await click('input[data-study-action=known]');await p.waitForFunction(()=>document.getElementById('dueCount').textContent==='1');
 await click('#tabLearning');await click('#reviewStart');assert.equal(await p.locator('#reviewGlyph').textContent(),names[0]);await click('#reviewReveal');assert.equal(await p.locator('#reviewMeaning .relation-prompt').count(),4);await p.screenshot({path:'.build-cache/v120-capsule.png'});await click('#reviewClose');
 // Export and re-import native v3; preserve expression meanings and graph identity.
 await click('#tabMap');await click('#settingsToggle');const downloadPromise=p.waitForEvent('download');await click('#exportNetwork');const download=await downloadPromise;const exported=await download.path();const raw=JSON.parse(fs.readFileSync(exported,'utf8'));assert.equal(raw.version,3);assert.equal(raw.expressions.length,5);assert.equal(raw.relations.length,4);assert.ok(raw.expressions.every(n=>n.meaning==='Bedeutung zu '+n.text&&!('markdown' in n)&&!('assets' in n)));
 await click('#networkSwitcher');await p.locator('#networkFile').setInputFiles({name:'runde.atlas.json',mimeType:'application/json',buffer:fs.readFileSync(exported)});await p.waitForFunction(()=>screen==='map'&&currentNet?.name==='Transformationsbeispiel'&&document.getElementById('loading').hidden);assert.equal(await p.evaluate(()=>currentNet.edges.length),4);
 // Import older deck via original file chooser; ensure merge in place.
 await click('#networkSwitcher');await p.locator('#networkFile').setInputFiles('DesktopAtlas/examples/Mathematik.atlas.json');await p.waitForFunction(()=>currentNet?.name==='Mathematik'&&document.getElementById('loading').hidden);
 assert.ok(await p.evaluate(()=>currentNet.edges.every(r=>r.id&&r.direction==='directed')));
 assert.deepEqual(errors,[]);console.log('E2E PASS',seen);
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
