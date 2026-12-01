"""Virtual Cast expression parent through the compiled Library and mock host."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
fixture = (ROOT/'tests/ui-harness.html').read_text().replace(
    'import { setup } from "../dist/frontend.js"',
    (ROOT/'dist/frontend.js').read_text().replace('</script', '<\\/script'))
needle = '    setup(ctx)\n'
assert fixture.count(needle) == 1
fixture = fixture.replace(needle, '''    const managed = [
      {id:'cast:shoto', name:'BNHA · Shoto', imageIds:['image-32','image-31','missing-image']},
      {id:'cast:shoto:patrol', name:'BNHA · Shoto · Patrol', imageIds:['image-31','image-30']},
      {id:'cast:katsuki', name:'BNHA · Katsuki', imageIds:['image-29']},
      {id:'cast-group:bnha', name:'BNHA export', imageIds:['image-32','image-29']},
    ];
    outputFolders.push(...managed,
      {id:'cast-background-assets',name:'Background Assets',imageIds:['image-24']},
      {id:'cast-backgrounds:bnha',name:'BNHA · Backgrounds',imageIds:['image-23']},
      {id:'custom-expressions',name:'Expressions I made manually',imageIds:['image-22']});
    window.__folderRequests = [];
    window.__removeExpressionFolders = () => {
      outputFolders = outputFolders.filter(f=>!managed.some(m=>m.id===f.id));
      handlers.forEach(handler=>handler({type:'output_folders_result',data:outputFolders}));
    };
    setup(ctx)
''')
needle = 'sendToBackend(message) {'
assert fixture.count(needle) == 1
fixture = fixture.replace(needle, needle + '\n        window.__folderRequests.push(message);')
GROUP='__studio_expression_folders__'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
        page.set_default_timeout(8000)
        errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_content(fixture)
        expect(page.locator('[data-role="connection"]')).to_have_value('swarm-1')
        page.locator('[data-action="open-output-library"]').first.click()
        grid=page.locator('[data-role="library-folder-grid"]')
        library=page.locator('[data-role="output-library"]')
        search=page.locator('[data-role="library-folder-search"]')
        crumb=page.locator('[data-role="library-expression-breadcrumb"]')
        def card(id):return grid.locator(f'.ss-library-folder-card[data-folder-id="{id}"]')
        expect(card(GROUP)).to_contain_text('4 folders · 4 images')
        assert grid.locator('[data-folder-id^="cast:"]').count()==0
        assert grid.locator('[data-folder-id^="cast-group:"]').count()==0
        for id in ('character:char-1','cast-background-assets','cast-backgrounds:bnha','custom-expressions','favorites','__unfiled__',''):
            expect(card(id)).to_be_visible()
        expect(crumb).to_be_hidden()
        # Root search discovers matching descendants without leaking leaf cards.
        search.fill('patrol')
        expect(card(GROUP)).to_be_visible()
        expect(grid.locator('.ss-library-folder-card')).to_have_count(1)
        card(GROUP).click()
        expect(crumb).to_be_visible()
        expect(card('cast:shoto:patrol')).to_contain_text('2 images')
        expect(grid.locator('.ss-library-folder-card')).to_have_count(1)
        expect(grid.locator('[data-action="create-output-folder"]')).to_have_count(0)
        search.fill('')
        expect(grid.locator('.ss-library-folder-card')).to_have_count(4)
        expect(card('cast:shoto')).to_contain_text('2 images')
        expect(card('cast-group:bnha')).to_contain_text('2 images')
        card('cast:shoto:patrol').click()
        expect(library).to_have_attribute('data-view','folder')
        expect(page.locator('[data-role="library-title"]')).to_have_text('BNHA · Shoto · Patrol')
        expect(page.locator('[data-role="library-count"]')).to_have_text('2 images')
        expect(page.locator('[data-role="library-folder-back-label"]')).to_have_text('Expressions')
        expect(page.locator('[data-role="library-output-check"]')).to_have_count(2)
        assert set(page.locator('[data-role="library-output-check"]').evaluate_all('nodes=>nodes.map(n=>n.dataset.imageId)'))=={'image-30','image-31'}
        page.locator('[data-action="library-back"]').click()
        expect(crumb).to_be_visible()
        expect(grid.locator('.ss-library-folder-card')).to_have_count(4)
        page.locator('[data-action="library-expression-back"]').click()
        expect(card(GROUP)).to_be_visible()
        expect(crumb).to_be_hidden()
        # Unrelated folders keep their original back route.
        card('cast-backgrounds:bnha').click()
        expect(page.locator('[data-role="library-folder-back-label"]')).to_have_text('Folders')
        page.locator('[data-action="library-back"]').click()
        expect(card(GROUP)).to_be_visible()
        card(GROUP).click()
        # A host refresh can remove every child while the parent is open.
        page.evaluate('window.__removeExpressionFolders()')
        expect(grid).to_contain_text('No expression folders yet.')
        expect(crumb).to_be_visible()
        page.locator('[data-action="library-expression-back"]').click()
        expect(card(GROUP)).to_have_count(0)
        expect(card('custom-expressions')).to_be_visible()
        assert not page.evaluate(f'window.__folderRequests.some(m=>m.folderId==="{GROUP}" || m.type==="create_output_folder" || m.type==="delete_output_folder")')
        assert not errors,errors
        print(f'Nested expression folders {width}px PASS',flush=True)
        page.close()
    browser.close()
