import assert from 'node:assert/strict'
import {readFile,mkdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import {runInNewContext} from 'node:vm'
import {chromium} from 'playwright'
const frontend=await readFile('dist/frontend.js'),css=runInNewContext(await readFile('src/studio/styles.ts','utf8')+';STYLES + STUDIO_V3_STYLES')+runInNewContext(await readFile('src/updates/styles.ts','utf8')+';UPDATE_NOTICE_STYLE')
const server=createServer((req,res)=>{if(req.url==='/frontend.js'){res.setHeader('content-type','text/javascript');res.end(frontend);return}res.setHeader('content-type','text/html');res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}body{margin:0;background:#111115;color:#eee}#root{height:100dvh}</style><div id="root"></div><script type="module">
import {StudioController,defaultStudioBehavior,StudioUpdateNoticeController,UPDATE_NOTICE} from '/frontend.js';
let listeners=[],counter=0;window.sent=[];window.ctx={onBackendMessage:f=>{listeners.push(f);return()=>listeners=listeners.filter(x=>x!==f)},events:{on:()=>()=>{}},sendToBackend:m=>{sent.push(m);if(m.type.includes('studio_update_notice'))queueMicrotask(()=>listeners.forEach(f=>f({type:'studio_update_notice_result',requestId:m.requestId,data:{revision:UPDATE_NOTICE.revision,lastSeenUpdateNotice:m.type.startsWith('ack')?UPDATE_NOTICE.revision:''}})))},uuid:{v4:()=>String(++counter)},host:{capabilities:{'frontend-uuid-v1':1}}};
window.studio=new StudioController(ctx,{root:document.querySelector('#root')},()=>{},()=>{},defaultStudioBehavior(),()=>{});window.notice=new StudioUpdateNoticeController(ctx,lesson=>window.learned=lesson);studio.onOpenUpdateNotice=()=>notice.open();notice.enter(document.querySelector('#root'));
</script>`)})
await new Promise(r=>server.listen(0,'127.0.0.1',r));await mkdir('test-results',{recursive:true});const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH})
try {
  for(const [width,height] of [[1440,960],[768,1024],[640,800],[390,700],[320,560]]){
    const touch=width<=768, page=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch}),errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(`http://127.0.0.1:${server.address().port}`)
    const dialog=page.locator('.ss-update-notice-dialog'),body=dialog.locator('main')
    const close=dialog.getByRole('button',{name:/Close What/}),ack=dialog.getByRole('button',{name:'Got it!',exact:true})
    const icon=page.locator('.ss-update-notice-trigger')
    const activate=b=>touch?b.tap():b.click()
    const settled=()=>dialog.evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished)))
    // Check both hit targets before Playwright has a chance to scroll them into view.
    async function bounds(x,y,w,h){
      await settled()
      const box=await dialog.boundingBox()
      assert.ok(box.x>=x&&box.y>=y&&box.x+box.width<=x+w+1&&box.y+box.height<=y+h+1,JSON.stringify({box,x,y,w,h}))
      for(const node of [dialog,body])assert.ok(await node.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
      for(const button of [close,ack])assert.ok(await button.evaluate(e=>{
        const r=e.getBoundingClientRect()
        return r.height>=44&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e
      }))
    }
    await dialog.waitFor()
    assert.equal(await dialog.locator('h3').count(),4)
    assert.ok(await ack.evaluate(e=>e===document.activeElement))
    await bounds(0,0,width,height)
    await page.screenshot({path:`test-results/update-notice-${width}.png`})
    await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'})
    assert.ok(await icon.evaluate(e=>e.previousElementSibling.classList.contains('ss-header-library')))
    await icon.click()
    const host=await page.addStyleTag({content:`
      html{--app-interactive-safe-top:36px;--lumiverse-ui-scale:.75;--app-scaled-viewport-width:calc(100vw / var(--lumiverse-ui-scale));--app-interactive-viewport-height:calc(100dvh / var(--lumiverse-ui-scale) - var(--app-interactive-safe-top));overflow:clip}
      body{zoom:var(--lumiverse-ui-scale)}
    `})
    await bounds(0,36,width,height-36)
    if(width<=390){
      await page.setViewportSize({width:568,height:320})
      await bounds(0,36,568,284)
      await page.screenshot({path:`test-results/update-notice-landscape-${width}.png`})
      await page.setViewportSize({width,height})
      await page.addStyleTag({content:`html{--lumiverse-ui-scale:1.35;--app-visual-viewport-offset-left:8px;--app-visual-viewport-offset-top:20px;--app-visual-viewport-width:${width-16}px;--app-visual-viewport-height:340px}`})
      await bounds(8,56,width-16,304)
      const before=await ack.boundingBox()
      assert.ok(await body.evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop>0&&e.scrollTop+e.clientHeight>=e.scrollHeight-1}))
      assert.deepEqual(await ack.boundingBox(),before)
      await bounds(8,56,width-16,304)
    }
    await activate(close);assert.equal(await dialog.count(),0)
    assert.ok(await icon.evaluate(e=>e===document.activeElement))
    assert.equal(await page.evaluate(()=>sent.some(m=>m.type==='ack_studio_update_notice')),false)
    // Reopen while scaled down; neither the host zoom nor the previous scroll is carried into the notice.
    await page.evaluate(()=>document.documentElement.style.setProperty('--lumiverse-ui-scale','.75'))
    await icon.click();await settled();await activate(ack);assert.equal(await dialog.count(),0)
    await page.waitForFunction(()=>sent.some(m=>m.type==='ack_studio_update_notice'))
    await host.evaluate(e=>e.remove())
    await page.locator('[data-action="toggle-config"]').click()
    await page.locator('.ss-config-section [data-action="open-update-notice"]').click();await dialog.waitFor()
    await page.evaluate(()=>notice.setAppearance({colors:{accent:'#38bdf8',surface:'#20232b',text:'#ffffff'},surfaceMode:'neutral',radius:12,blur:0,customCss:''}))
    assert.equal(await dialog.evaluate(e=>e.style.getPropertyValue('--lumiverse-accent')),'#38bdf8')
    await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await dialog.evaluate(e=>getComputedStyle(e).animationName),'none')
    await page.getByRole('button',{name:'Learn with Gabi: Settings, reorganized'}).click();assert.equal(await page.evaluate(()=>learned),'settings');assert.equal(await dialog.count(),0)
    await page.evaluate(()=>{notice.destroy();studio.dispose()});assert.deepEqual(errors,[]);await page.close()
    console.log(width+'px: bounds, hit targets, focus, Close, Escape, acknowledgement, Settings and Gabi PASS')
  }
}finally{await browser.close();server.close()}
