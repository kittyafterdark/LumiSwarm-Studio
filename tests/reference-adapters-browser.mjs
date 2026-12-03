import assert from 'node:assert/strict'
import {readFile,mkdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import {runInNewContext} from 'node:vm'
import {chromium} from 'playwright'
const frontend=await readFile('dist/frontend.js')
const css=runInNewContext(await readFile('src/studio/styles.ts','utf8')+';STYLES + STUDIO_V3_STYLES')
const server=createServer((req,res)=>{
 if(req.url==='/frontend.js'){res.setHeader('content-type','text/javascript');res.end(frontend);return}
 if(req.url.startsWith('/api/')){res.setHeader('content-type','application/json');res.end('{}');return}
 res.setHeader('content-type','text/html');res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{margin:0;background:#111115;color:#eee}#root{height:100dvh}</style></head><body><div id="root"></div><script type="module">
 import {StudioController,defaultStudioBehavior,REFERENCE_ADAPTERS,openCharacterExpressions} from '/frontend.js';
 window.methods=REFERENCE_ADAPTERS;window.openExpressions=openCharacterExpressions;window.sent=[];
 window.ctx={sendToBackend:m=>sent.push(m),uuid:{v4:()=> '00000000-0000-4000-8000-000000000099'},host:{capabilities:{'frontend-uuid-v1':1}}};
 window.studio=new StudioController(ctx,{root:document.querySelector('#root')},()=>{},()=>{},defaultStudioBehavior(),()=>{});
 </script></body></html>`)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${server.address().port}`
await mkdir('test-results',{recursive:true})
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
try{for(const width of [1440,640,390]){
 const page=await browser.newPage({viewport:{width,height:960}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(url)
 const method=page.locator('[data-role="reference-adapter"]');await method.waitFor({state:'attached'})
 const tune=page.locator('[data-action="mobile-tab"][data-tab="generation"]');if(await tune.isVisible())await tune.click()
 await method.evaluate(el=>{for(let node=el.parentElement;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true})
 assert.equal(await method.locator('option').count(),6)
 if(!await method.isVisible())throw Error(JSON.stringify(await method.evaluate(el=>{const rows=[];for(let n=el;n;n=n.parentElement){const cs=getComputedStyle(n);rows.push([n.tagName,n.className,n.hidden,cs.display,cs.visibility,n.getBoundingClientRect().width])}return rows})))
 await method.selectOption('krea-reference')
 assert.equal(await page.locator('[data-role="reference-purpose-field"]').evaluate(e=>e.hidden),false)
 assert.equal(await page.locator('[data-action="anima-ref-pick"][data-index="1"]').isDisabled(),true)
 assert.equal(await page.locator('[data-role="reference-strength"]').inputValue(),'0.2')
 await method.selectOption('anima-ipadapter')
 assert.equal(await page.locator('[data-role="reference-strength"]').inputValue(),'0.65')
 await page.locator('[data-role="reference-adapter-model"]').fill('installed-anima-ip.safetensors')
 await page.locator('[data-role="reference-adapter-model"]').dispatchEvent('change')
 // Restore a persisted generation profile through the production input mapper.
 await page.evaluate(()=>studio.applyGenerationDetails({parameters:{referenceAdapter:'krea-identity',referenceAdapterModel:'saved-identity.safetensors',referenceStrength:2},presets:[],loras:[]},null,false))
 assert.equal(await method.inputValue(),'krea-identity')
 assert.equal(await page.locator('[data-role="reference-adapter-model"]').inputValue(),'saved-identity.safetensors')
 await method.selectOption('anima')
 assert.equal(await page.locator('[data-action="anima-ref-pick"][data-index="1"]').isDisabled(),false)
 await method.selectOption('krea-reid')
 assert.equal(await page.locator('[data-role="reference-strength-field"]').evaluate(e=>e.hidden),true)
 await method.selectOption('krea-identity')
 await method.scrollIntoViewIfNeeded()
 const panel=page.locator('details.ss-finalize-ref-tune')
 await panel.screenshot({path:`test-results/reference-adapters-${width}.png`})
 assert.equal(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'Reference controls fit their actual panel')
 // Actual Expression Studio methods and persistent settings.
 await page.evaluate(()=>{
  studio.dispose();document.querySelector('#root').replaceChildren();document.querySelector('#root').classList.add('ss-shell');window.saves=[];
  window.expressionDialog=openExpressions(document.querySelector('#root'),{folder:{id:'folder',name:'Fixture character',binding:{looks:[]}},family:'krea',model:'krea2_turbo.safetensors',workflows:[],inheritedRecipe:{},samplers:['euler'],schedulers:['simple'],deleteDrafts:false,pickImage(){},saveLocalPNG:async()=>({}),request:async(type,fields)=>{saves.push({type,fields});if(type==='load_expression_set')return {slots:[],selected:[],generation:{recipe:{},prefix:'',negative:''},workshop:{method:'krea-reid',reference:{referenceAdapterModel:'krea2_reid_rank32.safetensors'}}};return{}},refresh(){}})
 })
 await page.waitForTimeout(50)
 const expressionMethods=await page.locator('dialog .ss-expression-config-method select').locator('option').allTextContents()
 assert.ok(expressionMethods.some(s=>s.includes('Identity Edit')));assert.ok(expressionMethods.some(s=>s.includes('ReID')));assert.ok(expressionMethods.some(s=>s.includes('Reference V11')))
 assert.equal(await page.locator('dialog .ss-expression-config-method select').inputValue(),'krea-reid')
 assert.deepEqual(errors,[])
 await page.close();console.log(`${width}px: main reference controls, method state, single-image guard, restored expression method and runtime errors PASS`)
}}finally{await browser.close();server.close()}
