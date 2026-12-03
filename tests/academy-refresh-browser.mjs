import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { readFile, mkdir } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const packed=JSON.parse((await readFile('src/academy/payload.generated.ts','utf8')).split('>=')[1].trim().replace(/;$/,''));
const bridge='<script>window.spindleSandbox={postMessage:p=>parent.postMessage(p,"*"),onMessage:f=>addEventListener("message",e=>f(e.data))};</script>';
const browser=await chromium.launch({channel:process.env.ACADEMY_BROWSER||'chrome',headless:true});
const ids=process.argv.slice(2).length?process.argv.slice(2):['overview','menus','styles','visuals','cast','expressions','backgrounds','lore','edit','finalize','library','widgets','genesis','settings','theater','theater-controls'];
try{for(const width of (process.env.ACADEMY_WIDTHS||"1440,390,320").split(",").map(Number))for(const id of ids){
 const page=await browser.newPage({viewport:{width,height:Number(process.env.ACADEMY_HEIGHT)||(width>=600?900:844)}});await page.emulateMedia({reducedMotion:process.env.ACADEMY_REDUCED_MOTION==='1'?'reduce':'no-preference'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const shell=`<style>body{margin:0}iframe{width:100vw;height:100vh;border:0}</style><iframe sandbox="allow-scripts"></iframe><script>window.msgs=[];addEventListener('message',e=>{msgs.push(e.data);if(e.data.type==='academy-ready')document.querySelector('iframe').contentWindow.postMessage({type:'academy-start',lesson:${JSON.stringify(id)}},'*')})</script>`;await page.route('**/*',r=>r.request().url()==='http://academy.test/'?r.fulfill({contentType:'text/html',body:shell}):r.abort());await page.goto('http://academy.test/');
 const html=gunzipSync(Buffer.from(packed[id.startsWith('theater')?'theater':'studio'],'base64')).toString();await page.locator('iframe').evaluate((e,h)=>e.srcdoc=h,html.replace('<head>','<head>'+bridge));
 const f=page.frameLocator('iframe'),step=f.locator('.academy-step');await step.waitFor();const n=Number((await step.innerText()).split('/')[1]);
 for(let i=0;i<n;i++){
  await step.filter({hasText:`${i+1} / ${n}`}).waitFor();
  await expect(f.locator('[data-tour-action=next]')).toBeEnabled();
  if(i===0){await f.locator('[data-tour-action=next]').press('Tab');assert(await f.locator('[data-tour-action=skip]').evaluate(e=>e.getRootNode().activeElement===e),'Tab must wrap within the guide');await f.locator('[data-tour-action=skip]').press('Shift+Tab');assert(await f.locator('[data-tour-action=next]').evaluate(e=>e.getRootNode().activeElement===e),'Shift+Tab must return to Next');}
  const headingStyle=await f.locator('.academy-bubble h2').evaluate(e=>({size:getComputedStyle(e).fontSize,family:getComputedStyle(e).fontFamily,weight:getComputedStyle(e).fontWeight}));assert.equal(headingStyle.size,'15px');assert(headingStyle.family.includes('system-ui'));assert.equal(headingStyle.weight,'650');
  const heading=await f.locator('.academy-bubble h2').innerText();assert(!heading.includes('could not open'),`${id} ${width} ${i}: ${await f.locator('.academy-bubble p').innerText()}`);
  const guide=f.locator('.academy-guide');const box=await guide.boundingBox();assert(box&&box.x>=-1&&box.y>=-1&&box.x+box.width<=width+1&&box.y+box.height<=page.viewportSize().height+1,JSON.stringify({id,width,i,box}));
  const spot=await f.locator('.academy-spotlight').boundingBox();assert(spot&&spot.width>10&&spot.height>10,`${id} ${i} missing spotlight`);
  if(id==='overview'&&i===0){const r=await f.locator('.ss-fullscreen-root').boundingBox();assert(r&&Math.abs(r.width-width)<=1&&Math.abs(r.height-page.viewportSize().height)<=1,`Workspace must fill the frame: ${JSON.stringify(r)}`);}
  if(id==='widgets'&&i===4){assert(!(await f.locator('.ss-mini-quick').isVisible()),'Previous Quick Create panel must be closed');const trigger=f.locator('[data-action=mini-show-menu]').first();const r=await trigger.boundingBox();assert(r);assert(r.x>=0&&r.y>=0&&r.x+r.width<=width+1&&r.y+r.height<=page.viewportSize().height+1,'Toolkit entry point must remain in view');const menu=await f.locator('[data-role=mini-strip-menu]').boundingBox();assert(!(menu.x<r.x+r.width&&menu.x+menu.width>r.x&&menu.y<r.y+r.height&&menu.y+menu.height>r.y),'Menu must not cover its own entry point');const card=await f.locator('.academy-guide').boundingBox();assert(!(card.x<r.x+r.width&&card.x+card.width>r.x&&card.y<r.y+r.height&&card.y+card.height>r.y),'Gabi must not cover toolkit menu entry point');}
  if(id==='widgets'&&i===3)assert(await f.locator('.ss-mini-quick').evaluate(e=>{const r=e.getBoundingClientRect();const top=document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).find(x=>!x.closest('.academy-tour'));return !!top&&e.contains(top)}),'Quick Create is covered by another Studio surface');
  if(id==='settings')assert(spot.height>25,`Setting highlights only a toggle: ${i}`);
  if(process.env.ACADEMY_SCREENSHOTS&&((id==='menus'&&[0,3].includes(i))||(id==='overview'&&[0,3,4,7].includes(i))||(id==='settings'&&[0,8,15].includes(i))||(id==='widgets'&&[1,3,4].includes(i))||(id==='styles'&&i===1))){await mkdir(process.env.ACADEMY_SCREENSHOTS,{recursive:true});await page.screenshot({path:`${process.env.ACADEMY_SCREENSHOTS}/${id}-${i}-${width}.png`});}
  await f.locator('[data-tour-action=next]').click();
 }
 await page.waitForFunction(id=>msgs.some(m=>m.type==='academy-completed'&&m.lesson===id),id);assert.deepEqual(errors,[]);console.log(id,width,'PASS');await page.close();
}}finally{await browser.close();}


