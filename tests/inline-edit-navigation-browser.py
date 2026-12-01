"""Compiled host setup -> actual inline action menu -> Studio Edit source RPC.
Uses the shared UI fixture with mocked authenticated image reads and backend
messages. STUDIO_SOURCE can point to the previous compiled release.
"""
import os
from pathlib import Path
from base64 import b64encode
from PIL import Image
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(os.environ.get('STUDIO_SOURCE',ROOT))
art=ROOT/'tests/fixtures/studio-avatar.webp'
w,h=Image.open(art).size
fixture=(ROOT/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(SOURCE/'dist/frontend.js').read_text().replace('</script','<\\/script'))
fixture=fixture.replace('const handlers = []', '''const handlers = []
    window.requests=[];window.sourceMode='ok';window.sourceDelay=180;
    const originalFetch=window.fetch.bind(window);
    window.fetch=(url,options)=>String(url).startsWith('/api/v1/images/')?originalFetch('data:image/webp;base64,ART_PAYLOAD'):originalFetch(url,options);
    const chat=document.createElement('article');chat.dataset.messageId='fixture-message';chat.style.cssText='position:fixed;left:12px;top:150px;z-index:10;width:180px;height:160px';document.body.append(chat);
    const html='<figure data-swarm-studio-image="true" data-swarm-studio-job-id="fixture-job" style="width:160px;height:100px"><img src="data:image/webp;base64,ART_PAYLOAD" alt="Inline test" style="width:100%;height:100%"><span role="button" tabindex="0" data-swarm-studio-inline-action="true" aria-label="Illustration actions for Inline test">Actions</span></figure>';
    const msg={id:'fixture-message',chat_id:'chat-1',swipe_id:0,content:html};chat.innerHTML=html;
    const job={id:'fixture-job',chatId:'chat-1',messageId:msg.id,slot:'scene',swipeId:0,output:'inline',status:'ready',inserted:true,imageId:'inline-draft',imageUrl:'/api/v1/images/inline-draft',clientJobId:'attempt',updatedAt:1};
    window.emitJob=()=>handlers.forEach(fn=>fn({type:'tagged_image_job',data:job}));
    window.makeUrlJob=()=>{const url='http://127.0.0.1:2004/api/v1/image-gen/results/url-draft';msg.content=`<div><img src="${url}" style="width:160px;height:100px"></div>`;chat.innerHTML=msg.content;Object.assign(job,{id:'fixture-url',slot:'url scene',output:'url',imageId:'url-draft',imageUrl:url,updatedAt:2});emitJob()};
    '''.replace('ART_PAYLOAD',b64encode(art.read_bytes()).decode('ascii')))
fixture=fixture.replace('const ctx = {\n      messages: {','''const ctx = {
      getActiveChat:()=>({chatId:'chat-1'}),
      messages: {
        getRecent:()=>[msg],getContent:()=>msg.content,renderWidget:()=>()=>{},''')
fixture=fixture.replace('sendToBackend(message) {','''sendToBackend(message) {
        requests.push(message);
        if(message.type==='load_inline_edit_source'){
          const requestId=message.requestId,mode=sourceMode;
          setTimeout(()=>handlers.forEach(fn=>fn(mode==='ok'?{type:'inline_edit_source_result',requestId,data:{id:message.imageId,url:'/api/v1/images/'+message.imageId,src:'/api/v1/images/'+message.imageId,label:'Inline source artwork'}}:{type:'studio_error',operation:'load_inline_edit_source',requestId,error:'The selected illustration changed. Reopen its image actions.'})),sourceDelay);return;
        }
        if(message.type==='list_tagged_jobs'){later({type:'tagged_image_jobs_result',requestId:message.requestId,data:[job]});return;}
''')
fixture=fixture.replace('drawerRoot.querySelector("button").click()','window.emitJob()')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
        page.set_default_timeout(7000)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content(fixture)
        action=page.get_by_role('button',name='Illustration actions for Inline test');menu=page.get_by_role('menu',name='Image actions')
        shell=page.locator('.ss-shell');status=page.locator('[data-edit="status"]');library=page.locator('[data-role="output-library"]');inspector=page.locator('[data-role="inspector"]')
        def open_menu(behind_modal=False):
            if behind_modal: action.evaluate('el=>el.click()')
            else: action.click(force=True)
            menu.get_by_role('menuitem',name='Open in Edit',exact=True).click()
        # Cold open from chat: visible loading feedback, then exact source pixels.
        page.evaluate('sourceDelay=900');open_menu()
        expect(shell).to_have_attribute('data-studio-view','edit')
        expect(status).to_contain_text('Loading the inline illustration')
        expect(status).to_contain_text('Ready · select a tool')
        expect(page.locator('[data-edit="meta"]')).to_contain_text(f'{w} × {h}')
        expect(page.locator('[data-edit="title"]')).to_have_text('Inline source artwork')
        expect(page.locator('[data-edit="replace"]')).to_have_text('Replace chat image')
        assert page.evaluate('requests.find(m=>m.type==="load_inline_edit_source").workspace') is True
        # Existing ordinary Library/Inspector must not cover the destination.
        page.locator('[data-action="open-output-library"]').first.click()
        page.locator('.ss-library-folder-card[data-folder-id=""]').click()
        page.locator('.ss-library-output-button').first.click();expect(inspector).to_be_visible()
        page.evaluate('sourceDelay=150');open_menu(True)
        expect(inspector).to_be_hidden();expect(library).to_be_hidden();expect(status).to_contain_text('Ready · select a tool')
        # Errors must be visible on Edit, not in the hidden Generate workspace.
        page.evaluate('sourceMode="error"');open_menu(True)
        expect(status).to_contain_text('The selected illustration changed');expect(status).to_have_attribute('data-error','true')
        # Delayed RPC should not force the user back to Edit after navigation.
        page.evaluate('sourceMode="ok";sourceDelay=900');open_menu(True)
        page.locator('[data-action="studio-view"][data-view="generate"]').click()
        page.wait_for_timeout(1050);expect(shell).to_have_attribute('data-studio-view','generate')
        # The authored URL-only image uses the same menu and source handoff.
        page.locator('[data-action="close-studio"]').first.click();expect(shell).to_have_count(0)
        page.route('http://127.0.0.1:2004/api/v1/image-gen/results/url-draft',lambda route:route.fulfill(status=200,content_type='image/webp',body=art.read_bytes()))
        page.evaluate('sourceDelay=150;makeUrlJob()')
        url_action=page.locator('.ss-url-image-action');expect(url_action).to_be_visible();url_action.evaluate('el=>el.click()')
        menu.get_by_role('menuitem',name='Open in Edit',exact=True).click()
        expect(status).to_contain_text('Ready · select a tool');expect(page.locator('[data-edit="replace"]')).to_have_text('Replace chat image')
        assert page.evaluate('requests.filter(m=>m.type==="load_inline_edit_source").at(-1).imageId')=='url-draft'
        assert not page.evaluate('requests.some(m=>["generate","select_inline_variant","upscale_output","finalize_stage"].includes(m.type))')
        assert not errors,errors
        print(f'PASS Inline quick menu Edit handoff {width}px: cold source, overlay cleanup, visible rejection, delayed navigation, no render or mutation',flush=True)
        page.close()
    browser.close()
