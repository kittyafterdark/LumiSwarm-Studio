"""Compiled host: quick retry uses the exact failed attempt and exposes RPC errors."""
import asyncio, os
from pathlib import Path
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
fixture=(root/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(root/'dist/frontend.js').read_text().replace('</script','<\\/script'))
fixture=fixture.replace('setup(ctx)\n    drawerRoot.querySelector("button").click()', 'window.emitCast = later; window.retryCalls = []; setup(ctx)\n    drawerRoot.querySelector("button").click()')
fixture=fixture.replace('sendToBackend(message) {','''sendToBackend(message) {
        if(message.type==='retry_cast_background'||message.type==='control_cast_genesis_job'){window.retryCalls.push(message);return}''')
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (1440,390,320):
   page=await browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   await page.set_content(fixture);await page.locator('.ss-shell').wait_for()
   retry=page.locator('[data-action="retry-background-activity"]');detail=page.locator('[data-role="background-detail"]')
   async def emit(payload): await page.evaluate('p=>window.emitCast(p)',payload)
   bg={'groupId':'crew','key':'school','runId':'attempt-1','status':'error','retryable':True,'error':'Generation interrupted'}
   await emit({'type':'cast_background_job','data':bg});await retry.wait_for(state='visible');await retry.click();assert await retry.is_disabled()
   await retry.evaluate('(el)=>el.click()');calls=await page.evaluate('window.retryCalls');assert len(calls)==1 and calls[0]['runId']=='attempt-1' and calls[0]['key']=='school' and 'prompt' not in calls[0]
   await emit({'type':'studio_error','requestId':calls[0]['requestId'],'error':'Queue full'});await page.wait_for_function('document.querySelector("[data-role=background-detail]").textContent.includes("Queue full")');assert await retry.is_enabled()
   await retry.click();calls=await page.evaluate('window.retryCalls');assert len(calls)==2
   await emit({'type':'cast_background_job','data':{**bg,'runId':'attempt-2','status':'queued','retryable':False,'error':''}});await retry.wait_for(state='hidden')
   await emit({'type':'cast_result','requestId':calls[1]['requestId'],'data':{'status':'queued'}})
   await emit({'type':'cast_background_job','data':{**bg,'runId':'attempt-2','status':'ready','imageId':'saved'}});await page.wait_for_function('document.querySelector("[data-role=background-label]").textContent==="Background saved"');assert await retry.is_hidden()
   await emit({'type':'cast_background_job','data':{**bg,'runId':'attempt-3','retryable':False,'imageId':'already-saved'}});await page.wait_for_function('document.querySelector("[data-role=background-label]").textContent==="Background failed"');assert await retry.is_hidden()
   await emit({'type':'cast_genesis_job','data':{'groupId':'crew','key':'mina','id':'genesis-1','status':'interrupted','error':'Interrupted'}});await retry.wait_for(state='visible');await retry.click();calls=await page.evaluate('window.retryCalls');assert calls[-1]['type']=='control_cast_genesis_job' and calls[-1]['id']=='genesis-1' and calls[-1]['action']=='retry'
   assert not errors,errors
   print(f'Activity retry {width}: exact attempt, duplicate click, rejection, active/ready protection, Genesis resume PASS',flush=True);await page.close()
  await browser.close()
if __name__=='__main__':asyncio.run(main())
