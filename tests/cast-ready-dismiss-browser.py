"""Compiled host setup: terminal ribbon dismissal is session-local and not a job mutation."""
import asyncio, os
from pathlib import Path
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
fixture=(root/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(root/'dist/frontend.js').read_text().replace('</script','<\\/script'))
fixture=fixture.replace('setup(ctx)\n    drawerRoot.querySelector("button").click()', 'window.emitCast = later; setup(ctx)\n    drawerRoot.querySelector("button").click()')
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (1440,390,320):
   page=await browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   await page.set_content(fixture);await page.locator('.ss-shell').wait_for()
   ribbon=page.locator('[data-role="background-activity"]');dismiss=page.locator('[data-action="dismiss-background-ready"]');badge=page.locator('[data-role="mini-background-badge"]')
   ready={'type':'cast_genesis_job','data':{'id':'job-1','groupId':'crew','key':'mina','name':'Mina','status':'ready','completed':6,'total':6,'updatedAt':100}}
   active={'type':'cast_background_job','data':{'groupId':'crew','key':'school','status':'generating','step':3,'totalSteps':10}}
   await page.evaluate('p=>window.emitCast(p)',ready);await ribbon.wait_for(state='visible');assert 'Cast member ready' in await ribbon.inner_text()
   await page.evaluate('p=>window.emitCast(p)',active);await page.wait_for_function('document.querySelector("[data-role=background-label]")?.textContent==="Rendering background"');assert await dismiss.is_hidden()
   await page.evaluate('p=>window.emitCast(p)',{'type':'cast_background_job','data':{'groupId':'crew','key':'school','status':'discarded'}});await ribbon.wait_for(state='hidden')
   await page.evaluate('p=>window.emitCast(p)',ready);await dismiss.wait_for(state='visible');await dismiss.click();await ribbon.wait_for(state='hidden');assert await badge.is_hidden()
   await page.evaluate('p=>window.emitCast(p)',ready);await page.evaluate('p=>window.emitCast(p)',{'type':'cast_genesis_jobs_result','data':[ready['data']]});await page.wait_for_timeout(100);assert await ribbon.is_hidden()
   await page.locator('[data-action=close-studio]').click();await page.locator('.ss-shell').wait_for(state='detached');await page.locator('#drawer button').first.click();await page.locator('.ss-shell').wait_for();assert await ribbon.is_hidden()
   await page.evaluate('p=>window.emitCast(p)',{'type':'cast_genesis_job','data':{**ready['data'],'id':'job-2','updatedAt':200}});await dismiss.wait_for(state='visible');await dismiss.click();assert await ribbon.is_hidden()
   background={'groupId':'crew','key':'school','status':'ready','imageId':'background-1'}
   await page.evaluate('p=>window.emitCast(p)',{'type':'cast_background_job','data':background});await dismiss.wait_for(state='visible');assert 'Background saved' in await ribbon.inner_text();await dismiss.click();assert await ribbon.is_hidden()
   await page.evaluate('p=>window.emitCast(p)',{'type':'cast_background_jobs_result','data':[background]});await page.wait_for_timeout(100);assert await ribbon.is_hidden()
   assert not errors,errors
   print(f'Cast ready dismissal {width}: active protection, duplicate and snapshot suppression, modal reopen, new job PASS',flush=True)
   await page.close()
  await browser.close()
if __name__=='__main__':asyncio.run(main())
