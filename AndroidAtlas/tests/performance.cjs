const assert=require('node:assert/strict'),{chromium}=require('playwright');
const base=process.env.ATLAS_PERF_URL||'http://127.0.0.1:18766';
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 try{
 for(const [name,path] of [...(process.env.ATLAS_COMPARE_BASELINE?[['baseline','AndroidAtlas_performance_baseline']]:[]),['batched','AndroidAtlas'],['fallback','AndroidAtlas']]){
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
  page.on('console',m=>{if(m.type()==='warning')console.log(name,m.text())});
  page.on('pageerror',e=>console.log(name,e.message));
  await page.addInitScript(fallback=>{window.AndroidAtlas={request(method,path){return JSON.stringify({status:200,data:path.includes('notebook')?{note:null,assets:[]}:{schema:1,cards:{},legacy:{},due:[],levels:{},settings:{}}})}};
  if(fallback){const old=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return t==='webgl'||t==='experimental-webgl'?null:old.call(this,t,...a)}}},name==='fallback');
  await page.goto(base+'/'+path+'/assets/index.html');await page.locator('#loading').waitFor({state:'hidden',timeout:30000});
  if(name==='baseline')await page.evaluate(()=>{if(!document.querySelector('#sidebar').classList.contains('collapsed'))toggleSidebar()});
  await page.waitForTimeout(500);
  const stats=await page.evaluate(async(name)=>{
   if(frame)cancelAnimationFrame(frame);frame=0;anim=null;
   const samples=[],intervals=[];let last=performance.now();
   for(let i=0;i<24;i++){const t=performance.now();yaw+=.035;dirty=true;if(name!=='baseline')projectionValid=false;const a=performance.now();render(t);samples.push(performance.now()-a);intervals.push(t-last);last=t;}
   const q=(a,p)=>[...a].sort((a,b)=>a-b)[Math.floor((a.length-1)*p)];
   return {renderer:document.querySelector('#viewport')?.dataset.renderer||view.dataset.renderer||'old-canvas2d',nodes:nodes.length,edges:edges.length+variants.length,width:W,height:H,medianSubmissionMs:q(samples,.5),p90SubmissionMs:q(samples,.9),drawCalls:name==='batched'?gpu?.drawCalls:null}
  },name);
  console.log(name,JSON.stringify(stats));
  if(name!=='baseline'){
   assert.equal(stats.renderer,name==='batched'?'webgl':'canvas2d');assert.equal(stats.nodes,2538);assert.equal(stats.edges,5006);
   const get=()=>page.evaluate(()=>({d:distance,yaw,selected,uploads:gpu?.styleUploads,frames:gpu?.frames}));
   const a=await get();const pin=await page.context().newCDPSession(page);const r=await page.locator('#graph').boundingBox(),x=Math.round(r.x+r.width*.5),y=Math.round(r.y+r.height*.5);
   const touch=(type,pts)=>pin.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],id)=>({x,y,id}))});
   await touch('touchStart',[[x-24,y],[x+24,y]]);
   for(let i=1;i<=5;i++)await touch('touchMove',[[x-24-i*8,y],[x+24+i*8,y]]);
   await touch('touchEnd',[]);await page.waitForTimeout(200);
   const b=await get();assert(b.d<a.d*.6);assert.equal(b.selected,a.selected);assert.equal(b.uploads,a.uploads);
   await touch('touchStart',[[x,y]]);await touch('touchMove',[[x+45,y+10]]);await touch('touchEnd',[]);await page.waitForTimeout(200);
   const c=await get();assert.notEqual(c.yaw,b.yaw);assert.equal(c.selected,a.selected);assert.equal(c.uploads,a.uploads);
   await page.locator('#tabLearning').click();await page.waitForTimeout(100);
   const d=await get();await page.waitForTimeout(250);assert.equal((await get()).frames,d.frames);
   await page.locator('#tabMap').click();await page.waitForTimeout(200);const e=await get();assert.equal(e.d,c.d);assert.equal(e.yaw,c.yaw);
   console.log(name,'pinch, drag without selection, no style upload during motion, screen suspension and camera preservation passed');
  }
  await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
