"""Compiled controller regression for native-only committed inline art.
Node build first; requires Python Playwright + Chromium. Mock host uses the
native sandbox's restrictive image policy, with an inline script bridge for
simulated user actions. No live GPU, virtualizer or backend writes.
Set STUDIO_SOURCE to test a different compiled release (17.25 must fail).
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(os.environ.get('STUDIO_SOURCE',Path(__file__).resolve().parents[1]))
front=(ROOT/'dist/frontend.js').read_text().rsplit('export {',1)[0].replace('export function ','function ')+'\nwindow.T={TaggedImageController,defaultStudioBehavior,widgetKeyHash};'
# Image policy copied from native sandbox-frame.ts; inline script allowed here
# for the mock bridge, not a production CSP change.
CSP="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; font-src data: blob:; media-src data: blob:; object-src 'none'; frame-src 'none';"
SETUP=r'''({compat,csp})=>{
 window.sent=[];window.installs=[];window.handlers=new Map();window.activeChat='c';
 window.url='http://127.0.0.1:2004/api/v1/image-gen/results/draft';
 window.tag='<swarm-image request="generate" slot="garden">garden</swarm-image>';
 window.figure=(id,src)=>`<figure data-swarm-studio-image="true" data-swarm-studio-job-id="${id}"><img src="${src}"></figure>`;
 window.row={id:'m',chat_id:'c',swipe_id:0,content:figure('j',url)};
 window.ctx={host:{extensionInstallationId:'install-uuid',capabilities:compat===null?{}:{'message-tag-display-slot-v1':compat}},getActiveChat:()=>({chatId:activeChat}),sendToBackend:m=>sent.push(m),events:{on(n,fn){if(!handlers.has(n))handlers.set(n,new Set());handlers.get(n).add(fn);return()=>handlers.get(n).delete(fn)}},messages:{getRecent:()=>[row],getContent:()=>row.content,renderWidget({html,widgetId},handler){const f=document.createElement('iframe');f.setAttribute('sandbox','allow-scripts');f.dataset.widget=widgetId;const item={html,handler,frame:f};installs.push(item);f.srcdoc=`<meta http-equiv="Content-Security-Policy" content="${csp}"><script>window.spindleSandbox={postMessage:p=>parent.postMessage(p,'*')}</script>${html}`;document.querySelector('#widgets').append(f);return()=>f.remove()}}};
 window.addEventListener('message',e=>{const item=installs.find(x=>x.frame.contentWindow===e.source);if(item)item.handler(e.data)});
 window.mount=()=>new T.TaggedImageController(ctx,T.defaultStudioBehavior(),()=>{},()=>false,()=>{});
 window.inline=mount();
 if(Boolean(inline.previewObserver)!==(compat!==null&&compat>=1))throw Error('Incorrect display-slot capability gate');
 window.job={id:'j',chatId:'c',messageId:'m',swipeId:0,slot:'garden',output:'inline',status:'ready',inserted:true,imageUrl:url,imageId:'draft',clientJobId:'attempt',updatedAt:1};
 window.state=(j,extra={})=>inline.onMessage({type:'tagged_image_job',data:{...j,...extra}});
 window.snapshot=(j)=>inline.onMessage({type:'tagged_image_jobs_result',data:[j]});
 window.emit=(name,data)=>{for(const f of handlers.get(name)||[])f(data)};
 window.check=(v,m)=>{if(!v)throw Error(m)};
 window.noWidget=()=>check(!document.querySelector('iframe[data-widget]'),'committed job must not create a recovery iframe');
 state(job);noWidget();check(installs.length===0,'even transient recovery iframe mount is forbidden');
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for compat,width in [(None,1440),(0.5,390),(1,1440),(2,390)]:
  page=browser.new_page(viewport={'width':width,'height':900});page.set_default_timeout(5000)
  logs=[]; errors=[]; page.on('console',lambda m:logs.append(m.text));page.on('pageerror',lambda e:errors.append(str(e)))
  # Satisfy native image requests without contacting a real service.
  page.route('http://127.0.0.1:2004/**',lambda r:r.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="green"/></svg>'))
  page.set_content('<article data-message-id="m"><div id="prose"></div><div id="widgets"></div></article>');page.add_script_tag(content=front)
  page.evaluate(SETUP,{'compat':compat,'csp':CSP})
  page.wait_for_timeout(650)
  page.evaluate('''()=>{noWidget();check(installs.length===0,'hydration mounted widget');snapshot(job);noWidget();document.querySelector('#prose').innerHTML=row.content;emit('MESSAGE_EDITED',{chatId:'c',message:row});noWidget();document.querySelector('#prose').replaceChildren();snapshot(job);noWidget();job={...job,imageId:'final',imageUrl:url+'/final',updatedAt:2};row.content=figure('j',job.imageUrl);state(job);noWidget();inline.destroy();inline=mount();snapshot(job);noWidget();check(installs.length===0,'resume/derivative/remount mounted iframe');check(sent.length===0,'display must not write or render');}''')
  page.wait_for_timeout(650)
  page.evaluate('''()=>{noWidget();check(installs.length===0,'late hydration mounted iframe');document.querySelector('#prose').innerHTML=row.content;}''')
  page.wait_for_function("document.querySelector('#prose img')?.naturalWidth===16")
  # Genuine attachment error must keep its explicit action and retry only attachment.
  page.evaluate('''()=>{inline.destroy();inline=mount();document.querySelector('#prose').replaceChildren();row.content=tag;window.failed={...job,id:'failed',inserted:false,status:'ready',error:'Attachment failed',tagFingerprint:T.widgetKeyHash(tag),updatedAt:3};state(failed);check(installs.length===1,'missing Attach image recovery');}''')
  page.frame_locator('iframe[data-widget]').get_by_role('button',name='Attach image',exact=True).click()
  page.wait_for_function("sent.length===1 && sent[0].type==='retry_tagged_attachment'")
  page.evaluate('''()=>{noWidget();check(sent[0].jobId==='failed','wrong attachment target');row.content=figure('failed',url);state(failed,{inserted:true,error:'',updatedAt:4});noWidget();check(installs.length===1,'commit recreated recovery iframe');document.querySelector('#prose').innerHTML=row.content;inline.destroy();inline=mount();document.querySelector('#prose').replaceChildren();row.content=tag;const base={...failed,id:'manual',updatedAt:5};state(base,{status:'requested',error:'',imageUrl:''});check(!!document.querySelector('iframe[data-widget]'),'manual approval disappeared');}''')
  page.frame_locator('iframe[data-widget]').get_by_role('button',name='Generate image',exact=True).wait_for()
  page.evaluate('''()=>{state({...failed,id:'manual'},{status:'failed',error:'Provider unavailable',updatedAt:6});}''')
  page.frame_locator('iframe[data-widget]').get_by_role('button',name='Retry',exact=True).wait_for()
  page.evaluate('''()=>{inline.destroy();noWidget();check([...handlers.values()].every(s=>!s.size),'event cleanup');}''')
  assert not errors,errors
  assert not any('violates the following Content Security Policy directive' in m for m in logs),logs
  print(f'PASS native-only recovery: capability={compat} width={width}, delayed hydration, resume, remount, derivative, action retry, manual and cleanup',flush=True)
  page.close()
 browser.close()
