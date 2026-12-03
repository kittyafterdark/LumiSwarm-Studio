"""Capture current README screens using the compiled Studio and isolated demo data.

Uses Chromium + Python Playwright + Pillow, as existing browser fixtures do.
No Lumiverse, GPU, provider calls, or account data. Browser module/asset loading is
inlined for compatibility with environments that prohibit localhost navigation.
The actual Academy preview also works as a standalone static module page.
"""
import base64, io, json, os, re, sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
ACADEMY = ROOT / 'docs/academy'
OUT = ROOT / 'docs/readme/current'
OUT.mkdir(parents=True, exist_ok=True)
BUNDLE = (ROOT / 'dist/frontend.js').read_text('utf8')
ASSETS = {p.stem: p.read_bytes() for p in (ACADEMY / 'assets').glob('*.webp')}
ART = {k: 'data:image/webp;base64,' + base64.b64encode(v).decode() for k, v in ASSETS.items()}
# Real, previously supplied inline artwork is kept separate from scenery.
for name in ('inline-midnight-ramen','inline-lockers','inline-sofa'):
    ASSETS[name]=(ROOT/'docs/readme/gallery'/f'{name}.webp').read_bytes()
    ART[name]='data:image/webp;base64,'+base64.b64encode(ASSETS[name]).decode()

def inline_module(text):
    return '<script type="module">'+text.replace('</script','<\\/script')+'</script>'

def academy_markup():
    doc=(ACADEMY/'index.html').read_text('utf8')
    # Inline only the static loader for offline Chromium. Reject actual network in tests.
    doc=doc.replace("script-src 'self';","script-src 'unsafe-inline';")
    doc=doc.replace('<link rel="stylesheet" href="academy.css">','<style>'+(ACADEMY/'academy.css').read_text()+'</style>')
    for k,v in ART.items():doc=doc.replace('assets/'+k+'.webp',v)
    scene=(ACADEMY/'scene.mjs').read_text().replace('export ','').replace('new URL(`assets/${name}.webp`, import.meta.url).href','ACADEMY_ART[name]')
    tour='\n'.join(l for l in (ACADEMY/'tour.mjs').read_text().splitlines() if not l.startswith('import '))
    needle="const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('tour.css',import.meta.url).href;root.append(link);"
    assert needle in tour
    tour=tour.replace(needle,"const link=document.createElement('style');link.textContent="+json.dumps((ACADEMY/'tour.css').read_text())+";root.append(link);")
    return doc.replace('<script type="module" src="tour.mjs"></script>',inline_module(BUNDLE.rsplit('export {',1)[0]+'\nconst ACADEMY_ART='+json.dumps(ART)+';\n'+scene+'\n'+tour))

# Existing Studio UI test harness supplies renderer metadata and host-modal semantics.
# The additional responses below are scoped, read-only demo fixtures, not a provider.
STUDIO_MOCK=(ACADEMY / 'studio-host-fixture.mjs').read_text('utf8')
DEMO_DATA=(ACADEMY / 'studio-data-fixture.mjs').read_text('utf8')

def studio_markup():
    doc=(ROOT/'tests/ui-harness.html').read_text('utf8')
    doc=doc.replace('<head>','<head><base href="http://studio.local/">',1)
    doc=doc.replace('import { setup } from "../dist/frontend.js"', BUNDLE.replace('</script','<\\/script')+'\nconst ACADEMY_ART='+json.dumps(ART)+';')
    doc=doc.replace('sendToBackend(message) {','sendToBackend(message) {\n'+STUDIO_MOCK)
    doc=doc.replace('    setup(ctx)\n    drawerRoot.querySelector("button").click()',DEMO_DATA)
    # Use a real current mock catalog, but no branding implying a connected renderer.
    doc=doc.replace('Local SwarmUI','Demo renderer · SwarmUI')
    doc=doc.replace('images: true, chats: true','images: true, chats: true, chatMutation: true')
    doc=doc.replace('width: 768, height: 1152','width: 1536, height: 864')
    return doc

def route_assets(route):
    url=route.request.url
    if '/api/v1/images/academy-' in url:
        key=url.split('/api/v1/images/academy-',1)[-1].split('?',1)[0].split('/',1)[0]
        if key in ASSETS:
            route.fulfill(content_type='image/webp',body=ASSETS[key]);return
    route.abort()

def screenshot(page,name):
    page.wait_for_timeout(180)
    raw=page.screenshot(animations='disabled')
    with Image.open(io.BytesIO(raw)) as img:img.convert('RGB').save(OUT/(name+'.webp'),'WEBP',quality=93,method=5)
    print('Captured',name,flush=True)

def check_guide(page,width,height):
    guide=page.locator('.academy-guide');expect(guide).to_be_visible()
    box=guide.bounding_box();assert box and box['x']>=-1 and box['y']>=-1 and box['x']+box['width']<=width+1 and box['y']+box['height']<=height+1,box
    assert page.locator('.academy-spotlight').is_visible()

def capture_theater(browser):
    for width,height in [(1440,900),(390,844),(320,640)]:
        page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce',has_touch=width<500)
        page.route('**/*',route_assets);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content(academy_markup(),wait_until='domcontentloaded');page.set_default_timeout(6000)
        page.locator('#start').click();expect(page.locator('.native-quote')).to_contain_text('Why did you')
        actor=page.locator('.stagecraft-actors [data-actor-id="member:katsuki"] img')
        expect(actor).to_have_attribute('alt','Katsuki Bakugo · neutral')
        assert actor.get_attribute('src')==ART['katsuki-neutral']
        page.wait_for_timeout(100);check_guide(page,width,height)
        page.locator('[data-tour-action=next]').click();expect(page.locator('[data-count]')).to_have_text('2 / 4');expect(page.locator('.native-quote')).to_contain_text('Plus Ultra Mega-Smash');expect(page.locator('.academy-step')).to_have_text('2 / 4');page.wait_for_timeout(100)
        assert page.locator('.stagecraft-actors [data-visible=true]').count()==2
        assert actor.get_attribute('src')==ART['katsuki-neutral'];check_guide(page,width,height)
        if width==1440:screenshot(page,'academy-desktop')
        page.locator('[data-tour-action=next]').click();expect(page.locator('[data-count]')).to_have_text('3 / 4');expect(page.locator('.native-quote')).to_contain_text('Raccoon Eyes');expect(actor).to_have_attribute('alt','Katsuki Bakugo · curiosity');assert actor.get_attribute('src')==ART['katsuki'];assert page.locator('.stagecraft-actors [data-visible=true]').count()==2
        page.wait_for_timeout(100);check_guide(page,width,height)
        if width==1440:screenshot(page,'academy-expression-change')
        elif width==390:screenshot(page,'academy-mobile')
        page.locator('[data-tour-action=next]').click();expect(page.locator('[data-count]')).to_have_text('4 / 4');expect(page.locator('.prose')).to_contain_text('Sunlight');page.wait_for_timeout(100);check_guide(page,width,height)
        page.locator('[data-tour-action=back]').click();expect(page.locator('[data-count]')).to_have_text('3 / 4')
        page.locator('[data-tour-action=back]').click();expect(page.locator('[data-count]')).to_have_text('2 / 4');assert actor.get_attribute('src')==ART['katsuki-neutral']
        page.locator('[data-tour-action=skip]').click();expect(page.locator('.academy-tour')).to_have_count(0)
        assert page.locator('.shell').get_attribute('inert') is None
        page.locator('[data-action=exit]').first.click();page.locator('#explore').click();expect(page.locator('[data-count]')).to_have_text('2 / 4')
        if width==1440:
            screenshot(page,'theater-dialogue');page.locator('[data-action=next]').click();expect(page.locator('.native-quote')).to_contain_text('Raccoon Eyes');screenshot(page,'theater-katsuki')
            page.locator('[data-action=next]').click();expect(page.locator('.prose')).to_contain_text('Sunlight');screenshot(page,'theater-narration');page.locator('[data-action=back]').click()
            page.locator('[data-action=settings]').click();page.locator('[data-action=art]').click();page.locator('[data-art-tab=looks]').click();screenshot(page,'theater-looks')
            page.locator('[data-art-tab=effects]').click();page.locator('[data-stage-tab=lighting]').click();screenshot(page,'theater-lighting')
            page.locator('[data-stage-tab=scenery]').click();screenshot(page,'theater-scenery')
            page.locator('[data-action=panel-close]').click();page.locator('[data-action=backlog]').click();screenshot(page,'theater-index')
        elif width==390:screenshot(page,'theater-mobile')
        page.locator('[data-action=exit]').first.click();page.locator('#start').click();expect(page.locator('.academy-step')).to_have_text('1 / 4')
        page.keyboard.press('ArrowRight');expect(page.locator('[data-count]')).to_have_text('1 / 4')
        for _ in range(4):page.locator('[data-tour-action=next]').click()
        expect(page.locator('.academy-tour')).to_have_count(0);expect(page.locator('#lesson-status')).to_have_text('Lesson complete. Revisit anytime.')
        page.locator('[data-action=exit]').first.click();page.locator('#start').click();page.keyboard.press('Escape');expect(page.locator('.academy-tour')).to_have_count(0)
        assert not errors,errors
        page.close();print('Academy',width,'PASS',flush=True)

def capture_studio(browser):
    for width,height in [(1440,900),(390,844)]:
        page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce',has_touch=width<500)
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.route('**/*',route_assets);page.set_default_timeout(7000)
        page.set_content(studio_markup(),wait_until='domcontentloaded');expect(page.locator('.ss-shell')).to_be_visible();expect(page.locator('[data-role=connection]')).to_have_value('swarm-1')
        page.wait_for_function('window.demoStudio?.connectionHydrated===true')
        page.evaluate("demoSelect('cafe');demoStudio.loadTaggedPrompt('scenery, no humans, cozy cafe interior, warm sunlight, wooden counter, wide establishing shot','people, blurry, low quality')")
        expect(page.locator('[data-role=preview-image]')).to_be_visible();screenshot(page,'generate'+('-mobile' if width<500 else ''))
        def view(name):page.locator(f'[data-action=studio-view][data-view={name}]').click()
        if width==1440:
            view('styles');screenshot(page,'styles');view('generate')
            view('cast');page.locator('.cast-card[data-id=academy-cast]').click();expect(page.locator('.member-profile h2')).to_have_text('Mina Ashido');screenshot(page,'cast')
            page.locator('[data-cast-action=backgrounds]').click();expect(page.locator('.cast-background-tile')).to_have_count(1);screenshot(page,'backgrounds')
            page.locator('[data-cast-action=background-variants]').first.click();expect(page.locator('.cast-location-variant')).to_have_count(8);screenshot(page,'location-variants')
            page.locator('#ss-cast-dialog').get_by_role('button',name='Back',exact=True).click();page.locator('[data-cast-action=background-generate]').click();page.locator('[name=name]').fill('The café');page.locator('[name=key]').fill('cafe');page.locator('[name=prompt]').fill('scenery, no humans, cozy cafe interior, warm sunlight, wooden counter');screenshot(page,'background-workshop')
            page.locator('#ss-cast-dialog [data-cast-action=close-dialog]').first.click()
            # Member Atelier preview with actual image and a valid location.
            page.locator('[data-cast-action=member-tab][data-tab=presentation]').click();page.locator('[data-cast-action=open-presentation-modal]').click();expect(page.locator('#ss-cast-dialog')).to_be_visible();screenshot(page,'atelier');page.locator('#ss-cast-dialog [data-cast-action=close-dialog]').first.click()
        view('edit');page.locator('[data-edit=file]').set_input_files({'name':'Mina - Curiosity.webp','mimeType':'image/webp','buffer':ASSETS['mina']});page.wait_for_function('document.querySelector("[data-edit=meta]")?.textContent.includes("1024 × 1536")');page.wait_for_function('document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"')
        page.locator('[data-drawer=layers]').click();page.locator('[data-op=layer-add]').click();screenshot(page,'edit-layers'+('-mobile' if width<500 else ''))
        if width==1440:
            page.locator('[data-drawer=tool]').click();page.locator('[data-tool=brush]').click();screenshot(page,'edit-brush');
            page.locator('[data-tool=pen]').click();screenshot(page,'edit-pen')
            # Use a saved source and built-in recipe, without running any fake AI stages.
            page.evaluate("demoSelect('mina');demoStudio.openFinalize(demoStudio.state.currentImage)");expect(page.locator('[data-finalize=recipe]')).to_be_visible();page.locator('[data-finalize=recipe] option',has_text='Portrait finishing').wait_for(state='attached');page.locator('[data-finalize=recipe]').select_option(label='Portrait finishing');screenshot(page,'finalize')
            page.evaluate("demoStudio.openFolderExpressions({member:demoCast.members.find(m=>m.id==='mina'),save:async()=>{},publish:async()=>{}})");dialog=page.locator('.ss-expression-dialog');expect(dialog).to_be_visible();dialog.get_by_role('button',name='Enhance',exact=True).click();dialog.get_by_role('combobox',name='Processing recipe').select_option('Portrait finishing');screenshot(page,'expression-finalize');dialog.get_by_role('button',name='Close',exact=True).first.click()
        page.locator('[data-action=open-output-library]').first.click();expect(page.locator('[data-role=output-library]')).to_be_visible();expect(page.locator('[data-folder-id="__studio_expression_folders__"]')).to_be_visible();screenshot(page,'library'+('-mobile' if width<500 else ''))
        page.locator('[data-folder-id="__studio_expression_folders__"]').click();expect(page.locator('[data-folder-id="cast:academy-mina"]')).to_be_visible();screenshot(page,'library-expressions'+('-mobile' if width<500 else ''))
        page.locator('[data-folder-id="cast:academy-mina"]').click();expect(page.locator('[data-usage=cast]').first).to_be_visible();screenshot(page,'library-usage'+('-mobile' if width<500 else ''))
        assert not errors,errors
        page.close();print('Studio',width,'PASS',flush=True)

def main():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
        try:
            if os.environ.get('ACADEMY_CAPTURE')!='studio':capture_theater(browser)
            if os.environ.get('ACADEMY_CAPTURE')!='theater':capture_studio(browser)
        finally:browser.close()
if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='--preview':Path(sys.argv[2]).write_text(academy_markup(),encoding='utf8')
    else:main()
