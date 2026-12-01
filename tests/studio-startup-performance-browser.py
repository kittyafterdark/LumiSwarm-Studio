"""Compiled-frontend cold startup and staged inventory tests, using a gated mock host."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
base=(ROOT/'tests/ui-harness.html').read_text()
bundle=(ROOT/'dist/frontend.js').read_text().replace('</script','<\\/script')
fixture=base.replace('import { setup } from "../dist/frontend.js"',bundle)

def replace(a,b):
    global fixture
    assert fixture.count(a)==1,(a,fixture.count(a))
    fixture=fixture.replace(a,b)

replace('      sendToBackend(message) {','''      sendToBackend(message) {
        window.__requests.push(structuredClone(message));''')
replace('''        } else if (message.type === "load_connection") {
          later({ type: "connection_result",''','''        } else if (message.type === "load_connection") {
          window.__connection = { message, result: { type: "connection_result",''')
replace('''            hasMetadataToken: false,
          }})
        } else if (message.type === "preview")''','''            hasMetadataToken: false,
          } } };
          window.__catalog = window.__connection.result.data.swarmOptions.workflows;
          if(message.deferWorkflows) {
            window.__connection.result.data.swarmOptions.workflows = [];
            window.__connection.result.data.swarmOptions.workflowCatalogDeferred = true;
          }
        } else if (message.type === "list_connection_workflows") {
          window.__workflowRequest = message;
        } else if (message.type === "preview")''')
replace('''        } else if (message.type === "list_library_outputs") {
          later({ type: "library_outputs_result", requestId: message.requestId, data: {
            outputs: historyOutputs,
            total: historyOutputs.length,
            folders: outputFolders,
          }})''','''        } else if (message.type === "list_library_outputs") {
          window.__inventoryRequest = message;''')
replace('''    setup(ctx)
    drawerRoot.querySelector("button").click()''','''    window.__requests = [];
    window.__emit = payload => handlers.forEach(handler=>handler(payload));
    window.__page = (offset, count, id=window.__inventoryRequest.requestId) => window.__emit({type:"library_outputs_page",requestId:id,data:{offset,outputs:historyOutputs.slice(offset,offset+count),total:historyOutputs.length,...(offset===0?{folders:outputFolders}:{})}});
    window.__finish = (received=historyOutputs.length,id=window.__inventoryRequest.requestId) => window.__emit({type:"library_outputs_result",requestId:id,data:{incremental:true,received,total:historyOutputs.length,folders:outputFolders}});
    window.__fail = () => window.__emit({type:"studio_error",operation:"list_library_outputs",requestId:window.__inventoryRequest.requestId,error:"Fixture: listing interrupted"});
    window.__releaseConnection=()=>window.__emit(window.__connection.result);
    window.__releaseCatalog=()=>window.__emit({type:"connection_workflows_result",requestId:window.__workflowRequest.requestId,data:{connectionId:"swarm-1",workflows:window.__catalog}});
    historyOutputs[0].studioMetadata.workflow = "Studio/Inpaint Detail";
    setup(ctx)
    Array.from(drawerRoot.querySelectorAll("button")).find(b=>b.textContent.trim()==="Library").click()''')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
        page.set_default_timeout(10000)
        errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_content(fixture)
        shell=page.locator('.ss-shell');lib=page.locator('[data-role="output-library"]');status=page.locator('[data-role="library-inventory-status"]');folders=page.locator('[data-role="library-folder-grid"]')
        card=folders.locator('.ss-library-folder-card[data-folder-id=""]')
        expect(lib).to_be_visible();expect(page.locator('[data-role="connection"]')).to_have_value('swarm-1')
        page.wait_for_function('window.__inventoryRequest?.incremental===true')
        assert page.evaluate('window.__requests.filter(m=>m.type==="bootstrap").every(m=>m.deferModels===true)')
        assert page.evaluate('window.__requests.filter(m=>m.type==="load_connection").length===0')
        assert shell.locator('[data-deferred-surface]').count()==7
        initial_nodes=shell.locator('*').count()
        # First page paints while later pages remain held. This is a controlled
        # availability test, not a live provider timing benchmark.
        page.evaluate('window.__page(0,10)');expect(card).to_contain_text('10 images');expect(status).to_contain_text('10/32 loaded');expect(status).to_contain_text('partial results')
        card.click();expect(page.locator('[data-role="library-count"]')).to_have_text('10 images')
        expect(page.locator('[data-action="toggle-library-selection"]')).to_be_disabled()
        page.evaluate('window.__page(10,10)');expect(page.locator('[data-role="library-count"]')).to_have_text('20 images')
        # Malformed terminal response must not commit partial data.
        page.evaluate('window.__finish(32)');expect(status).to_contain_text('incomplete')
        expect(page.locator('[data-action="toggle-library-selection"]')).to_be_disabled()
        # Reopen via close starts renderer discovery only now.
        page.locator('[data-role="library-close"]').click()
        page.wait_for_function('window.__connection?.message.deferWorkflows===true')
        assert page.evaluate('window.__connection.message.reuseCatalog===true')
        expect(page.locator('[data-action="generate"]').first).to_be_disabled()
        page.evaluate('window.__releaseConnection()')
        expect(page.locator('[data-role="model"]')).to_have_value('anima-semi-v10.safetensors')
        assert page.evaluate('!window.__workflowRequest')
        page.locator('[data-action="open-output-library"]').first.click();expect(lib).to_be_visible()
        page.evaluate('window.__page(0,10);window.__page(10,22);window.__finish()')
        expect(card).to_contain_text('32 images')
        # Warm refresh holds a full snapshot and rejects stale pages.
        page.locator('[data-role="library-close"]').click();page.locator('[data-action="open-output-library"]').first.click()
        expect(card).to_contain_text('32 images');page.evaluate('window.__old=window.__inventoryRequest.requestId;window.__page(0,5)');expect(status).to_contain_text('showing previous results');expect(card).to_contain_text('32 images')
        page.evaluate('window.__fail()');expect(status).to_contain_text('Showing previous inventory');expect(card).to_contain_text('32 images')
        page.locator('[data-role="library-close"]').click();page.locator('[data-action="open-output-library"]').first.click()
        page.evaluate('window.__page(0,10,window.__old);window.__finish(10,window.__old);window.__page(0,32);window.__finish()');expect(card).to_contain_text('32 images')
        # A recorded workflow must survive reuse even though no catalog was loaded.
        card.click();page.locator('.ss-library-output-button').first.click()
        expect(page.locator('[data-role="inspector"]')).to_be_visible()
        page.locator('[data-role="inspector"] [data-action="reuse-parameters"]').click()
        page.wait_for_function('!!window.__workflowRequest')
        select=page.locator('[data-role="workflow-select"]')
        expect(select).to_have_value('Studio/Inpaint Detail')
        page.evaluate('window.__releaseCatalog()')
        page.wait_for_function('window.__requests.some(m=>m.type==="load_swarm_workflow"&&m.name==="Studio/Inpaint Detail")')
        expect(page.locator('[data-role="workflow-modal"]')).to_be_visible()
        page.locator('[data-role="workflow-modal"] [data-action="close-workflow-setup"]').first.click()
        expect(select).to_have_value('Studio/Inpaint Detail')
        assert shell.locator('[data-deferred-surface]').count()==6
        # A newly constructed full Studio requests reuse of the backend catalog.
        page.evaluate('window.__priorConnection=window.__connection.message.requestId')
        page.locator('[data-action="close-studio"]').click()
        expect(shell).not_to_be_visible()
        page.evaluate('document.querySelector("#drawer button").click()')
        page.wait_for_function('window.__connection.message.requestId!==window.__priorConnection')
        assert page.evaluate('window.__connection.message.reuseCatalog===true')
        page.evaluate('window.__connection.result.data.cachedCatalog=true;window.__releaseConnection()')
        expect(page.locator('[data-role="run-status"]')).to_contain_text('Loaded workflow')
        assert not errors,errors
        print(f'Startup {width}px PASS: {initial_nodes} initial shell nodes; seven deferred dialogs; cold partial, failed and warm inventory; saved workflow reuse',flush=True)
        page.close()
    browser.close()
