import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
const script=(await readFile(new URL('../dist/frontend.js',import.meta.url),'utf8')).replace(/export\s*\{[^}]*\};?\s*$/,'').replaceAll('export function ', 'function ')+'\nwindow.T={StudioController,defaultStudioBehavior,STYLES};'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
try {
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<700})
  const errors=[];page.on('pageerror',error=>errors.push(error.message))
  await page.setContent('<main id="root" style="height:100dvh"></main>')
  await page.evaluate(()=>{const store=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}})})
  await page.addScriptTag({content:script})
  await page.evaluate(()=>{
   const style=document.createElement('style');style.textContent=T.STYLES;document.head.append(style)
   const rows=[['socket-cleanup-start',100],['socket-cleanup-complete',1100],['image-fetch-start',1100],['image-fetch-complete',1400],['host-persist-start',1500],['host-persist-complete',1750]]
   const lines=rows.map(([nativeAction,ms])=>'[Swarm Studio timing] '+JSON.stringify({action:'native-provider-trace',attemptId:'fixture',stage:'general_generation',nativeAction,...(nativeAction.startsWith('host-')?{hostElapsedMs:ms}:{providerElapsedMs:ms})}))
   lines.push('[Swarm Studio timing] '+JSON.stringify({action:'provider-summary',attemptId:'fixture',nativeLastProgressToSavedMs:1550,lastProgressToResultMs:0}))
   lines.push('[Swarm Studio timing] '+JSON.stringify({action:'provider-summary',attemptId:'legacy',lastProgressToResultMs:200}))
   window.studio=new T.StudioController({getActiveChat:()=>({chatId:'fixture'}),sendToBackend(m){if(m.type==='read_studio_diagnostics')queueMicrotask(()=>studio.onMessage({type:'studio_diagnostics_result',requestId:m.requestId,data:{available:true,captureId:'fixture',reset:true,lastSequence:lines.length,dropped:0,lines}}))}},{root:document.querySelector('#root')},()=>{},()=>{},T.defaultStudioBehavior(),()=>{})
  })
  await page.locator('[data-action=toggle-config]').click();await page.locator('[data-settings-tab=diagnostics]').click()
  await page.waitForFunction(()=>document.querySelector('[data-role=diagnostic-attempts]').textContent.includes('1.00 s'))
  const text=await page.locator('[data-role=diagnostic-attempts]').innerText()
  for(const value of ['1.00 s','0.30 s','0.25 s','Native · 1.55 s','Received · 0.20 s'])assert.ok(text.includes(value),value)
  assert.ok(await page.locator('[data-settings-panel=diagnostics]').evaluate(e=>e.scrollWidth<=e.clientWidth+2))
  await page.evaluate(()=>{studio.generating=true;studio.updateGenerationProgress(23,25,'Saving image in Lumiverse…')})
  assert.ok((await page.locator('[data-role=progress-label]').first().textContent()).includes('Saving image in Lumiverse'))
  await page.evaluate(()=>studio.dispose());assert.deepEqual(errors,[])
  console.log(`Native timing diagnostics and progress phase: ${width}px PASS`)
  await page.close()
 }
}finally{await browser.close()}
