"""Production frontend with a simulated Swarm account; tests real dialog and RPC routing."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

# Match Lumiverse frontend/src/theme/reset.css, which removes UA dialog margins.
HOST_RESET="<style>*,*::before,*::after {box-sizing:border-box;margin:0;padding:0;}</style>"

def geometry(dialog):
 return dialog.evaluate("""e=>{const r=e.getBoundingClientRect(),b=e.querySelector('.ss-tool-body'),f=e.querySelector('.ss-tool-footer').getBoundingClientRect(),h=e.querySelector('.ss-tool-header').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight,footerBottom:f.bottom,headerTop:h.top,bodyHeight:b.clientHeight,scrollHeight:b.scrollHeight,bodyBottom:b.getBoundingClientRect().bottom,footerTop:f.top,overflow:getComputedStyle(b).overflowY}}""")

def assert_centered(dialog):
 g=geometry(dialog)
 assert abs(g["x"]+g["w"]/2-g["vw"]/2)<=2,g
 assert abs(g["y"]+g["h"]/2-g["vh"]/2)<=2,g
 assert g["x"]>=0 and g["y"]>=0 and g["footerBottom"]<=g["y"]+g["h"]+1,g
 assert g["headerTop"]>=g["y"] and g["bodyBottom"]<=g["footerTop"]+1 and g["bodyHeight"]>0,g
 assert g["overflow"] in ("auto","scroll"),g
 return g
ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(ROOT/'dist/frontend.js').read_text().replace('</script','<\\/script'))
fixture=fixture.replace('<head>', '<head>'+HOST_RESET)
fixture=fixture.replace('const handlers = []','''const handlers=[];window.toolRequests=[];window.toolStore={};window.delayTools=false;window.pendingTools=[];window.getToolKey=m=>[m.connectionId,m.scope,m.method].join('|');window.replyTool=m=>{const key=getToolKey(m),shared=getToolKey({...m,scope:'shared'});later({type:'edit_result',requestId:m.requestId,data:{family:'anima',model:m.model,values:toolStore[key]||{},shared:toolStore[shared]||{},catalog:m.method?[{key:'referenceVae',label:'Reference VAE',choices:['qwen_image_vae.safetensors','alt/qwen_image_vae.safetensors']}]:['vae','clipLModel','clipGModel','t5XXLModel','qwenModel','mistralModel','gemmaModel','llamaModel'].map(key=>({key,label:key,choices:['native/vae','native/other']})),diagnostic:'Fixture'}})};''')
fixture=fixture.replace('    setup(ctx)\n', '    setup(ctx)\n    window.fixtureStudio=()=>activeStudio;\n')
fixture=fixture.replace('sendToBackend(message) {','''sendToBackend(message) {
  if(message.type==='load_expression_set'){later({type:'folder_expression_result',requestId:message.requestId,data:null});return;}
  if(message.type==='load_expression_bank'){later({type:'folder_expression_result',requestId:message.requestId,data:[]});return;}
  if(message.type==='load_tool_settings'){toolRequests.push(message);if(delayTools)pendingTools.push(message);else replyTool(message);return;}
  if(message.type==='save_tool_settings'){toolRequests.push(message);toolStore[getToolKey(message)]={...message.values};later({type:'edit_result',requestId:message.requestId,data:{values:message.values}});return;}
''')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);page.set_default_timeout(6000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(fixture)
  page.locator('[data-role="model"] option').first.wait_for(state='attached')
  page.locator('[data-action="toggle-config"]').click()
  general=page.locator('[data-settings-panel="general"]');expect(general.locator('[data-role="tag-auto-generate"]')).to_be_visible();expect(general.locator('[data-role="auto-optimize"]')).to_be_visible();expect(page.locator('[data-settings-tab="generation"]')).to_contain_text('Inline Art')
  general.locator('[data-action="open-tool-settings"]').click()
  dlg=page.locator('dialog.ss-tool-settings');expect(dlg).to_be_visible();expect(dlg.locator('[data-tool-scope]')).to_have_value('shared');expect(dlg.locator('[data-tool-key="vae"]')).to_be_visible()
  initial=assert_centered(dlg);assert initial["scrollHeight"]>initial["bodyHeight"],initial
  for tab in ('reference','img2img','finalize','expressions','backgrounds','components'):
   dlg.locator(f'[data-tool-tab="{tab}"]').click()
   expect(dlg.locator('[data-tool-status]')).to_contain_text('Installed choices loaded')
   current=assert_centered(dlg)
   assert all(abs(initial[k]-current[k])<=1 for k in ('x','y','w','h','footerTop')),(tab,initial,current)
  dlg.locator('[data-tool-tab="reference"]').click();field=dlg.locator('[data-tool-key="referenceVae"]');expect(field).to_be_visible();assert field.locator('option').count()==4
  field.select_option('file:alt/qwen_image_vae.safetensors');dlg.locator('[data-tool-action="apply"]').click();expect(dlg.locator('[data-tool-status]')).to_contain_text('Saved.')
  dlg.locator('[data-tool-scope]').select_option('expressions');expect(field.locator('option').first).to_contain_text('alt/qwen_image_vae.safetensors');field.select_option('auto');dlg.locator('[data-tool-action="apply"]').click();expect(dlg.locator('[data-tool-status]')).to_contain_text('Saved.')
  assert page.evaluate("toolStore['swarm-1|expressions|anima'].referenceVae===null")
  dlg.locator('[data-tool-action="reset"]').click();dlg.locator('[data-tool-action="apply"]').click();expect(dlg.locator('[data-tool-status]')).to_contain_text('Saved.')
  # Switching scope during pending discovery must not display stale choices.
  page.evaluate('delayTools=true');dlg.locator('[data-tool-scope]').select_option('edit');dlg.locator('[data-tool-scope]').select_option('backgrounds');page.wait_for_function('pendingTools.length===2');page.evaluate('replyTool(pendingTools[1]);replyTool(pendingTools[0]);delayTools=false');expect(field).to_be_visible();expect(dlg.locator('[data-tool-scope]')).to_have_value('backgrounds')
  assert dlg.evaluate('e=>e.getBoundingClientRect().width<=innerWidth && e.scrollWidth<=e.clientWidth+1')
  page.screenshot(path=str(ROOT/'test-results'/f'tool-settings-{width}.png'))
  dlg.locator('[data-tool-action="close"]').click();expect(dlg).to_be_hidden();expect(general).to_be_visible()
  page.locator('[data-action="close-settings"][title="Close settings"]').click()
  # Open the real Expression Studio via the controller, then enter the shared
  # modal from its own button. The first native dialog must stay mounted.
  page.wait_for_function('fixtureStudio()?.connectionHydrated')
  page.evaluate("fixtureStudio().libraryFolderId='character:char-1';fixtureStudio().openFolderExpressions()")
  expression=page.locator('dialog.ss-expression-dialog');expect(expression).to_be_visible()
  gear=expression.get_by_role('button',name='Tool settings',exact=True);gear.click();expect(dlg).to_be_visible();expect(dlg.locator('[data-tool-scope]')).to_have_value('expressions');expect(dlg.locator('[data-tool-context]')).to_contain_text('anima-semi-v10.safetensors');assert expression.evaluate('e=>e.open');dlg.locator('[data-tool-action="close"]').click();expect(expression).to_be_visible();expect(gear).to_be_focused();expression.evaluate('e=>e.close()')
  page.locator('[data-action="studio-view"][data-view="edit"]').click();page.locator('[data-edit="tool-settings"]').click();expect(dlg.locator('[data-tool-scope]')).to_have_value('edit');expect(dlg.locator('[data-tool-tab="img2img"]')).to_have_attribute('aria-pressed','true');dlg.locator('[data-tool-action="close"]').click();expect(page.locator('.ss-edit-workspace')).to_be_visible()
  page.locator('[data-action="studio-view"][data-view="finalize"]').click();page.locator('[data-finalize="tool-settings"]').click();expect(dlg.locator('[data-tool-scope]')).to_have_value('finalize');dlg.locator('[data-tool-action="close"]').click()
  if width==1440:
   # Lumiverse scales its body and pre-divides its viewport variables.
   page.locator('[data-finalize="tool-settings"]').click();expect(dlg).to_be_visible()
   for scale in (.87,1.25,1.5):
    page.evaluate("""scale=>{document.documentElement.style.setProperty('--app-scaled-viewport-width',`calc(100vw / ${scale})`);document.documentElement.style.setProperty('--app-scaled-viewport-height',`calc(100dvh / ${scale})`);document.body.style.zoom=String(scale)}""",scale)
    scaled=assert_centered(dlg);assert scaled["h"]<=850-24*scale+1,scaled
   page.evaluate("document.body.style.zoom='';document.documentElement.style.removeProperty('--app-scaled-viewport-width');document.documentElement.style.removeProperty('--app-scaled-viewport-height')")
   dlg.locator('[data-tool-action="close"]').click()
  # Resize the existing dialog to exercise the viewport cap at short heights.
  page.locator('[data-finalize="tool-settings"]').click();expect(dlg).to_be_visible()
  page.set_viewport_size({'width':width,'height':568})
  short=assert_centered(dlg);assert short["h"]<=568-24+1,short
  dlg.locator('[data-tool-action="close"]').click()
  assert not errors,errors
  print(f'Tool settings {width}px PASS: relocation, exact filename selection, scope inheritance, automatic/reset, stale RPCs, host-reset centering, stable tab height, scroll body, short viewport and Edit/Finalize contextual navigation and nested Expression focus restoration',flush=True);page.close()
 browser.close()
