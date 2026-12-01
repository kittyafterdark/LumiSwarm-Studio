"""Real compiled Edit -> Inpaint dialog -> generation RPC -> accepted repair layer; only provider/storage mocked."""
import asyncio, os, base64, io, runpy
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[1]
fixture=runpy.run_path(str(root/'tests/studio-edit-browser.py'))['fixture']
source=Image.new('RGBA',(120,104));ImageDraw.Draw(source).rectangle((20,20,39,39),fill=(0,0,255,255))
patch=Image.new('RGBA',(144,120),(255,0,0,255))
def png(im):
 b=io.BytesIO();im.save(b,format='PNG');return b.getvalue()
patch_uri='data:image/png;base64,'+base64.b64encode(png(patch)).decode()
fixture=fixture.replace('const handlers = []', '''const handlers = []
    window.fixtureImages={patch:''' +repr(patch_uri)+'''};
    const realFetch=window.fetch;window.fetch=async(url,opts)=>{const match=String(url).match(/^\\/api\\/v1\\/images\\/(.+)$/);return match&&fixtureImages[match[1]]?realFetch(fixtureImages[match[1]]):realFetch(url,opts)};''')
fixture=fixture.replace("const id='edit-saved-'+(window.__editCalls.filter(m=>m.type==='save_local_edit').length);", "const id='edit-saved-'+(window.__editCalls.filter(m=>m.type==='save_local_edit').length);fixtureImages[id]=window.__lastEditedPNG;")
fixture=fixture.replace('        if(message.type===\'load_cast_library\')', '''        if(message.type==='generate'&&message.inpaint){window.sentRepair=message;later({type:'generation_started',clientJobId:message.input.clientJobId,data:{connectionId:'swarm-1'}});setTimeout(()=>later({type:'generation_result',requestId:message.requestId,clientJobId:message.input.clientJobId,data:{result:{imageId:'patch',imageUrl:'/api/v1/images/patch',imageDataUrl:fixtureImages.patch},outputs:[],total:0,offset:0,limit:12}}),120);return;}
        if(message.type==='load_cast_library')''')
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
  for width in (1440,390,320):
   page=await browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));await page.set_content(fixture)
   await page.locator('.ss-shell').wait_for();await page.locator('[data-action=studio-view][data-view=edit]').click();edit=page.locator('.ss-edit-workspace');await edit.locator('[data-edit=file]').set_input_files({'name':'cutoff.png','mimeType':'image/png','buffer':png(source)});await page.wait_for_function('document.querySelector("[data-edit=meta]")?.textContent.includes("120 × 104") && document.querySelector(".ss-edit-workspace")?.dataset.editBusy==="false"')
   async def setting(name,value):await edit.locator(f'[data-setting="{name}"]').evaluate('(e,v)=>{e.value=String(v);e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))}',value)
   await edit.locator('[data-tool=crop]').click();await setting('canvas-width',144);await setting('canvas-height',120);await edit.locator('[data-op=anchor-0]').click();await edit.locator('[data-op=canvas-resize]').click();await edit.locator('[data-tool=outpaint]').click();await setting('outpaint-overlap',0);await edit.locator('[data-op=outpaint-select]').click();await edit.locator('[data-op=outpaint-run]').click()
   dialog=page.locator('.ss-inpaint-dialog');await dialog.wait_for();mask=dialog.locator('canvas').nth(1);await page.wait_for_function('document.querySelector(".ss-inpaint-dialog canvas")?.width===144');assert await mask.evaluate('e=>e.getContext("2d").getImageData(139,110,1,1).data[3]')==255
   await dialog.get_by_role('button',name='Clear mask').click();await dialog.get_by_role('button',name='Brush',exact=True).click();box=await mask.bounding_box();await mask.click(position={'x':130/144*box['width'],'y':108/120*box['height']});await dialog.locator('textarea').fill('repair missing edge');await dialog.get_by_role('button',name='Generate variant').click();await page.wait_for_function('window.sentRepair!==undefined')
   data=await page.evaluate('sentRepair');assert data['input']['parameters']['width']==144 and data['input']['parameters']['height']==120;im=Image.open(io.BytesIO(base64.b64decode(data['inpaint']['mask'].split(',')[1]))).convert('RGB');assert im.getpixel((130,108))[0]>200 and im.getpixel((139,20))[0]==0
   await dialog.get_by_role('button',name='Use variant in Edit').click();await dialog.wait_for(state='detached');layers=edit.locator('canvas[data-layer-id]');assert await layers.count()==2
   assert await layers.first.evaluate('e=>Array.from(e.getContext("2d").getImageData(30,30,1,1).data)')==[0,0,255,255]
   assert await layers.last.evaluate('e=>Array.from(e.getContext("2d").getImageData(130,108,1,1).data)')==[255,0,0,255]
   assert await layers.last.evaluate('e=>e.getContext("2d").getImageData(139,20,1,1).data[3]')==0
   await edit.locator('[data-edit=undo]').click();assert await layers.count()==1;assert not errors,errors
   print(f'Actual Inpaint handoff {width}px: edited submitted mask, provider RPC, accepted repair layer, original and undo PASS',flush=True);await page.close()
  await browser.close()
if __name__=='__main__':asyncio.run(main())
