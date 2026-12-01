"""Actual host setup + settings, mocked durable account preference. No rendering calls."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(os.environ.get('STUDIO_SOURCE',ROOT))
fixture=(ROOT/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(SOURCE/'dist/frontend.js').read_text().replace('</script','<\\/script'))
fixture=fixture.replace('const handlers = []','''const handlers = []
    const store=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});
    window.requests=[];window.accountRetention=true;window.failSave=false;
    window.emitRetentionBootstrap=(enabled)=>handlers.forEach(fn=>fn({type:'bootstrap_result',data:{skipSwarmSave:enabled}}));
    window.reopenStudio=()=>drawerRoot.querySelector('button').click();''')
# Use the real bootstrap path to replace a device-local default with the server value.
fixture=fixture.replace('sendToBackend(message) {','''sendToBackend(message) {
        requests.push(message);
        if(message.type==='set_output_retention'){
          if(failSave){later({type:'studio_error',operation:'set_output_retention',requestId:message.requestId,error:'Preference write rejected'});return;}
          accountRetention=message.skipSwarmSave;later({type:'output_retention_result',requestId:message.requestId,data:{skipSwarmSave:accountRetention}});return;
        }''')
fixture=fixture.replace('permissions: { imageGen: true, metadata: true, images: true, chats: true },','skipSwarmSave:accountRetention, permissions: { imageGen: true, metadata: true, images: true, chats: true },',1)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(fixture)
  field=page.locator('[data-role="skip-swarm-save"]');raw=page.locator('[data-role="raw-override"]')
  def settings():
   page.locator('[data-action="toggle-config"]').click();page.locator('[data-settings-tab="generation"]').click()
  settings();expect(field).to_be_checked();expect(field.locator('..')).to_contain_text('Keep Studio outputs only in Lumiverse');
  raw.evaluate('(el)=>{el.value=\'{"cfgscale":4,"donotsave":true}\'}');field.locator("..").click();expect(field).not_to_be_checked();page.wait_for_function('accountRetention===false');assert raw.input_value()=='{"cfgscale":4,"donotsave":true}'
  raw.evaluate('(el)=>{el.value="{invalid JSON"}');field.locator("..").click();expect(field).to_be_checked();page.wait_for_function('accountRetention===true');assert raw.input_value()=='{invalid JSON';raw.evaluate('(el)=>{el.value=""}')
  # Backend persistence, not draft JSON, owns the setting.
  assert page.evaluate('requests.filter(m=>m.type==="set_output_retention").map(m=>m.skipSwarmSave)')==[False,True];assert not page.evaluate('requests.some(m=>m.type==="set_tag_automation")')
  page.locator('[data-action="close-settings"][title="Close settings"]').click();page.locator('[data-action="close-studio"]').first.click();expect(page.locator('.ss-shell')).to_have_count(0);page.evaluate('reopenStudio()');settings();expect(field).to_be_checked()
  page.evaluate('failSave=true');field.locator("..").click();expect(field).to_be_checked();assert page.evaluate('accountRetention') is True
  # No render or profile rewrite solely for retention.
  assert not page.evaluate('requests.some(m=>m.type==="generate")');assert not errors,errors
  print(f'PASS Output retention {width}px: server hydration, raw independence, toggle persistence, reopen, rejected write rollback',flush=True);page.close()
 browser.close()
