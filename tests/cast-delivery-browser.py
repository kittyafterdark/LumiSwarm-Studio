"""Compiled Expression Studio + Cast workspace with a revision-aware mock host.
The backend contract separately exercises the actual commit handler.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os
ROOT=Path(__file__).resolve().parents[1]
JS=(ROOT/'dist/frontend.js').read_text('utf8').rsplit('export {',1)[0].replace('export function ', 'function ')+'''\nwindow.t={cleanCastLibrary,StudioCastWorkspace,castRegistryReconcile,castWardrobes,openCharacterExpressions,STYLES,CAST_PRESENTATION_CSS};'''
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
    const images={neutral:{id:'native-import'},joy:{id:'old-joy'},anger:{id:'missing'},sadness:{id:'existing-webp'}};
    window.mock={library:t.cleanCastLibrary({groups:[{id:'g',name:'Cast'},{id:'other',name:'Other'}],members:[{id:'actor',groupId:'g',name:'Actor',prefix:'actor',images},{id:'linked',registryId:'actor',groupId:'other',name:'Actor',prefix:'actor',images}]}),calls:[],callbacks:new Set(),race:true};
    const emit=p=>{for(const fn of mock.callbacks)fn(structuredClone(p))};
    const ctx={onBackendMessage(fn){mock.callbacks.add(fn);return()=>mock.callbacks.delete(fn)},sendToBackend(p){mock.calls.push(structuredClone(p));queueMicrotask(()=>{
      const reply=data=>emit({type:'cast_result',requestId:p.requestId,data});
      try{
        if(p.type==='load_cast_library'){reply({...mock.library,chatId:'chat'});return}
        if(p.type==='save_cast_library'){if(p.baseSignature!==JSON.stringify(mock.library))throw Error('stale whole-library save');mock.library=t.castRegistryReconcile(mock.library,t.cleanCastLibrary(p.library));reply(mock.library);return}
        if(p.type==='commit_cast_delivery_optimization'){
          // A newer authoritative expression lands while encoding is in progress.
          let next=structuredClone(mock.library);if(mock.race){next.members[0].images.joy={id:'new-joy',url:'/api/v1/images/new-joy'};mock.library=t.castRegistryReconcile(mock.library,next);}
          next=structuredClone(mock.library);const member=next.members.find(m=>m.id===p.memberId),slots=t.castWardrobes(member).find(w=>w.key===p.wardrobeKey).slots;
          const results=p.entries.map(e=>{const physical=slots[e.label];if(member.images[physical]?.id!==e.sourceId)return {label:e.label,applied:false,reason:'Expression changed or removed; optimized copy retained.'};member.images[physical]={id:e.imageId,url:'/api/v1/images/'+e.imageId};return {label:e.label,applied:true}});
          mock.library=t.castRegistryReconcile(mock.library,next);emit({type:'cast_library_changed',library:mock.library,editChanged:true});reply({library:mock.library,results});return;
        }
        reply({});
      }catch(e){emit({type:'studio_error',requestId:p.requestId,error:e.message})}
    })}};
    window.workspace=new t.StudioCastWorkspace(ctx,document.querySelector('#cast'),()=>[],cast=>{window.opened=cast;window.dialog=t.openCharacterExpressions(document.querySelector('.ss-shell'),{cast,folder:{id:'cast:actor',name:'Actor',imageIds:[],binding:null,updatedAt:0},family:'',model:'',workflows:[],checkpoints:[],loras:[],stacks:[],inheritedRecipe:{},samplers:[],schedulers:[],presets:[],deleteDrafts:false,pickImage:()=>{},refresh:()=>{},saveLocalPNG:async()=>{throw Error('unused')},request:async(type)=>type==='load_expression_bank'?[]:null,optimize:async(im)=>{if(im.id==='missing')throw Error('Original unavailable to this account');if(im.id==='existing-webp'||im.id.startsWith('optimized-'))return {...im,optimized:false,reason:'already-webp'};return {id:'optimized-'+im.id,url:'/api/v1/images/optimized-'+im.id,optimized:true,originalBytes:2048,encodedBytes:1024}}})},()=>{});
    workspace.openMember('actor');
  }''')
  page.locator('[data-cast-action="member-tab"][data-tab="expressions"]').click()
  page.locator('[data-cast-action="expressions"]').click()
  dialog=page.locator('.ss-expression-dialog');expect(dialog).to_be_visible()
  for _ in range(3):dialog.get_by_role('button',name='Next / Skip',exact=True).click()
  # Select every ready row explicitly (the defaults vary by release).
  for label in ('neutral','joy','anger','sadness'):
   cb=dialog.get_by_role('checkbox',name='Select '+label,exact=True)
   if not cb.is_checked(): cb.check()
  dialog.get_by_role('button',name='Optimize selected',exact=True).click()
  expect(dialog.get_by_text('1 optimized · 2 → 1 KiB · originals retained · 1 skipped · 1 failed · 1 not applied',exact=True)).to_be_visible()
  notes=dialog.locator('[data-expression-optimization]').all_text_contents()
  assert 'Optimized · original retained' in notes and 'Expression changed or removed; optimized copy retained.' in notes and 'Original unavailable to this account' in notes and 'Already WebP' in notes,notes
  assert page.evaluate('mock.calls.filter(c=>c.type==="commit_cast_delivery_optimization").length')==1
  assert page.evaluate('mock.library.members.every(m=>m.images.neutral.id==="optimized-native-import"&&m.images.joy.id==="new-joy")')
  assert page.evaluate('opened.member.images.joy.id')=='old-joy' # no phantom conversion
  # A subsequent full publish must still reject the stale workshop projection.
  dialog.locator('[data-expression-focus=run-send]').click()
  expect(dialog.get_by_text('Reopen the wardrobe before publishing',exact=False)).to_be_visible()
  assert page.evaluate('mock.library.members.every(m=>m.images.joy.id==="new-joy")')
  # Reload the authoritative set and verify a clean retry plus subsequent save.
  dialog.get_by_role('button',name='Close',exact=True).first.click()
  expect(dialog).not_to_be_visible()
  page.evaluate('mock.race=false')
  page.locator('[data-cast-action="expressions"]').click()
  expect(dialog).to_be_visible()
  for _ in range(3):dialog.get_by_role('button',name='Next / Skip',exact=True).click()
  dialog.get_by_role('button',name='Optimize selected',exact=True).click()
  expect(dialog.get_by_text('1 optimized · 2 → 1 KiB · originals retained · 2 skipped · 1 failed',exact=True)).to_be_visible()
  assert page.evaluate('mock.library.members.every(m=>m.images.joy.id==="optimized-new-joy")')
  dialog.locator('[data-expression-focus=run-send]').click()
  expect(dialog.get_by_text('Saved 4 expressions to Actor.',exact=True)).to_be_visible()
  assert not errors,errors
  print(f'Cast optimization {width}px: mixed batch, scoped commit, concurrent edit, per-row feedback, stale publish protection PASS',flush=True)
  page.close()
 browser.close()
