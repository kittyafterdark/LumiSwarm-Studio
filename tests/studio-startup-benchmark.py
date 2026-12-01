"""Compare cold shell construction with all host responses held; no network latency claims."""
import os
from pathlib import Path
from zipfile import ZipFile
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
base=(root/'tests/ui-harness.html').read_text()
baseline=Path(os.environ['STUDIO_BASELINE'])
if baseline.is_dir(): old=(baseline/'dist/frontend.js').read_text()
else:
 with ZipFile(baseline) as z: old=z.read('dist/frontend.js').decode()
new=(root/'dist/frontend.js').read_text()
# Hold both bootstrap and inventory responses; compare construction only.
base=base.replace('        if (message.type === "bootstrap") {','        if (message.type === "bootstrap" || message.type === "list_library_outputs") return;\n        if (message.type === "bootstrap") {')
base=base.replace('    drawerRoot.querySelector("button").click()','    const start=performance.now();\n    Array.from(drawerRoot.querySelectorAll("button")).find(b=>b.textContent.trim()==="Library").click();\n    window.__buildMs=performance.now()-start;')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  for name,bundle in [('19.8',old),('19.9',new)]:
   stats=[]
   for i in range(3):
    page=b.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
    page.set_content(base.replace('import { setup } from "../dist/frontend.js"',bundle.replace('</script','<\\/script')))
    page.wait_for_function('window.__buildMs!==undefined')
    stats.append(page.evaluate('({ms:window.__buildMs,nodes:document.querySelectorAll(".ss-shell *").length})'))
    page.close()
   print(width,name,stats,flush=True)
 b.close()
