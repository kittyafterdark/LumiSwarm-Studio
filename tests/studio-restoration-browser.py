"""Compiled editor: clone and outpaint with a mocked provider return; real WebP browser encoding."""
import asyncio, io, os, runpy, base64
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
fixture=runpy.run_path(str(root/'tests/studio-edit-browser.py'))['fixture']
fixture=fixture.replace('const handlers = []','window.TestEdit=StudioEditWorkspace;const handlers = []')
source=Image.new('RGBA',(120,100));ImageDraw.Draw(source).rectangle((20,20,39,39),fill=(0,0,255,255))
patch=Image.new('RGBA',(140,120),(255,0,0,255))
def uri(im):
 b=io.BytesIO();im.save(b,format='PNG');return 'data:image/png;base64,'+base64.b64encode(b.getvalue()).decode()
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (1440,390,320):
   page=await browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   await page.set_content(fixture);await page.locator('.ss-shell').wait_for(timeout=8000)
   await page.evaluate('''async source=>{const root=document.createElement('div');root.id='restoration';root.style.cssText='position:fixed;inset:0;z-index:99999;background:#111;color:#eee';document.querySelector(".ss-shell").append(root);window.savedFormats=[];window.editor=new TestEdit(root,{pick(){},delivery:()=>({enabled:true,quality:95}),save:async data=>{savedFormats.push(data);return {id:'working-'+savedFormats.length,url:data}},background(){throw Error('unexpected background')},upscale(){},inpaint(image,accept,selection){window.repair={image,accept,selection}}});await editor.open({src:source,label:'Fixture'})}''',uri(source))
   edit=page.locator('#restoration');overlay=edit.locator('[data-edit=overlay]')
   async def tool(name):await edit.locator(f'button[data-tool="{name}"]').click()
   async def op(name):await edit.locator(f'[data-op="{name}"]').click()
   async def setting(key,value):await edit.locator(f'[data-setting="{key}"]').evaluate('(el,v)=>{if(el.type==="checkbox")el.checked=v==="true";else el.value=v;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}))}',str(value).lower() if isinstance(value,bool) else str(value))
   async def at(x,y):
    box=await overlay.bounding_box();w,h=await overlay.evaluate('e=>[e.width,e.height]');await page.mouse.click(box['x']+(x+.5)*box['width']/w,box['y']+(y+.5)*box['height']/h)
   async def pixel(x,y):return await edit.locator('canvas[data-layer-id="artwork"]').evaluate('(e,p)=>Array.from(e.getContext("2d").getImageData(...p,1,1).data)',[x,y])
   await tool('clone');await setting('brush',10);await setting('hardness',100);await op('clone-pick');await at(30,30);await at(70,70);assert await pixel(70,70)==[0,0,255,255];await edit.locator('[data-edit=undo]').click();assert await pixel(70,70)==[0,0,0,0]
   await tool('crop');await setting('canvas-width',140);await setting('canvas-height',120);await op('anchor-0');await op('canvas-resize');await tool('outpaint');await setting('outpaint-overlap',0);await op('outpaint-select');await op('outpaint-run');await page.wait_for_function('window.repair!==undefined')
   assert await page.evaluate('repair.selection.mask[0]===0&&repair.selection.mask[139]===255&&repair.selection.mask[119*140]===255&&savedFormats[0].startsWith("data:image/png")')
   # Simulate user's changed submitted mask and a generated patch. No other pixels may change.
   await page.evaluate('''async patch=>{const mask=new Uint8Array(140*120);mask[105*140+130]=255;await repair.accept({src:patch,label:'Result'},{width:140,height:120,mask})}''',uri(patch))
   assert await edit.locator('canvas[data-layer-id]').count()==2
   assert await edit.locator('canvas[data-layer-id]').last.evaluate('e=>Array.from(e.getContext("2d").getImageData(130,105,1,1).data)')==[255,0,0,255]
   assert await edit.locator('canvas[data-layer-id]').last.evaluate('e=>e.getContext("2d").getImageData(30,30,1,1).data[3]')==0
   assert await pixel(30,30)==[0,0,255,255]
   await edit.locator('[data-edit=undo]').click();assert await edit.locator('canvas[data-layer-id]').count()==1
   await edit.locator('[data-edit=save]').click();await page.wait_for_function('savedFormats.length===2');assert await page.evaluate('savedFormats[1].startsWith("data:image/png")||savedFormats[1].startsWith("data:image/webp")')
   async with page.expect_download() as info:await edit.locator('[data-edit=download-webp]').click()
   path=await (await info.value).path();im=Image.open(path);assert im.format=='WEBP' and im.size==(140,120) and im.convert('RGBA').getpixel((130,105))[3]==0
   # Opening an existing delivery WebP must not recompress it when saving a copy.
   await page.evaluate("editor.dispose();document.querySelector('#restoration').remove()")
   original_webp=(root/'tests/fixtures/delivery-optimized.webp').read_bytes()
   webp_uri='data:image/webp;base64,'+base64.b64encode(original_webp).decode()
   await page.evaluate('''async source=>{const root=document.createElement('div');root.id='restoration';root.style.cssText='position:fixed;inset:0;z-index:99999;background:#111;color:#eee';document.querySelector('.ss-shell').append(root);window.savedFormats=[];window.editor=new TestEdit(root,{pick(){},delivery:()=>({enabled:true,quality:70}),save:async data=>{savedFormats.push(data);return {id:'unchanged-webp',url:data}},background(){},upscale(){},inpaint(){}});await editor.open({src:source,label:'Existing WebP'})}''',webp_uri)
   await page.locator('#restoration [data-edit=save]').click();await page.wait_for_function('savedFormats.length===1');assert await page.evaluate('savedFormats[0]')==webp_uri
   async with page.expect_download() as info:await page.locator('#restoration [data-edit=download-webp]').click()
   assert Path(await (await info.value).path()).read_bytes()==original_webp
   assert not errors,errors;print(f'Restoration browser {width}: clone, expansion mask, accepted repair layer, undo, explicit WebP export PASS',flush=True);await page.close()
  await browser.close()
if __name__=='__main__':asyncio.run(main())
