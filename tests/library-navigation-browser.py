"""Compiled Studio navigation smoke/regression with a scoped mock host.
No GPU calls. STUDIO_SOURCE can point at the pre-fix compiled release.
"""
import os
from base64 import b64encode
from PIL import Image
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
SOURCE=Path(os.environ.get('STUDIO_SOURCE',ROOT))
fixture=(ROOT/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(SOURCE/'dist/frontend.js').read_text().replace('</script','<\\/script'))
art=ROOT/'tests/fixtures/studio-avatar.webp'
size=Image.open(art).size
fixture=fixture.replace('const handlers = []','''const handlers = []
const originalFetch = window.fetch.bind(window);
window.fetch = (url, options) => String(url).startsWith('/api/v1/images/') ? originalFetch('data:image/webp;base64,ART_PAYLOAD') : originalFetch(url,options);
'''.replace('ART_PAYLOAD',b64encode(art.read_bytes()).decode('ascii')))
fixture=fixture.replace('sendToBackend(message) {','''sendToBackend(message) {
        (window.__navigationRequests ||= []).push(message);
        if(message.type==='finalize_protect')return;
        if(message.type==='postproduction_capabilities'){later({type:'postproduction_result',requestId:message.requestId,data:{samModels:[],reference:false,referenceEnd:false,detectors:[],upscalers:['fixture.pth'],background:'unknown'}});return;}
        if(message.type==='postproduction_source'){later({type:'postproduction_result',requestId:message.requestId,data:historyOutputs.find(x=>x.id===message.imageId)?.studioMetadata||null});return;}
        if(message.type==='finalize_recipes'){later({type:'postproduction_result',requestId:message.requestId,data:[]});return;}
''')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
        page.set_default_timeout(7000)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content(fixture)
        shell=page.locator('.ss-shell');expect(shell).to_be_visible()
        expect(page.locator('[data-role="connection"]')).to_have_value('swarm-1')
        library=page.locator('[data-role="output-library"]');inspector=page.locator('[data-role="inspector"]')
        def action(name):return inspector.locator(f'[data-action="{name}"]')
        def view(name):
            page.locator(f'[data-action="studio-view"][data-view="{name}"]').click()
            expect(shell).to_have_attribute('data-studio-view',name)
        def open_inspect():
            page.locator('[data-action="open-output-library"]').first.click()
            page.locator('.ss-library-folder-card[data-folder-id=""]').click()
            page.locator('.ss-library-output-button').first.click()
            expect(inspector).to_be_visible();expect(library).to_be_visible()
        def closed():
            expect(inspector).to_be_hidden();expect(library).to_be_hidden()
        # Reproduce navigation from another workspace, not just Generate.
        open_inspect();action('finalize-artwork').click();closed()
        expect(shell).to_have_attribute('data-studio-view','finalize')
        expect(page.locator('[data-finalize="status"]')).to_contain_text('Source ready')
        open_inspect();action('reuse-parameters').click();closed()
        expect(shell).to_have_attribute('data-studio-view','generate')
        expect(page.locator('[data-role="positive"]')).to_have_value('cinematic lighting, portrait 32, cinematic ink style')
        view('finalize');open_inspect();action('use-as-init').click();closed()
        expect(shell).to_have_attribute('data-studio-view','generate')
        expect(page.locator('[data-role="init-label"]')).to_contain_text('swarm-output-32.png')
        open_inspect();action('edit-artwork').click();closed()
        expect(shell).to_have_attribute('data-studio-view','edit')
        expect(page.locator('[data-edit="meta"]')).to_contain_text(f'{size[0]} × {size[1]}')
        # A picker still owns its selection until confirmation.
        page.locator('[data-edit="pick"][aria-label="Choose library image"]').click();expect(library).to_be_visible()
        page.locator('.ss-library-output-button').first.click()
        expect(library).to_be_visible()
        page.locator('[data-action="confirm-library-pick"]').click();expect(library).to_be_hidden()
        view('generate');open_inspect();action('edit-region').click();closed()
        expect(page.locator('.ss-inpaint-dialog')).to_be_visible()
        page.locator('.ss-inpaint-dialog').evaluate('el=>el.close()')
        open_inspect();action('upscale-output').click();closed()
        expect(page.locator('.ss-upscale-dialog')).to_be_visible()
        page.locator('.ss-upscale-dialog [data-upscale="cancel"]').click()
        # Non-navigation actions still keep the inspector and library visible.
        open_inspect();action('inspector-show-prompt').click() if action('inspector-show-prompt').is_visible() else inspector.locator('[data-inspector-tab="prompt"]').click()
        expect(inspector).to_be_visible();expect(library).to_be_visible()
        action('close-inspector').click();page.locator('[data-role="library-close"]').click()
        assert not page.evaluate('window.__navigationRequests.some(m=>["generate","upscale_output","finalize_stage"].includes(m.type))'),'navigation must not dispatch render jobs'
        page.locator('[data-action="close-studio"]').first.click()
        geometry=page.locator('.ss-launcher-actions').evaluate('''grid=>{const buttons=[...grid.querySelectorAll('button')];const theater=buttons.find(b=>b.textContent.includes('Story Theater'));return {grid:grid.getBoundingClientRect().width,theater:theater.getBoundingClientRect().width,visuals:grid.querySelector('.ss-launcher-visuals-button').getBoundingClientRect().width}}''')
        assert geometry['grid']>0 and abs(geometry['grid']-geometry['theater'])<=1 and abs(geometry['theater']-geometry['visuals'])<=1,geometry
        assert not errors,errors
        print(f'Library inspector navigation + picker + Theater full width {width}px PASS',flush=True)
        page.close()
    browser.close()
