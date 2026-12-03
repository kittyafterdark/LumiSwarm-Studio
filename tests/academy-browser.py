"""Exercise packaged practice documents in opaque-origin Chromium frames.
Run with Python Playwright, Chromium, after node scripts/build.mjs.
This is not a live Spindle host test.
"""
import json,gzip,base64,sys,os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
expect.set_options(timeout=15000)
root=Path(__file__).resolve().parents[1]
packed=json.loads((root/'src/academy/payload.generated.ts').read_text().split('>=',1)[1].strip().rstrip(';'))
docs={k:gzip.decompress(base64.b64decode(v)).decode() for k,v in packed.items()}
bridge='''<script>window.spindleSandbox={postMessage:p=>parent.postMessage(p,'*'),onMessage:f=>{window.addEventListener('message',e=>f(e.data));return ()=>{}}};</script>'''
ids=['overview','menus','styles','visuals','cast','expressions','backgrounds','lore','edit','finalize','library','theater','widgets','genesis','settings','theater-controls']
widths=[int(v) for v in os.environ.get('ACADEMY_WIDTHS','1440,390,320').split(',')]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
 for width in widths:
  for id in sys.argv[1:] or ids:
   page=b.new_page(viewport={'width':width,'height':900 if width>=600 else 844 if width>=390 else 640});page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.route('**/*',lambda r:r.abort());page.set_content('<style>body{margin:0}iframe{width:100vw;height:100vh;border:0}</style><iframe sandbox="allow-scripts"></iframe><script>window.msgs=[];addEventListener("message",e=>{if(e.source!==document.querySelector("iframe").contentWindow)return;msgs.push(e.data);if(e.data.type==="academy-ready")document.querySelector("iframe").contentWindow.postMessage({type:"academy-start",lesson:'+json.dumps(id)+'},"*")})</script>');page.locator('iframe').evaluate('(el,html)=>el.srcdoc=html',docs['theater' if id in ('theater','theater-controls') else 'studio'].replace('<head>','<head>'+bridge,1))
   f=page.frame_locator('iframe'); h=f.locator('.academy-bubble h2');h.wait_for();n=int(f.locator('.academy-step').inner_text().split('/')[-1]);
   if id=='visuals': expect(f.locator('[data-role=character-positive]')).to_have_value('1boy, extremely long black hair, red eyes')
   source_epoch=None
   for i in range(n):
    expect(f.locator('.academy-step')).to_have_text(f'{i+1} / {n}');assert 'could not open' not in h.inner_text(),(id,width,i,f.locator('.academy-bubble p').inner_text())
    guide=f.locator('.academy-guide');expect(guide).to_be_visible();expect(f.locator('.academy-spotlight')).to_be_visible();box=guide.bounding_box();assert box and box['x']>=-1 and box['y']>=-1 and box['x']+box['width']<=width+1 and box['y']+box['height']<=page.viewport_size['height']+1,box
    if id=='finalize':
     state=f.locator('body').evaluate('()=>({epoch:demoStudio.finalizeWorkspace.sourceEpoch,recipe:demoStudio.finalizeWorkspace.recipe.name})');assert state['recipe']=='Portrait finishing',state
     if source_epoch is None: source_epoch=state['epoch']
     assert state['epoch']==source_epoch,state
    if id=='settings':
     box=f.locator('.academy-spotlight').bounding_box();assert box and box['height']>25,('Setting target too small',i,box)
    f.locator('[data-tour-action=next]').click()
   page.wait_for_function('(id)=>msgs.some(m=>m.type==="academy-completed"&&m.lesson===id)',arg=id);assert page.evaluate('msgs.filter(m=>m.type==="academy-completed").length===1&&msgs.every(m=>m.type!=="academy-exit")');assert not errors,errors
   print(id,width,'PASS',flush=True);page.close()
 b.close()
