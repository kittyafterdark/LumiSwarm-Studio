"""Compiled Cast-wide optimizer: active wardrobes, shared sources, confirmed refs,
conflict/missing results, safe stop, subsequent optimistic save, responsive modal.
The backend contract exercises the actual scoped commit and native import boundary.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os
ROOT=Path(__file__).resolve().parents[1]
JS=(ROOT/'dist/frontend.js').read_text('utf8').rsplit('export {',1)[0].replace('export function ', 'function ')+'''\nwindow.t={cleanCastLibrary,StudioCastWorkspace,castRegistryReconcile,castWardrobes,STYLES,CAST_PRESENTATION_CSS};'''
ART=(ROOT/'tests/fixtures/cast-portrait.png').read_bytes()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':850});page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.route('**/api/v1/images/**',lambda r:r.fulfill(body=ART,content_type='image/png'))
  page.set_content('''<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><base href="http://studio.local/"><body style="margin:0"><div class="ss-shell" style="height:100dvh;--ss-canvas-bg:#14131a;--ss-panel-bg:#1c1923;--ss-panel-hi:#292532;--ss-text:#efe9f3;--ss-muted:#b4a9c2;--ss-accent:#c9aef5;--ss-accent-soft:#3d304c;--ss-accent-line:#8177b3;--ss-outline:#555064;--ss-border-subtle:#383441;--ss-field-bg:#282432;--ss-primary-bg:#c9aef5;--ss-primary-ink:#1c1624"><div class="ss-cast-workspace" id="cast"></div></div></body>''')
  page.add_script_tag(content=JS)
  page.evaluate('''()=>{
    const style=document.createElement('style');style.textContent=t.STYLES+t.CAST_PRESENTATION_CSS;document.head.append(style);
    const images={neutral:{id:'shared'},joy:{id:'old-joy'},patrol_anger:{id:'missing'},patrol_neutral:{id:'webp'},hidden_neutral:{id:'hidden'},archived_neutral:{id:'archived'}};
    const wardrobes=[{key:'default',name:'Casual',slots:{neutral:'neutral',joy:'joy'}},{key:'patrol',name:'Patrol',slots:{anger:'patrol_anger',neutral:'patrol_neutral'}},{key:'hidden',name:'Hidden',slots:{neutral:'hidden_neutral'}},{key:'archive',name:'Archive',archived:true,slots:{neutral:'archived_neutral'}}];
    window.mock={library:t.cleanCastLibrary({groups:[{id:'g',name:'Cast'},{id:'other',name:'Other'}],members:[{id:'actor',groupId:'g',name:'Actor',prefix:'actor',images,wardrobes,hiddenWardrobes:['hidden']},{id:'second',groupId:'g',name:'Second',prefix:'second',images:{neutral:{id:'shared'},joy:{id:'second-joy'}}},{id:'linked',registryId:'actor',groupId:'other',name:'Actor',prefix:'actor',images,wardrobes}]}),calls:[],callbacks:new Set(),race:true,hold:false,release:null};
    const emit=p=>{for(const fn of mock.callbacks)fn(structuredClone(p))};
    const ctx={onBackendMessage(fn){mock.callbacks.add(fn);return()=>mock.callbacks.delete(fn)},sendToBackend(p){mock.calls.push(structuredClone(p));queueMicrotask(async()=>{
      const reply=(data,type='cast_result')=>emit({type,requestId:p.requestId,data});
      try{
        if(p.type==='load_cast_library'){reply({...mock.library,chatId:'chat'});return}
        if(p.type==='save_cast_library'){if(p.baseSignature!==JSON.stringify(mock.library))throw Error('stale whole-library save');mock.library=t.castRegistryReconcile(mock.library,t.cleanCastLibrary(p.library));reply(mock.library);return}
        if(p.type==='optimize_delivery_image'){
          if(!p.force)throw Error('explicit optimization required');
          if(mock.hold&&p.imageId==='new-joy')await new Promise(resolve=>mock.release=resolve);
          if(p.imageId==='missing')throw Error('Original unavailable to this account');
          if(p.imageId==='webp'||p.imageId.startsWith('optimized-')){reply({id:p.imageId,optimized:false,reason:'already-webp'},'edit_result');return}
          reply({id:'optimized-'+p.imageId,url:'/api/v1/images/optimized-'+p.imageId,optimized:true,originalBytes:2048,encodedBytes:1024},'edit_result');return
        }
        if(p.type==='commit_cast_delivery_optimization'){
          let next=structuredClone(mock.library);if(mock.race){mock.race=false;next.members[0].images.joy={id:'new-joy',url:'/api/v1/images/new-joy'};mock.library=t.castRegistryReconcile(mock.library,next);}
          next=structuredClone(mock.library);const member=next.members.find(m=>m.id===p.memberId),slots=t.castWardrobes(member).find(w=>w.key===p.wardrobeKey).slots;
          const results=p.entries.map(e=>{const physical=slots[e.label];if(!physical||![e.sourceId,e.imageId].includes(member.images[physical]?.id))return {label:e.label,applied:false,reason:'Expression changed or removed; optimized copy retained.'};member.images[physical]={id:e.imageId,url:'/api/v1/images/'+e.imageId};return {label:e.label,applied:true}});
          mock.library=t.castRegistryReconcile(mock.library,next);emit({type:'cast_library_changed',library:mock.library,editChanged:true});reply({library:mock.library,results});return;
        }
        reply({});
      }catch(e){emit({type:'studio_error',requestId:p.requestId,error:e.message})}
    })}};
    window.workspace=new t.StudioCastWorkspace(ctx,document.querySelector('#cast'),()=>[],()=>{throw Error('should not open Expression Studio')},()=>{});
    workspace.openMember('actor');
  }''')
  def open_bulk():
   page.get_by_role('button',name='Cast options').click()
   page.get_by_role('button',name='Optimize cast',exact=True).click()
   d=page.locator('[data-cast-modal="optimize-cast"]');expect(d).to_be_visible();return d
  d=open_bulk()
  expect(d.locator('[data-bulk-percent]')).to_have_text('0%')
  expect(d.locator('.cast-optimize-member')).to_have_count(2)
  expect(d.locator('.cast-optimize-member').first).to_contain_text('2 outfits · 4 expressions')
  assert page.evaluate('mock.calls.filter(c=>c.type==="optimize_delivery_image").length')==0
  assert d.evaluate('(el)=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().width<=innerWidth')
  d.get_by_role('button',name='Optimize cast',exact=True).click()
  expect(d.locator('[data-bulk-percent]')).to_have_text('100%')
  expect(d.locator('[data-bulk-summary]')).to_have_text('6/6 settled · 3 applied · 1 skipped · 1 failed · 1 not applied · 4 → 2 KiB (unique applied sources)')
  assert page.evaluate('mock.calls.filter(c=>c.type==="optimize_delivery_image"&&c.imageId==="shared").length')==1
  assert page.evaluate('mock.calls.filter(c=>c.type==="optimize_delivery_image").every(c=>!["hidden","archived"].includes(c.imageId))')
  assert page.evaluate('mock.calls.filter(c=>c.type==="save_cast_library").length')==0
  assert page.evaluate('mock.library.members.find(m=>m.id==="actor").images.joy.id')=='new-joy'
  assert page.evaluate('mock.library.members.find(m=>m.id==="linked").images.neutral.id')=='optimized-shared'
  assert page.evaluate('mock.library.members.find(m=>m.id==="second").images.joy.id')=='optimized-second-joy'
  d.get_by_text('Result details (3)',exact=True).click()
  expect(d.get_by_text('Original unavailable to this account')).to_be_visible()
  expect(d.get_by_text('Expression changed or removed; optimized copy retained.')).to_be_visible()
  expect(d.get_by_text('Already WebP')).to_be_visible()
  d.get_by_role('button',name='Done',exact=True).click()
  # Cancellation retains the just-completed current conversion and commits it,
  # but never starts another image. Existing WebP is skipped on the retry.
  page.evaluate('mock.hold=true;mock.release=null')
  d=open_bulk();d.get_by_role('button',name='Optimize cast',exact=True).click()
  page.wait_for_function('mock.release!==null')
  count=page.evaluate('mock.calls.filter(c=>c.type==="optimize_delivery_image").length')
  page.keyboard.press('Escape');expect(d).to_be_visible()
  d.get_by_role('button',name='Stop after current image').click()
  page.evaluate('mock.hold=false;mock.release()')
  expect(d.locator('[data-bulk-status]')).to_contain_text('Stopped')
  assert page.evaluate('mock.calls.filter(c=>c.type==="optimize_delivery_image").length')==count
  assert d.locator('[data-bulk-percent]').inner_text()!='100%'
  assert page.evaluate('mock.library.members.find(m=>m.id==="actor").images.joy.id')=='optimized-new-joy'
  d.get_by_role('button',name='Done',exact=True).click()
  # The revision was adopted, so ordinary edits still save.
  page.get_by_role('button',name='Cast options').click();page.get_by_role('button',name='Rename cast').click()
  page.locator('#ss-cast-cast-form input[name=name]').fill('Renamed Cast')
  page.locator('button[form=ss-cast-cast-form]').click()
  page.wait_for_function('mock.library.groups.find(g=>g.id==="g").name==="Renamed Cast"')
  assert not errors,errors
  print(f'Cast-wide optimization {width}px: shared progress, active outfits, mixed results, reuse, stop, subsequent save PASS',flush=True)
  page.close()
 browser.close()
