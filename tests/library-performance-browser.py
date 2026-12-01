"""Large-library cold/warm/hidden regression through the compiled UI and mock Spindle host."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(os.environ.get('STUDIO_SOURCE', ROOT))
BENCH_ONLY = os.environ.get('STUDIO_PERF_BENCH_ONLY') == '1'
fixture = (ROOT/'tests/ui-harness.html').read_text().replace(
    'import { setup } from "../dist/frontend.js"',
    (SOURCE/'dist/frontend.js').read_text().replace('</script', '<\\/script'))
needle = '''        } else if (message.type === "list_library_outputs") {
          later({ type: "library_outputs_result", requestId: message.requestId, data: {
            outputs: historyOutputs,
            total: historyOutputs.length,
            folders: outputFolders,
          }})'''
assert fixture.count(needle) == 1
fixture = fixture.replace(needle, '''        } else if (message.type === "list_library_outputs") {
          window.__libraryRequests.push(message.requestId)''')
fixture = fixture.replace('    setup(ctx)\n', '''    window.__libraryRequests = [];
    window.__inventory = Array.from({length: 5001}, (_, i) => ({id: `perf-${i}`, url: historyOutputs[0].url, original_filename:`perf-${i}.png`, studioMetadata: null}));
    window.__folders = Array.from({length: 60}, (_, i) => ({id:`perf-folder-${i}`, name:`Perf folder ${i}`, imageIds: Array.from({length: 350}, (_, j)=>`perf-${(i*83+j)%5001}`)}));
    window.__releaseLibrary = (count=5001) => {
      const payload = {type:'library_outputs_result', requestId:window.__libraryRequests.at(-1), data:{outputs:window.__inventory.slice(0,count), total:count, folders:window.__folders}};
      const start=performance.now(); handlers.forEach(handler=>handler(payload)); return performance.now()-start;
    };
    setup(ctx)
''')
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'), headless=True, args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page = browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
        page.set_default_timeout(10000)
        errors=[]; page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_content(fixture)
        expect(page.locator('.ss-shell')).to_be_visible()
        expect(page.locator('[data-role="connection"]')).to_have_value('swarm-1')
        lib=page.locator('[data-role="output-library"]')
        folders=page.locator('[data-role="library-folder-grid"]')
        all_card=folders.locator('.ss-library-folder-card[data-folder-id=""]')
        def open_library():
            page.locator('[data-action="open-output-library"]').first.click()
            expect(lib).to_be_visible()
        open_library()
        page.wait_for_function('window.__libraryRequests.length===1')
        if not BENCH_ONLY:
            expect(folders).to_contain_text('Loading Lumiverse outputs')
        samples=[page.evaluate('window.__releaseLibrary()') for _ in range(4)]
        expect(all_card).to_contain_text('5001 images')
        expect(folders.locator('.ss-library-folder-card[data-folder-id="perf-folder-59"]')).to_contain_text('350 images')
        if not BENCH_ONLY:
            assert folders.locator('img[loading="lazy"]').count()>0
            # Closing the overlay must not rebuild its hidden DOM in response to a refresh.
            page.locator('[data-role="library-close"]').click()
            expect(lib).to_be_hidden()
            page.evaluate('window.__previousFolder = document.querySelector("[data-role=library-folder-grid] .ss-library-folder-card[data-folder-id=\\"\\"]")')
            page.evaluate('window.__releaseLibrary(5000)')
            assert page.evaluate('window.__previousFolder===document.querySelector("[data-role=library-folder-grid] .ss-library-folder-card[data-folder-id=\\"\\"]")')
            # Reopen from the latest in-memory inventory, before the held host response.
            open_library()
            page.wait_for_function('window.__libraryRequests.length===2')
            expect(all_card).to_contain_text('5000 images')
            page.evaluate('window.__releaseLibrary()')
            expect(all_card).to_contain_text('5001 images')
            all_card.click()
            expect(page.locator('[data-role="library-count"]')).to_have_text('5001 images')
            expect(page.locator('.ss-library-output-button').first).to_be_visible()
            assert page.locator('.ss-library-output-button img[loading="lazy"]').count()>0
        assert not errors, errors
        print(f'Library {width}px: 5001 images, 60 folders, response + landing DOM median {sorted(samples)[len(samples)//2]:.1f} ms' + (' (benchmark only)' if BENCH_ONLY else ' PASS'),flush=True)
        page.close()
    browser.close()
