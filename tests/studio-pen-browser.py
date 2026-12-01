"""Bézier raster commits and inspector drawers through the compiled editor."""
import asyncio, base64, io, os, runpy
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
fixture=runpy.run_path(str(root/'tests/studio-edit-browser.py'))['fixture']
image=Image.new('RGBA',(120,100));ImageDraw.Draw(image).rectangle((20,20,39,39),fill=(0,0,255,255));buf=io.BytesIO();image.save(buf,format='PNG')
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (1440,390,320):
   page=await browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720)
   errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   await page.set_content(fixture);await page.locator('.ss-shell').wait_for(timeout=8000)
   await page.locator('[data-action="studio-view"][data-view="edit"]').click()
   edit=page.locator('.ss-edit-workspace');await edit.wait_for()
   await edit.locator('[data-edit=file]').set_input_files({'name':'Pen fixture.png','mimeType':'image/png','buffer':buf.getvalue()})
   await page.wait_for_function('document.querySelector("[data-edit=meta]")?.textContent.includes("120 × 100") && document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"')
   overlay=edit.locator('[data-edit=overlay]')
   async def drawer(name):
    if await edit.get_attribute('data-edit-drawer')!=name:await edit.locator(f'[data-drawer="{name}"]').click()
   async def tool(name):await edit.locator(f'button[data-tool="{name}"]').click()
   async def op(name):await edit.locator(f'[data-op="{name}"]').click()
   async def setting(key,value):await edit.locator(f'[data-setting="{key}"]').evaluate('(el,v)=>{el.value=v;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}',str(value))
   async def pixel(layer,x,y):return await edit.locator(f'canvas[data-layer-id="{layer}"]').evaluate('(e,p)=>Array.from(e.getContext("2d").getImageData(...p,1,1).data)',[x,y])
   async def point(x,y):
    box=await overlay.bounding_box();return box['x']+(x+.5)*box['width']/120,box['y']+(y+.5)*box['height']/100
   async def at(x,y):await page.mouse.click(*(await point(x,y)))
   async def drag(x,y,xx,yy):
    await page.mouse.move(*(await point(x,y)));await page.mouse.down();await page.mouse.move(*(await point(xx,yy)),steps=5);await page.mouse.up()
   async def history(name):await edit.locator(f'[data-edit="{name}"]').click()
   await drawer('layers');await op('layer-underpaint');await tool('pen');await setting('paintHex','#e86020')
   # Hard corners and a curve on an independent lower layer. Drawer switching
   # cannot select another tool or discard the live path.
   await at(5,5);await at(35,5);await at(35,35);await at(5,35)
   assert await edit.locator('[data-pen-count]').inner_text()=='4 points'
   await drawer('layers');assert await edit.locator('button[data-tool=pen]').get_attribute('aria-pressed')=='true'
   await edit.locator('[data-drawer=layers]').click();assert not await edit.locator('.ss-edit-controls').is_visible()
   assert await edit.locator('.ss-edit-pen-preview').is_visible()
   assert await edit.locator('.ss-edit-pen-preview').evaluate('e=>{const a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();return Math.abs(a.width-b.width)<1 && Math.abs(a.height-b.height)<1}')
   await drawer('tool');assert await edit.locator('[data-pen-count]').inner_text()=='4 points'
   assert await pixel('underpaint',10,10)==[0,0,0,0] # preview is not raster
   await op('pen-fill');assert await pixel('underpaint',10,10)==[232,96,32,255]
   assert await pixel('artwork',25,25)==[0,0,255,255] and await pixel('underpaint',25,25)==[232,96,32,255]
   await history('undo');assert await pixel('underpaint',10,10)==[0,0,0,0]
   await history('redo');assert await pixel('underpaint',10,10)==[232,96,32,255]
   await setting('brush',4);await drag(45,10,45,28);await at(80,10)
   d=await edit.locator('.ss-edit-pen-preview path').first.get_attribute('d');assert 'C 45 28 80 10 80 10' in d,d
   await op('pen-stroke');assert (await pixel('underpaint',54,18))[3]>0 and (await pixel('underpaint',54,10))[3]==0
   # Selection-aware pen fill and opacity. Select a small rectangle, then fill
   # a larger path; untouched pixels outside the rectangle remain transparent.
   await tool('rectangle');await drag(60,50,75,65);await tool('pen');await setting('paintHex','#00ff00');await setting('opacity',50)
   for x,y in [(50,40),(90,40),(90,80),(50,80)]:await at(x,y)
   await op('pen-fill');assert await pixel('underpaint',65,55)==[0,255,0,128];assert await pixel('underpaint',85,55)==[0,0,0,0]
   await op('deselect');await setting('opacity',100)
   # Transparency lock refuses empty pixels and creates no history entry.
   await edit.locator('[data-setting=lockAlpha]').check()
   for x,y in [(95,70),(110,70),(110,85),(95,85)]:await at(x,y)
   await op('pen-fill');assert await pixel('underpaint',100,75)==[0,0,0,0]
   assert 'No pixels changed' in await edit.locator('[data-edit=status]').inner_text()
   await page.keyboard.press('Escape');assert not await edit.locator('.ss-edit-pen-preview').is_visible()
   await history('undo');assert await pixel('underpaint',65,55)==[0,0,0,0]
   await history('redo');assert await pixel('underpaint',65,55)==[0,255,0,128]
   await edit.locator('[data-setting=lockAlpha]').uncheck()
   # Closed path can be reopened, undo point and discard are non-raster actions.
   for x,y in [(90,70),(110,70),(100,90)]:await at(x,y)
   await op('pen-close');assert 'closed' in await edit.locator('[data-pen-count]').inner_text()
   await op('pen-pop');assert await edit.locator('[data-pen-count]').inner_text()=='2 points'
   await op('pen-clear');assert not await edit.locator('.ss-edit-pen-preview').is_visible()
   # Native PNG composites committed paths but not a live path preview.
   for x,y in [(90,70),(110,70),(110,85)]:await at(x,y)
   await edit.locator('[data-edit=save]').click();await page.wait_for_function('document.querySelector("[data-edit=status]")?.textContent.includes("Saved in Output Library") && document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"',timeout=8000)
   saved=Image.open(io.BytesIO(base64.b64decode((await page.evaluate('window.__lastEditedPNG')).split(',')[1]))).convert('RGBA')
   assert saved.size==(120,100) and saved.getpixel((10,10))==(232,96,32,255) and saved.getpixel((25,25))==(0,0,255,255) and saved.getpixel((108,75))==(0,0,0,0)
   assert not errors,(width,errors)
   await edit.screenshot(path=str(root/f'test-results/studio-pen-{width}.png'))
   print(f'Studio pen {width}: curved stroke, fill, drawers, selection, alpha lock, history, export PASS',flush=True)
   await page.close()
  await browser.close()
if __name__=='__main__':
 (root/'test-results').mkdir(exist_ok=True);asyncio.run(main())
