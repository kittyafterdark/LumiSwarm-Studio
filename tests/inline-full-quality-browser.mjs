import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {stripTypeScriptTypes} from 'node:module'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
import {resolve} from 'node:path'

// Reuse the repository's exact inline ownership/lifecycle fixture, including
// real native interception and prose reconciliation; no personal chat state.
const fixture=JSON.parse(execFileSync('python',['-c',`import ast,json,pathlib
s=ast.parse(pathlib.Path('tests/inline-preview-browser.py').read_text(encoding='utf-8'))
v=[n.args[0].value for n in ast.walk(s) if isinstance(n,ast.Call) and isinstance(n.func,ast.Attribute) and n.func.attr=='evaluate' and n.args and isinstance(n.args[0],ast.Constant) and isinstance(n.args[0].value,str) and 'window.events=new Map()' in n.args[0].value]
assert len(v)==1
print(json.dumps(v[0]))`],{encoding:'utf8'}))
const core=process.env.LUMIVERSE_SOURCE||'C:/Lumiverse'
let host='function beginChatDisplayWork(){} function endChatDisplayWork(){} function noteMessageTagInterceptorAttached(){} function noteMessageTagInterceptorDetached(){} function clearAttachedMessageTagInterceptors(){} const scheduleMicrotask=queueMicrotask;\n'
for(const f of ['frontend/src/lib/spindle/message-interceptors.ts','frontend/src/lib/reconcileMessageHtml.ts']){
 let s=await readFile(resolve(core,f),'utf8')
 s=s.replace(/^import(?:[^;\n]*\n)*?[^;\n]* from ['"][^'"]+['"];?\r?\n/gm,'').replace(/^import[^\n]*\n/gm,'').replace(/^export /gm,'')
 host+=stripTypeScriptTypes(s,{mode:'transform'})+'\n'
}
host='(()=>{'+host+'window.H={registerTagInterceptor,stripMessageTags,dispatchMessageTagIntercepts,createMessageHtmlTree,reconcileMessageHtml};})();'
const frontend=(await readFile('dist/frontend.js','utf8')).split('export {')[0].replaceAll('export function ','function ')+'\nwindow.T={TaggedImageController,defaultStudioBehavior,STYLES,inlineStreamTags,inlinePacketIdentity,widgetKeyHash};'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
try{
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'})
  const errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.setContent('<article data-message-id="live" style="width:min(720px,100%)"><div data-component="MessageContent"><div id="prose"></div></div></article>')
  await page.evaluate(()=>{document.body.style.margin='0';const m=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}})})
  await page.addScriptTag({content:host});await page.addScriptTag({content:frontend})
  await page.evaluate(()=>{const s=document.createElement('style');s.textContent=T.STYLES;document.head.append(s)})
  await page.evaluate('('+fixture+')()')
  // MessageContent stamps this runtime attribute after HTML reconciliation.
  await page.evaluate(()=>{for(const node of document.querySelectorAll('#prose [data-spindle-tag-display]'))node.dataset.spindleTagStreaming='true'})
  await page.waitForFunction(()=>picture('one')?.getAttribute('src')===a,undefined,{timeout:6000})
  await page.evaluate(()=>{ window.ackCount=sent.filter(e=>e.type==='inline_preview_status').length; inline.onMessage({type:'generation_progress',clientJobId:'a',data:{preview:'',phase:'Image available \u00b7 processing batch\u2026'}}) })
  assert.equal(await page.evaluate(()=>sent.filter(e=>e.type==='inline_preview_status').length),await page.evaluate(()=>ackCount))
  const characters=await page.evaluate(()=>{
   window.originalImage=picture('one');window.originalAnchor=anchor('one')
   const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=1000
   const x=canvas.getContext('2d'),pixels=x.createImageData(canvas.width,canvas.height)
   for(let offset=0;offset<pixels.data.length;offset+=65536)crypto.getRandomValues(pixels.data.subarray(offset,Math.min(offset+65536,pixels.data.length)))
   for(let i=3;i<pixels.data.length;i+=4)pixels.data[i]=255
   x.putImageData(pixels,0,0);window.full=canvas.toDataURL('image/png')
   if(full.length<=3000000||full.length>12000000)throw Error('Full-quality fixture outside target byte range')
   inline.onMessage({type:'generation_progress',clientJobId:'a',data:{preview:full,phase:'Image available \u00b7 processing batch\u2026',step:86,totalSteps:100}})
   return full.length
  })
  await page.waitForFunction(()=>picture('one')?.getAttribute('src')===full)
  await page.evaluate(()=>picture('one').decode())
  assert.equal(await page.evaluate(()=>picture('one').naturalWidth),1200)
  assert.ok(await page.evaluate(()=>picture('one')===originalImage&&anchor('one')===originalAnchor))
  assert.ok(await page.evaluate(()=>sent.some(e=>e.type==='inline_preview_status'&&e.accepted&&e.reason==='cached'&&e.previewCharacters===full.length)))
  await page.evaluate(()=>{
   inline.onMessage({type:'generation_progress',clientJobId:'a',data:{preview:full+'A'.repeat(12000000),phase:'Image available \u00b7 processing batch\u2026'}})
   inline.onMessage({type:'generation_progress',clientJobId:'foreign-attempt',data:{preview:a,phase:'Image available \u00b7 processing batch\u2026'}})
  })
  assert.ok(await page.evaluate(()=>picture('one').getAttribute('src')===full))
  assert.ok(await page.evaluate(()=>sent.some(e=>e.type==='inline_preview_status'&&!e.accepted&&e.reason==='size')))
  assert.ok(await page.evaluate(()=>sent.some(e=>e.type==='inline_preview_status'&&!e.accepted&&e.reason==='scope')))
  assert.ok(await page.evaluate(()=>[...inline.previewFrames.values()].reduce((n,f)=>n+f.length,0)<=12000000))
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))
  await page.evaluate(()=>{state(job1,{status:'cancelled',updatedAt:2});inline.destroy();unregister()})
  assert.equal(await page.evaluate(()=>inline.previewFrames.size),0)
  assert.deepEqual(errors,[])
  console.log(`${width}px: decoded ${characters} character PNG before settlement, bounded cache, ownership isolation, stable anchor, teardown PASS`)
  await page.close()
 }
}finally{await browser.close()}
