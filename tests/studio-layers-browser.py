"""Layer-stack and canvas geometry regression against the real compiled Studio UI.
Reuses the Edit fixture's mock host and upload service, not a second editor.
"""
import asyncio, base64, io, os, runpy
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright

root=Path(__file__).resolve().parents[1]
fixture=runpy.run_path(str(root/'tests/studio-edit-browser.py'))['fixture']
image=Image.new('RGBA',(120,100));d=ImageDraw.Draw(image)
d.rectangle((20,20,39,39),fill=(0,0,255,255));d.rectangle((60,60,79,79),fill=(0,255,0,255))
buf=io.BytesIO();image.save(buf,format='PNG');source=buf.getvalue()

async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (1440,390,320):
   page=await browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
   errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   await page.set_content(fixture)
   await page.locator('.ss-shell').wait_for(timeout=8000)
   await page.locator('[data-action="studio-view"][data-view="edit"]').click()
   edit=page.locator('.ss-edit-workspace');await edit.wait_for()
   await edit.locator('[data-edit="file"]').set_input_files({'name':'Layer fixture.png','mimeType':'image/png','buffer':source})
   await page.wait_for_function('document.querySelector("[data-edit=meta]")?.textContent.includes("120 × 100") && document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"')
   overlay=edit.locator('[data-edit="overlay"]')
   async def drawer(name):
    if await edit.get_attribute("data-edit-drawer")!=name:await edit.locator(f'[data-drawer="{name}"]').click()
   async def menu():
    await drawer("layers")
    if await edit.locator('[data-op="layer-menu"]').get_attribute('aria-expanded')=='false':await edit.locator('[data-op="layer-menu"]').click()
   async def op(name):
    await drawer("layers" if name.startswith("layer-") else "tool")
    if name in ('layer-rename','layer-duplicate','layer-delete','layer-merge-down','layer-merge'):await menu()
    await edit.locator(f'[data-op="{name}"]').click()
   async def tool(name):await edit.locator(f'button[data-tool="{name}"]').click()
   async def setting(key,value):await edit.locator(f'[data-setting="{key}"]').evaluate('(el,v)=>{el.value=v;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}',str(value))
   async def history(name):await edit.locator(f'[data-edit="{name}"]').click()
   async def stack():return await edit.locator('canvas[data-layer-id]').evaluate_all('els=>els.map(e=>e.dataset.layerId)')
   async def active():return await edit.locator('.ss-edit-layer-select[aria-pressed="true"]').get_attribute('data-op')
   async def pixel(id,x,y):return await edit.locator(f'canvas[data-layer-id="{id}"]').evaluate('(e,p)=>Array.from(e.getContext("2d").getImageData(...p,1,1).data)',[x,y])
   async def mask(x,y):return await overlay.evaluate('(e,p)=>e.getContext("2d").getImageData(...p,1,1).data[3]',[x,y])
   async def at(x,y):
    box=await overlay.bounding_box();w,h=await overlay.evaluate('e=>[e.width,e.height]')
    await overlay.click(position={'x':(x+.5)*box['width']/w,'y':(y+.5)*box['height']/h})
   async def save():
    before=await page.evaluate('(window.__editCalls||[]).filter(m=>m.type==="save_local_edit").length')
    await edit.locator('[data-edit="save"]').click()
    await page.wait_for_function('n=>(window.__editCalls||[]).filter(m=>m.type==="save_local_edit").length>n && document.querySelector("[data-edit=status]")?.textContent.includes("Saved in Output Library") && document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"',arg=before,timeout=8000)
    return Image.open(io.BytesIO(base64.b64decode((await page.evaluate('window.__lastEditedPNG')).split(',')[1]))).convert('RGBA')
   assert await stack()==['artwork']
   assert not await edit.locator('[data-op="layer-duplicate"]').is_visible()
   await menu();await page.keyboard.press('Escape');assert not await edit.locator('[data-op="layer-duplicate"]').is_visible()
   assert await edit.locator('.ss-edit-layer-thumb').count()==1
   # Bottom layer: choose a solid region on Artwork, carry the selection across,
   # fill on Underpaint, and confirm the original raster was never modified.
   await tool('wand');await at(29,29);assert await mask(29,29)>0
   await op('layer-underpaint');assert await stack()==['underpaint','artwork'] and await mask(29,29)>0
   await tool('bucket');await setting('paintHex','#ff0000');await op('fill-selection')
   assert await pixel('underpaint',29,29)==[255,0,0,255]
   assert await edit.locator('canvas[data-thumb="underpaint"]').evaluate('e=>Array.from(e.getContext("2d").getImageData(0,0,28,28).data).some((v,i,a)=>i%4===0&&v===255&&a[i+3]===255)')
   assert await pixel('artwork',29,29)==[0,0,255,255]
   await op('deselect')
   # Put a translucent upper layer over the original and verify raw layer order,
   # actual exported compositing, and that the selection overlay isn't exported.
   # Inactive row visibility and locks must not retarget the brush.
   assert await active()=='layer-underpaint'
   await op('layer-visible:artwork');assert await active()=='layer-underpaint'
   assert await edit.locator('canvas[data-layer-id="artwork"]').evaluate('e=>getComputedStyle(e).visibility')=='hidden'
   await op('layer-visible:artwork');await op('layer-lock:artwork');assert await active()=='layer-underpaint'
   await op('layer-lock:artwork')
   await op('layer-artwork');await tool('wand');await at(29,29);await op('layer-add')
   top=(await stack())[-1];assert top not in ('artwork','underpaint') and await mask(29,29)>0
   await tool('bucket');await setting('paintHex','#ff0000');await op('fill-selection')
   await menu();await setting('layer-name','Antenna <repair>');await op('layer-rename')
   assert await edit.locator('.ss-edit-layer-select[aria-pressed="true"] span').inner_text()=='Antenna <repair>'
   await setting('layer-opacity',50)
   assert await edit.locator(f'canvas[data-layer-id="{top}"]').evaluate('e=>getComputedStyle(e).opacity')=='0.5'
   saved=await save();assert saved.size==(120,100) and all(abs(a-b)<=2 for a,b in zip(saved.getpixel((29,29)),(128,0,127,255))),saved.getpixel((29,29))
   assert saved.getpixel((5,5))==(0,0,0,0) and await stack()==['underpaint','artwork',top]
   await op('layer-visible');saved=await save();assert saved.getpixel((29,29))==(0,0,255,255)
   await history('undo');assert await edit.locator(f'canvas[data-layer-id="{top}"]').evaluate('e=>getComputedStyle(e).visibility')=='visible'
   await history('redo');assert await edit.locator(f'canvas[data-layer-id="{top}"]').evaluate('e=>getComputedStyle(e).visibility')=='hidden'
   await op('layer-visible');await op('layer-lock')
   assert await edit.locator('[data-op="layer-delete"]').is_disabled() and await edit.locator('[data-op="fill-selection"]').is_disabled()
   await tool('brush');await setting('paintHex','#00ff00');await at(29,29);assert await pixel(top,29,29)==[255,0,0,255]
   await op('layer-lock');await op('layer-down');assert await stack()==['underpaint',top,'artwork']
   saved=await save();assert saved.getpixel((29,29))==(0,0,255,255)
   await op('layer-up');assert await stack()==['underpaint','artwork',top]
   # Duplicate and delete; both operations are history steps with independent pixels.
   await op('layer-duplicate');dup=(await stack())[-1];assert dup!=top and await pixel(dup,29,29)==[255,0,0,255]
   await op('layer-delete');assert await stack()==['underpaint','artwork',top]
   await history('undo');assert (await stack())[-1]==dup
   await history('redo');assert await stack()==['underpaint','artwork',top]
   # Selection travels with anchored canvas growth. The bottom-right anchor
   # adds 20px at left and 30px above, without changing the artwork's size.
   await tool('crop');await setting('canvas-width',140);await setting('canvas-height',130);await op('anchor-8');assert await edit.locator('.ss-edit-anchor-preview').evaluate('e=>e.getBoundingClientRect().height>=70');assert await edit.locator('[data-resize-caption]').inner_text()=='left: +20px · top: +30px';await drawer('layers');await drawer('tool');assert await edit.locator('[data-setting=canvas-height]').input_value()=='130';await op('canvas-resize')
   assert await overlay.evaluate('e=>[e.width,e.height]')==[140,130]
   assert await pixel(top,49,59)==[255,0,0,255] and await pixel('artwork',49,59)==[0,0,255,255]
   assert await pixel('artwork',5,5)==[0,0,0,0] and await mask(49,59)>0 and await mask(29,29)==0
   await history('undo');assert await overlay.evaluate('e=>[e.width,e.height]')==[120,100] and await mask(29,29)>0
   await history('redo');assert await pixel('underpaint',49,59)==[255,0,0,255] and await mask(49,59)>0
   # Invalid dimensions fail before history or any layer mutation.
   await setting('canvas-width',8193);await op('canvas-resize');assert await overlay.evaluate('e=>[e.width,e.height]')==[140,130]
   assert 'limit' in await edit.locator('[data-edit="status"]').inner_text()
   await tool('move');await setting('move-x',-15);await setting('move-y',-25);await op('move-layer')
   assert await pixel(top,34,34)==[255,0,0,255] and await pixel(top,49,59)==[0,0,0,0]
   assert await pixel('artwork',49,59)==[0,0,255,255] and await mask(49,59)>0
   await history('undo');assert await pixel(top,49,59)==[255,0,0,255]
   if width==1440:
    box=await overlay.bounding_box();x=box['x']+49.5*box['width']/140;y=box['y']+59.5*box['height']/130
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-15*box['width']/140,y-25*box['height']/130,steps=5);await page.mouse.up()
    assert await pixel(top,34,34)==[255,0,0,255] and await pixel('artwork',49,59)==[0,0,255,255]
    await history('undo')
   # Merge down burns in opacity while preserving the visible composition.
   await op('layer-merge-down');assert await stack()==['underpaint','artwork']
   saved=await save();assert saved.size==(140,130) and all(abs(a-b)<=2 for a,b in zip(saved.getpixel((49,59)),(128,0,127,255)))
   await history('undo');assert await stack()==['underpaint','artwork',top]
   await op('layer-visible')
   page.once('dialog',lambda dialog:dialog.dismiss());await op('layer-merge');assert await stack()==['underpaint','artwork',top]
   await page.keyboard.press('Escape');assert not await edit.locator('[data-op="layer-merge"]').is_visible()
   page.once('dialog',lambda dialog:dialog.accept());await op('layer-merge');assert await stack()==['artwork']
   assert await pixel('artwork',49,59)==[0,0,255,255]
   await history('undo');assert await stack()==['underpaint','artwork',top]
   await op('layer-visible')
   # Shrink with confirmation: retain the bottom-right anchored original pixels.
   await tool('crop');await setting('canvas-width',120);await setting('canvas-height',100);await op('anchor-8')
   page.once('dialog',lambda dialog:dialog.accept());await op('canvas-resize')
   assert await overlay.evaluate('e=>[e.width,e.height]')==[120,100] and await pixel('artwork',29,29)==[0,0,255,255]
   await history('undo');assert await overlay.evaluate('e=>[e.width,e.height]')==[140,130]
   # Layer limit, responsive controls and collapse/reopen.
   for _ in range(5):await op('layer-add')
   assert len(await stack())==8 and await edit.locator('[data-op="layer-add"]').is_disabled() and await edit.locator('[data-op="layer-duplicate"]').is_disabled()
   await history('undo');assert len(await stack())==7
   await history('redo');assert len(await stack())==8
   geo=await edit.locator('.ss-edit-controls').evaluate('e=>({width:e.clientWidth,scroll:e.scrollWidth})');assert geo['scroll']<=geo['width']+1,geo
   await edit.locator('[data-drawer=layers]').click();assert not await edit.locator('.ss-edit-controls').is_visible()
   await drawer('layers');assert await edit.locator('.ss-edit-layer-list .ss-edit-layer-select:visible').count()==8
   assert not await edit.locator('[data-inspector-panel=tool]').is_visible()
   await drawer('tool');assert not await edit.locator('[data-inspector-panel=layers]').is_visible()
   assert await edit.locator('button[data-tool=crop]').get_attribute('aria-pressed')=='true'
   await drawer('layers')
   await edit.locator('.ss-edit-layers').scroll_into_view_if_needed()
   assert not await edit.locator('[data-op="layer-duplicate"]').is_visible()
   await edit.screenshot(path=str(root/f'test-results/studio-layers-{width}.png'))
   if width==1440:
    # Real sprite-size document: shared history should keep multiple metadata
    # undo steps instead of charging all three 12 MiB rasters on every rename.
    native=Image.new('RGBA',(1536,2048));ImageDraw.Draw(native).rectangle((600,100,900,300),fill=(30,140,230,255));raw=io.BytesIO();native.save(raw,format='PNG')
    page.once('dialog',lambda dialog:dialog.accept())
    await edit.locator('[data-edit="file"]').set_input_files({'name':'Native sprite.png','mimeType':'image/png','buffer':raw.getvalue()})
    await page.wait_for_function('document.querySelector("[data-edit=meta]")?.textContent.includes("1536 × 2048") && document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"',timeout=10000)
    await op('layer-underpaint');await op('layer-add');layer=(await stack())[1]
    for i in range(6):await menu();await setting('layer-name',f'Retouch {i}');await op('layer-rename')
    for i in range(4,-1,-1):
     await history('undo');assert await edit.locator('[data-setting="layer-name"]').input_value()==f'Retouch {i}'
    await tool('crop');await setting('canvas-width',1536);await setting('canvas-height',2304);await op('anchor-7');await op('canvas-resize')
    assert await overlay.evaluate('e=>[e.width,e.height]')==[1536,2304]
    assert await pixel('artwork',700,456)==[30,140,230,255] and await pixel('artwork',700,200)==[0,0,0,0]
    assert await pixel(layer,700,456)==[0,0,0,0]
    await history('undo');assert await pixel('artwork',700,200)==[30,140,230,255]
    await history('redo');saved=await save();assert saved.size==(1536,2304) and saved.getpixel((700,456))==(30,140,230,255) and saved.getpixel((700,200))==(0,0,0,0)
    print('Native 1536px layered canvas and shared metadata history PASS',flush=True)
   assert not errors,(width,errors)
   print(f'Studio Layers browser {width}: compositing, lock, history, geometry, move, merge, limits PASS',flush=True)
   await page.close()
  await browser.close()
if __name__=='__main__':
 (root/'test-results').mkdir(exist_ok=True);asyncio.run(main())
