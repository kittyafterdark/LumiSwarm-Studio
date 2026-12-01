"""Compiled Settings and account-owned optimization preferences, including overlapping writes."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(ROOT/'dist/frontend.js').read_text().replace('</script','<\\/script'))
fixture=fixture.replace('const handlers = []','''const handlers = []
    const store=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});
    window.requests=[];window.accountOptimization={autoOptimize:true,webpQuality:91};window.failSave=false;window.holdWrites=false;window.held=[];
    window.replyWrite=(m,ok)=>{if(ok){accountOptimization={autoOptimize:m.autoOptimize,webpQuality:m.webpQuality};later({type:'output_optimization_result',requestId:m.requestId,data:accountOptimization})}else later({type:'studio_error',operation:m.type,requestId:m.requestId,error:'Preference write rejected'})};
    window.reopenStudio=()=>drawerRoot.querySelector('button').click();''')
fixture=fixture.replace('sendToBackend(message) {','''sendToBackend(message) {
        requests.push(message);
        if(message.type==='set_output_optimization'){if(holdWrites)held.push(message);else replyWrite(message,!failSave);return;}''')
fixture=fixture.replace('permissions: { imageGen: true, metadata: true, images: true, chats: true },','outputOptimization:accountOptimization, permissions: { imageGen: true, metadata: true, images: true, chats: true },',1)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(fixture)
  field=page.locator('[data-role="auto-optimize"]');quality=page.locator('[data-role="webp-quality"]');raw=page.locator('[data-role="raw-override"]')
  def settings():
   page.locator('[data-action="toggle-config"]').click();page.locator('[data-settings-tab="generation"]').click()
  def change_quality(value):
   quality.evaluate('(e,v)=>{e.value=String(v);e.dispatchEvent(new Event("change",{bubbles:true}))}',value)
  settings();expect(field).to_be_checked();expect(quality).to_have_value('91');assert quality.is_visible()
  field.locator('..').click();expect(field).not_to_be_checked();page.wait_for_function('accountOptimization.autoOptimize===false');expect(quality).to_be_hidden()
  field.locator('..').click();expect(field).to_be_checked();page.wait_for_function('accountOptimization.autoOptimize===true');change_quality(97);page.wait_for_function('accountOptimization.webpQuality===97');expect(quality).to_have_value('97')
  change_quality(101);expect(quality).to_have_value('97')
  page.locator('[data-action="close-settings"][title="Close settings"]').click();page.locator('[data-action="close-studio"]').first.click();expect(page.locator('.ss-shell')).to_have_count(0);page.evaluate('reopenStudio()');settings();expect(field).to_be_checked();expect(quality).to_have_value('97')
  page.evaluate('failSave=true');field.locator('..').click();expect(field).to_be_checked();assert page.evaluate('accountOptimization.autoOptimize')
  # A prior acknowledgement must update the confirmed state even while a newer write is pending.
  page.evaluate('failSave=false;holdWrites=true');change_quality(92);change_quality(93);page.wait_for_function('held.length===2');page.evaluate('replyWrite(held[0],true)');expect(quality).to_have_value('93');page.evaluate('replyWrite(held[1],false)');expect(quality).to_have_value('92')
  assert not page.evaluate('requests.some(m=>["generate","set_tag_automation","set_output_retention"].includes(m.type))');assert not errors,errors
  print(f'Optimization Settings {width}px: bootstrap, toggles, quality, reopen, invalid input, rejected and overlapping writes PASS',flush=True);page.close()
 browser.close()
