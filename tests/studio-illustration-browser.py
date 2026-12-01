"""Exercise the compiled illustration tools against native canvas pixels."""
import asyncio, io, os, runpy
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
   await edit.locator('[data-edit=file]').set_input_files({'name':'Illustration fixture.png','mimeType':'image/png','buffer':buf.getvalue()})
   await page.wait_for_function('document.querySelector("[data-edit=meta]")?.textContent.includes("120 × 100") && document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"')
   overlay=edit.locator('[data-edit=overlay]')
   async def tool(name):await edit.locator(f'button[data-tool="{name}"]').click()
   async def op(name):await edit.locator(f'[data-op="{name}"]').click()
   async def setting(key,value):await edit.locator(f'[data-setting="{key}"]').evaluate('(el,v)=>{if(el.type==="checkbox")el.checked=v==="true";else el.value=v;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}',str(value).lower() if isinstance(value,bool) else str(value))
   async def pixel(x,y):return await edit.locator('canvas[data-layer-id="artwork"]').evaluate('(e,p)=>Array.from(e.getContext("2d").getImageData(...p,1,1).data)',[x,y])
   async def point(x,y):
    box=await overlay.bounding_box();return box['x']+(x+.5)*box['width']/120,box['y']+(y+.5)*box['height']/100
   async def at(x,y):await page.mouse.click(*(await point(x,y)))
   async def drag(x,y,xx,yy):
    await page.mouse.move(*(await point(x,y)));await page.mouse.down();await page.mouse.move(*(await point(xx,yy)),steps=12);await page.mouse.up()
   async def undo():await edit.locator('[data-edit=undo]').click()
   await tool('pen');await drag(10,10,10,30);await at(80,10)
   path=edit.locator('.ss-edit-pen-preview path').first
   assert 'C 10 30 80 10 80 10' in await path.get_attribute('d')
   await at(10,10);await drag(10,30,20,34)
   assert 'C 20 34 80 10 80 10' in await path.get_attribute('d')
   await drag(80,10,85,15);assert '85 15' in await path.get_attribute('d')
   await op('pen-insert');await at(49,22);assert await edit.locator('[data-pen-count]').inner_text()=='3 points'
   await op('pen-corner');await op('pen-smooth');await op('pen-delete');assert await edit.locator('[data-pen-count]').inner_text()=='2 points'
   await op('pen-clear');await tool('brush');await setting('paintHex','#ff0000');await setting('brush',20);await setting('hardness',100);await setting('opacity',50);await op('tip-ellipse');await at(65,65)
   assert 125<= (await pixel(65,65))[3]<=129,await pixel(65,65)
   assert (await pixel(72,65))[3]>0 and (await pixel(65,73))[3]==0
   await undo();assert (await pixel(65,65))[3]==0
   await op('tip-chisel');await setting('tip-angle',90);await at(65,65);assert (await pixel(65,72))[3]>0 and (await pixel(72,65))[3]==0
   await undo();await op('tip-tapered');await drag(50,70,110,70);assert (await pixel(80,70))[3]>0 and (await pixel(50,76))[3]==0;await undo()
   await tool('rectangle');await drag(45,45,95,95);await tool('gradient');await setting('opacity',100);await setting('gradient-end','transparent');await drag(50,65,90,65)
   assert (await pixel(50,65))[3]>=250 and 100< (await pixel(70,65))[3]<150 and (await pixel(90,65))[3]<=5
   assert (await pixel(30,65))[3]==0;await undo();assert (await pixel(70,65))[3]==0
   await setting('gradient-mode','radial');await setting('gradient-end','color');await setting('gradient-color','#00ff00');await drag(70,70,90,70)
   assert (await pixel(70,70))[0]>240 and (await pixel(90,70))[1]>240;await undo();await op('deselect')
   await tool('smudge');await setting('brush',16);await setting('hardness',100);await setting('smudge',100);await drag(35,30,47,30)
   pix=await pixel(42,30);assert pix[3]>0 and pix[2]>245 and pix[0]==0,pix
   await undo();assert (await pixel(42,30))[3]==0;await setting('lockAlpha',True);await drag(35,30,47,30);assert (await pixel(42,30))[3]==0
   assert not errors,errors
   print(f'Illustration toolkit {width}px PASS',flush=True)
   await page.close()
  await browser.close()
if __name__=='__main__':asyncio.run(main())
