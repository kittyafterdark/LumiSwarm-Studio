"""Compiled Studio + base or PR native interceptor and prose reconciler.
Usage: LUMIVERSE_SOURCE=/path/to/Lumiverse python tests/inline-preview-browser.py
Requires Node 22+, Python Playwright and Chromium. Host work/readiness hooks and
chat/provider events are mocked; no live provider or native chat writes.
"""
import os, subprocess, base64
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
CORE=Path(os.environ.get('LUMIVERSE_SOURCE','C:/Lumiverse'))
# Type-strip actual host modules. Only their external readiness and display-work
# dependencies are stubbed, not the interception or reconciliation algorithm.
core_sources=[CORE/'frontend/src/lib/spindle/message-interceptors.ts',CORE/'frontend/src/lib/reconcileMessageHtml.ts']
js=subprocess.check_output(['node','--input-type=module','-e',r'''
import fs from 'node:fs';import {stripTypeScriptTypes} from 'node:module';
for(const path of process.argv.slice(1)){
 let source=fs.readFileSync(path,'utf8').replace(/^import(?:[^;\n]*\n)*?[^;\n]* from ['"][^'"]+['"];?\r?\n/gm,'');
 // Explicitly remove the three known runtime import statements, leaving the rest intact.
 source=source.replace(/^import[^\n]*\n/gm,'');
 source=source.replace(/^export /gm,'');
 console.log(stripTypeScriptTypes(source,{mode:'transform',sourceMap:false}));
}''',*[str(p) for p in core_sources]],text=True)
prelude='''function beginChatDisplayWork(){} function endChatDisplayWork(){} function noteMessageTagInterceptorAttached(){} function noteMessageTagInterceptorDetached(){} function clearAttachedMessageTagInterceptors(){} const scheduleMicrotask=queueMicrotask;'''
# Keep host functions in an independent lexical scope, as in real modules.
core=prelude+'\n'+js+'\nwindow.H={registerTagInterceptor,stripMessageTags,dispatchMessageTagIntercepts,createMessageHtmlTree,reconcileMessageHtml};'
frontend=(ROOT/'dist/frontend.js').read_text().rsplit('export {',1)[0].replace('export function ','function ')+ '\nwindow.T={TaggedImageController,defaultStudioBehavior,STYLES,inlineStreamTags,inlinePacketIdentity,widgetKeyHash};'
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width,height in [(1440,900),(390,844),(320,640)]:
  page=browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce');page.set_default_timeout(6000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content('<!doctype html><body></body>')
  page.evaluate('''()=>{document.body.innerHTML='<article data-message-id="live"><div data-component="MessageContent"><div id="prose"></div></div></article>';document.body.style.margin='0';document.querySelector('article').style.width='min(720px,100%)'}''')
  page.add_script_tag(content=core);page.add_script_tag(content=frontend)
  page.evaluate('''()=>{const style=document.createElement('style');style.textContent=T.STYLES;document.head.append(style)}''')
  page.evaluate('''()=>{
   window.events=new Map();window.sent=[];window.widgets=[];window.chatId='chat';window.rows=[];window.delivered=new Set();
   window.emit=(name,data)=>{for(const fn of events.get(name)||[])fn({chatId,...data})};
   window.ctx={host:{extensionInstallationId:'6f4b7a2a-53e0-4d52-a6b7-1eb890785121',capabilities:{'message-tag-display-slot-v1':1}},getActiveChat:()=>({chatId}),sendToBackend:p=>sent.push(structuredClone(p)),events:{on(n,f){if(!events.has(n))events.set(n,new Set());events.get(n).add(f);return()=>events.get(n).delete(f)}},messages:{getRecent:()=>structuredClone(rows),getContent:id=>rows.find(m=>m.id===id)?.content??null,renderWidget:(p,f)=>{const entry={...p,active:true};widgets.push(entry);return()=>entry.active=false}}};
   window.behavior={...T.defaultStudioBehavior(),tagAutoGenerate:true};window.inline=new T.TaggedImageController(ctx,behavior,()=>{},()=>false,()=>{});
   window.unregister=H.registerTagInterceptor(ctx.host.extensionInstallationId,'Studio',{tagName:'swarm-image',attrs:{request:'generate'},removeFromMessage:true,displaySlot:payload=>inline.displaySlot(payload)},payload=>inline.handleTag(payload));
   window.tag=(slot,aspect='4:3',extra='')=>`<swarm-image request="generate" slot="${slot}" aspect="${aspect}" ${extra}>a garden</swarm-image>`;
   window.packet=raw=>T.widgetKeyHash(T.inlinePacketIdentity(T.inlineStreamTags(raw)[0]));
   window.render=(raw,streaming=true,swipe=0)=>{const result=H.stripMessageTags(raw,{messageId:'live',chatId,isUser:false,isStreaming:streaming,swipeIndex:swipe});H.reconcileMessageHtml(document.querySelector('#prose'),H.createMessageHtmlTree(result.content));H.dispatchMessageTagIntercepts(result.intercepts,delivered);return result.content};
   window.anchor=slot=>[...document.querySelectorAll('[data-spindle-tag-display]')].find(n=>n.dataset.spindleTagDisplay===ctx.host.extensionInstallationId && n.dataset.spindleTagDisplayKey.startsWith(slot+':'));
   window.picture=slot=>anchor(slot)?.shadowRoot?.querySelector('img');
   window.progress=(id,preview)=>inline.onMessage({type:'generation_progress',clientJobId:id,data:{preview,step:10,totalSteps:20}});
   window.nativeProgress=(id,preview,extensionIdentifier='swarm_studio')=>inline.onImageGenerationProgress({assetId:id,preview,step:10,totalSteps:20,extensionIdentifier});
   window.state=(job,extra={})=>inline.onMessage({type:'tagged_image_job',data:{...job,...extra}});
   window.make=color=>{const c=document.createElement('canvas');c.width=64;c.height=48;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,64,48);return c.toDataURL()};
   window.a=make('red');window.b=make('green');window.c=make('blue');
   window.one=tag('one');window.two=tag('two','3:2');window.raw='<p>Before</p>'+one+'<p>Between</p>'+two+'<p id="after">After</p>';
   // Simulate a genuinely new provisional row not yet present in getRecent.
   emit('GENERATION_STARTED',{generationId:'gen',targetMessageId:'live',targetSwipeId:0});
   emit('STREAM_TOKEN_RECEIVED',{generationId:'gen',offset:0,token:raw,type:'text'});
   render(raw);
   window.job1={id:'j1',key:'j1',chatId,messageId:'live',generationId:'gen',swipeId:0,slot:'one',output:'inline',packetFingerprint:packet(one),authoredPacketFingerprint:packet(one),awaitingSource:true,status:'generating',clientJobId:'a',inserted:false,displayRatio:4/3,imageUrl:'',error:'',updatedAt:1};
   window.job2={...job1,id:'j2',key:'j2',slot:'two',packetFingerprint:packet(two),authoredPacketFingerprint:packet(two),clientJobId:'b',displayRatio:3/2};
   state(job1);state(job2);progress('a',a);nativeProgress('b',b);
   // A foreign extension's anchor with the same slot and packet is not ours.
   window.foreign=anchor('one').cloneNode(false);foreign.dataset.spindleTagDisplay='swarm_studio';document.body.append(foreign);
  }''')
  page.wait_for_function("picture('one')?.getAttribute('src')===a && picture('two')?.getAttribute('src')===b")
  page.evaluate('''()=>{window.original=anchor('one');window.originalImage=picture('one');window.initialAfter=document.querySelector('#after').getBoundingClientRect().top;window.initialHeight=original.getBoundingClientRect().height;window.beforeCalls=sent.filter(x=>x.type==='tag_generate').length;
   if(beforeCalls!==2)throw Error('native+token admission must remain one per slot');if(foreign.shadowRoot||foreign.dataset.ssPreviewOwned)throw Error('foreign installation anchor claimed');foreign.remove();nativeProgress('a',c);nativeProgress('b',c,'other_extension');nativeProgress('unrelated',b);progress('unrelated',b);render(raw.replace('After','After and continued prose'));}''')
  page.wait_for_function("picture('one')?.getAttribute('src')===c")
  page.evaluate('''()=>{const check=(x,m)=>{if(!x)throw Error(m)};check(anchor('one')===original&&picture('one')===originalImage,'native reconcile remounted live image');check(Math.abs(original.getBoundingClientRect().height-initialHeight)<1,'frame resized');check(Math.abs(document.querySelector('#after').getBoundingClientRect().top-initialAfter)<1,'viewport layout shifted');check(picture('two').getAttribute('src')===b,'cross-attempt contamination');check(sent.filter(x=>x.type==='tag_generate').length===beforeCalls,'display caused render');}''')
  # Saved bitmap must display before terminal/ownership verification, not mutate source.
  page.route('https://studio.test/api/v1/image-gen/results/**',lambda route:route.fulfill(status=200,body=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ZtxsAAAAASUVORK5CYII='),content_type='image/png'))
  page.evaluate('''()=>{window.draft='https://studio.test/api/v1/image-gen/results/draft';state(job1,{status:'ready',imageId:'draft',imageUrl:draft,updatedAt:2});progress('a',a)}''')
  page.wait_for_function("picture('one')?.getAttribute('src')===draft")
  page.evaluate('''()=>{const check=(x,m)=>{if(!x)throw Error(m)};check(picture('one')===originalImage,'draft replaced preview element');check(sent.every(x=>x.type==='tag_generate'),'display attempted persistence or extra RPC');check(Math.abs(document.querySelector('#after').getBoundingClientRect().top-initialAfter)<1,'draft shifted prose');
   // The host remounts the virtualized prose. Restore the scoped preview from memory.
   document.querySelector('#prose').replaceChildren();render(raw); }''')
  page.wait_for_function("picture('one')?.getAttribute('src')===draft && picture('two')?.getAttribute('src')===b")
  # Terminal rewrites both packets, then attaches first bitmap. No fallback widget
  # may appear alongside the still-mounted inline display slot.
  page.evaluate('''()=>{window.saved=raw.replaceAll('a garden','a green garden');rows.push({id:'live',chat_id:chatId,swipe_id:0,content:saved,swipes:[saved],is_user:false});emit('GENERATION_ENDED',{generationId:'gen',messageId:'live',swipeId:0,content:saved});
   window.savedOne=one.replace('a garden','a green garden');window.savedTwo=two.replace('a garden','a green garden');
   state(job1,{status:'ready',imageId:'draft',imageUrl:draft,awaitingSource:false,packetFingerprint:packet(savedOne),updatedAt:3});state(job2,{awaitingSource:false,packetFingerprint:packet(savedTwo),updatedAt:3});render(saved,false); }''')
  page.wait_for_function("picture('one')?.getAttribute('src')===draft && picture('two')?.getAttribute('src')===b")
  page.evaluate('''()=>{const check=(x,m)=>{if(!x)throw Error(m)};window.savedTop=document.querySelector('#after').getBoundingClientRect().top;check(Math.abs(savedTop-initialAfter)<1,'commit packet rewrite shifted layout');
   document.documentElement.dataset.swarmStudioInlineScale='75';
   window.savedTop=document.querySelector('#after').getBoundingClientRect().top;window.scaledHeight=anchor('one').getBoundingClientRect().height;check(Math.abs(anchor('one').getBoundingClientRect().width-document.querySelector('#prose').getBoundingClientRect().width*.75)<1,'preview scale does not match final figure');
   state(job1,{status:'ready',imageId:'draft',imageUrl:draft,awaitingSource:false,inserted:true,packetFingerprint:packet(savedOne),updatedAt:4});check(widgets.every(w=>!w.active),'duplicate recovery widget');
   window.figure=(id,url)=>`<figure data-swarm-studio-image="true" data-swarm-studio-job-id="${id}" data-swarm-studio-slot="one" data-no-island="true" data-swarm-studio-display-ratio="true" style="position:relative;display:block;width:100%;height:auto;aspect-ratio:${4/3};margin:0;overflow:hidden;min-height:0;"><img src="${url}" data-swarm-studio-slot="one" style="position:absolute;inset:0;display:block;width:100%;height:100%;min-width:100%;min-height:100%;max-width:none;max-height:none;object-fit:cover;object-position:center;"></figure>`;
   window.attached=saved.replace(savedOne,figure('j1',draft));rows[0].content=attached;rows[0].swipes[0]=attached;emit('MESSAGE_EDITED',{message:rows[0]}); }''')
  # Backend receipt and source projection precede the native DOM update.
  page.wait_for_timeout(550)
  page.evaluate('''()=>{const check=(x,m)=>{if(!x)throw Error(m)};check(picture('one')?.getAttribute('src')===draft,'draft disappears while native mount is pending');check(widgets.every(w=>!w.active),'late hydration mounted duplicate recovery widget');check(Math.abs(document.querySelector('#after').getBoundingClientRect().top-savedTop)<1,'receipt shifted prose');render(attached,false)}''')
  page.wait_for_function("!anchor('one') && picture('two')?.getAttribute('src')===b")
  page.evaluate('''()=>{const check=(x,m)=>{if(!x)throw Error(m)};check(Math.abs(document.querySelector('#after').getBoundingClientRect().top-savedTop)<1,'native draft changed geometry');check(Math.abs(document.querySelector('figure[data-swarm-studio-job-id="j1"]').getBoundingClientRect().height-scaledHeight)<1,'native figure differs from scaled window');check(document.querySelectorAll('figure[data-swarm-studio-job-id="j1"]').length===1&&widgets.every(w=>!w.active),'duplicate native image or widget');
   const final=attached.replace(draft,'https://studio.test/api/v1/image-gen/results/final');rows[0].content=final;rows[0].swipes[0]=final;render(final,false);state(job1,{status:'ready',imageId:'final',imageUrl:'https://studio.test/api/v1/image-gen/results/final',awaitingSource:false,inserted:true,packetFingerprint:packet(savedOne),updatedAt:5});check(Math.abs(document.querySelector('#after').getBoundingClientRect().top-savedTop)<1,'upscale changed geometry');
   // Identical authored slot in a different swipe must not inherit old pixels.
   rows[0].swipe_id=1;rows[0].content=saved;rows[0].swipes[1]=saved;emit('MESSAGE_SWIPED',{message:rows[0]});render(saved,false,1);progress('b',c); }''')
  page.wait_for_function("[...document.querySelectorAll('[data-spindle-tag-display]')].every(n=>n.dataset.ssPreviewHidden==='true'&&!n.shadowRoot?.querySelector('img[src]'))")
  page.evaluate('''()=>{const check=(x,m)=>{if(!x)throw Error(m)};check(inline.displaySlot({fullMatch:tag('url','4:3','output="url"'),chatId,messageId:'live',displaySwipeIndex:1})===null,'URL mode got window');inline.setBehavior({...behavior,liveInlinePreviews:false});check(inline.displaySlot({fullMatch:one,chatId,messageId:'live',displaySwipeIndex:1})===null,'disabled windows');inline.destroy();unregister();check(inline.previewFrames.size===0&&inline.previewNodes.size===0&&[...events.values()].every(s=>s.size===0),'destroy cleanup');}''')
  assert not errors,errors
  print(f'Inline preview native slot/geometry/ownership {width}px PASS',flush=True);page.close()
 browser.close()
