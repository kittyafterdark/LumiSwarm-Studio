"""Compiled URL actions: visible, hidden, detached and shadow-island tabs.
No GPU, backend writes or real host. Test against older release with STUDIO_SOURCE.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(os.environ.get('STUDIO_SOURCE',Path(__file__).resolve().parents[1]))
front=(ROOT/'dist/frontend.js').read_text().rsplit('export {',1)[0].replace('export function ','function ')+'\nwindow.T={TaggedImageController,defaultStudioBehavior,STYLES};'
SETUP=r'''()=>{
 const style=document.createElement('style');style.textContent=T.STYLES;document.head.append(style);
 window.sent=[];window.widgets=new Map();window.mountCount=0;window.handlers=new Map();
 window.url='http://127.0.0.1:2004/api/v1/image-gen/results/scene';
 window.row={id:'m',chat_id:'c',swipe_id:0,content:`<div><img src="${url}"></div>`};
 window.job={id:'j',chatId:'c',messageId:'m',swipeId:0,slot:'scene',output:'url',status:'ready',inserted:true,imageUrl:url,imageId:'scene',clientJobId:'attempt',updatedAt:1};
 window.ctx={getActiveChat:()=>({chatId:'c'}),sendToBackend:m=>sent.push(m),events:{on(n,fn){if(!handlers.has(n))handlers.set(n,new Set());handlers.get(n).add(fn);return()=>handlers.get(n).delete(fn)}},messages:{getRecent:()=>[row],getContent:()=>row.content,renderWidget({html,widgetId}){mountCount++;widgets.set(widgetId,html);return()=>widgets.delete(widgetId)}}};
 window.mount=()=>new T.TaggedImageController(ctx,T.defaultStudioBehavior(),()=>{},()=>false,()=>{},()=>{});
 window.state=()=>inline.onMessage({type:'tagged_image_job',data:job});
 window.createTab=(shadow,hidden)=>{const host=document.querySelector('#island');if(shadow)host.replaceChildren();const root=shadow?(host.shadowRoot||host.attachShadow({mode:'open'})):host;root.innerHTML=`<div id="tab" ${hidden?'hidden':''}><img src="${url}" style="width:160px;height:90px"></div>`;window.tab=root.querySelector('#tab');window.image=tab.querySelector('img');};
 window.inline=mount();
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':850},has_touch=width<=720);page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content('<article data-message-id="m" style="position:relative;min-height:300px"><div id="island" data-lumiverse-html-island></div></article>');page.add_script_tag(content=front);page.evaluate(SETUP)
  page.route('http://127.0.0.1:2004/**',lambda r:r.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="green"/></svg>'))
  for shadow in (False,True):
   if shadow:page.evaluate('''()=>{inline.destroy();mountCount=0;inline=mount()}''')
   page.evaluate('(shadow)=>{createTab(shadow,true);state()}',shadow)
   page.wait_for_timeout(100)
   assert page.evaluate('widgets.size===0&&mountCount===0'),'hidden image must never mount fallback widget'
   page.evaluate('tab.hidden=false');page.wait_for_function('document.querySelector(".ss-url-image-action")?.hidden===false');page.evaluate('window.originalButton=document.querySelector(".ss-url-image-action")')
   page.evaluate('tab.style.visibility="hidden"');page.wait_for_function('document.querySelector(".ss-url-image-action")?.hidden===true');assert page.evaluate('mountCount===0')
   page.evaluate('tab.style.visibility="visible"');page.wait_for_function('document.querySelector(".ss-url-image-action")?.hidden===false');assert page.evaluate('document.querySelector(".ss-url-image-action")===originalButton')
   page.evaluate('tab.style.display="none"');page.wait_for_function('document.querySelector(".ss-url-image-action")?.hidden===true');assert page.evaluate('mountCount===0')
   page.evaluate('tab.style.display="block"');page.wait_for_function('document.querySelector(".ss-url-image-action")?.hidden===false')
   page.evaluate('window.tabParent=tab.parentNode;tab.remove()');page.wait_for_function('!document.querySelector(".ss-url-image-action")||document.querySelector(".ss-url-image-action").hidden');assert page.evaluate('mountCount===0')
   page.evaluate('tabParent.append(tab)');page.wait_for_function('document.querySelector(".ss-url-image-action")?.hidden===false');assert page.evaluate('mountCount===0')
  # Link-only outputs still have the explicit fallback action, and clean up.
  page.evaluate('''()=>{inline.destroy();inline=mount();tab.remove();row.content=`<a href="${url}">View</a>`;state()}''');page.wait_for_function('widgets.size===1');assert page.evaluate('mountCount===1');page.evaluate('inline.destroy()');assert page.evaluate('widgets.size===0&&sent.length===0&&[...handlers.values()].every(s=>!s.size)');assert not errors,errors
  print(f'PASS URL image controls: {width}px, hidden/visible/removed tabs, shadow island, link-only fallback and cleanup',flush=True);page.close()
 browser.close()
