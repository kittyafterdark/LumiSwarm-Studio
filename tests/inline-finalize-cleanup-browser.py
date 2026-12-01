"""Compiled Studio/Locket cleanup receipt; no GPU or destructive host calls."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',(ROOT/'dist/frontend.js').read_text().replace('</script','<\\/script'))
anchor='    setup(ctx)'
assert fixture.count(anchor)==1
fixture=fixture.replace(anchor,'''    window.fixtureCleanup = () => {
      const draft=historyOutputs.find(o=>o.id==='image-32'), final=historyOutputs.find(o=>o.id==='image-31');
      handlers.forEach(h=>h({type:'tagged_generation_result',data:{result:{imageId:draft.id,imageUrl:draft.url},record:draft.studioMetadata}}));
      historyOutputs=historyOutputs.filter(o=>!['image-32','image-30'].includes(o.id));
      outputFolders=outputFolders.map(f=>({...f,imageIds:f.imageIds.filter(id=>!['image-32','image-30'].includes(id))}));
      handlers.forEach(h=>h({type:'inline_finalize_completed',data:{draftId:draft.id,finalId:final.id,finalUrl:final.url,deletedIds:['image-32','image-30'],record:final.studioMetadata}}));
      return final.url;
    };
    setup(ctx)''')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(fixture)
  expect(page.locator('[data-role="connection"]')).to_have_value('swarm-1');final=page.evaluate('fixtureCleanup()');expect(page.locator('[data-role="preview-image"]')).to_have_attribute('src',final);expect(page.locator('[data-role="output-label"]')).to_have_text('Finalized illustration');page.locator('[data-action="close-studio"]').first.click();expect(page.locator('[data-role="mini-image"]')).to_have_attribute('src',final);assert not errors,errors;print(f'PASS cleanup receipt, Studio and Locket {width}px',flush=True);page.close()
 browser.close()
