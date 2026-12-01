"""Expression usage tags, filters, across-page selection and guarded deletion."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(ROOT/'dist/frontend.js').read_text().replace('</script','<\\/script'))
fixture=fixture.replace('    setup(ctx)\n','''    const source=historyOutputs[0];
    const used=[{id:'usage-current',castUsage:'cast'},{id:'usage-original',castUsage:'original'},{id:'usage-unknown',castUsage:'unchecked'},...Array.from({length:25},(_,i)=>({id:`usage-old-${i}`,castUsage:'unused'}))].map(row=>({...source,...row,original_filename:row.id+'.png'}));
    historyOutputs=used.concat(historyOutputs);
    outputFolders.push({id:'cast:usage',name:'Usage test wardrobe',imageIds:used.map(row=>row.id)});
    window.__usageRequests=[];
    setup(ctx)
''')
fixture=fixture.replace('sendToBackend(message) {','sendToBackend(message) {\n        window.__usageRequests.push(message);')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
        page.set_default_timeout(8000)
        errors=[];dialogs=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def confirm(dialog):
            dialogs.append(dialog.message);dialog.accept()
        page.on('dialog',confirm)
        page.set_content(fixture)
        expect(page.locator('[data-role="connection"]')).to_have_value('swarm-1')
        page.locator('[data-action="open-output-library"]').first.click()
        page.locator('[data-folder-id="__studio_expression_folders__"]').click()
        page.locator('[data-folder-id="cast:usage"]').click()
        usage=page.locator('[data-role="library-usage"]')
        grid=page.locator('[data-role="library-grid"]')
        expect(usage).to_be_visible()
        def tags(label):return grid.locator(f'[data-usage="{label}"]')
        for status,label in [('cast','Cast asset'),('original','Original'),('unchecked','Unchecked')]:
            usage.select_option(status);expect(tags(status)).to_have_count(1);expect(tags(status)).to_have_text(label)
        usage.select_option('cast')
        page.locator('[data-action="toggle-library-selection"]').click()
        page.locator('[data-role="library-output-check"]').check()
        expect(page.locator('[data-action="bulk-delete-outputs"]')).to_be_disabled()
        usage.select_option('unchecked')
        page.locator('[data-role="library-output-check"]').check()
        expect(page.locator('[data-action="bulk-delete-outputs"]')).to_be_disabled()
        usage.select_option('unused')
        expect(page.locator('[data-role="library-selection-count"]')).to_have_text('0 selected')
        matching=page.locator('[data-action="select-library-matching"]')
        expect(matching).to_have_text('Select 25 matching')
        matching.click()
        expect(page.locator('[data-role="library-selection-count"]')).to_have_text('25 selected')
        delete=page.locator('[data-action="bulk-delete-outputs"]')
        expect(delete).to_be_enabled();delete.click()
        request=page.evaluate('window.__usageRequests.filter(m=>m.type==="bulk_delete_outputs").at(-1)')
        assert request['expressionFolderId']=='cast:usage'
        assert len(request['imageIds'])==25 and set(request['expectedUsage'].values())=={'unused'}
        assert 'not a host-wide audit' in dialogs[-1]
        expect(grid.locator('.ss-empty')).to_contain_text('No images match this usage filter')
        usage.select_option('original');matching.click();delete.click()
        assert 'source-based refinement' in dialogs[-1]
        request=page.evaluate('window.__usageRequests.filter(m=>m.type==="bulk_delete_outputs").at(-1)')
        assert request['expectedUsage']=={'usage-original':'original'}
        usage.select_option('all');expect(tags('cast')).to_have_count(1);expect(tags('unchecked')).to_have_count(1)
        page.locator('[data-action="library-back"]').click();page.locator('[data-action="library-expression-back"]').click()
        page.locator('[data-folder-id="character:char-1"]').click();expect(usage).to_be_hidden();expect(grid.locator('.ss-library-usage-tag')).to_have_count(0)
        assert not errors,errors
        print(f'Expression usage {width}px PASS',flush=True)
        page.close()
    browser.close()
