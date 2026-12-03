"""Exercise the actual compiled Academy parent using a mock public Spindle frame.
The frame is opaque-origin and all network requests are blocked. No live host.
"""
import json,os,base64
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
expect.set_options(timeout=15000)
root=Path(__file__).resolve().parents[1]
packed=json.loads((root/'src/academy/payload.generated.ts').read_text().split('>=',1)[1].strip().rstrip(';'))
bundle=(root/'dist/frontend.js').read_text()
html=(root/'tests/ui-harness.html').read_text().replace('import { setup } from "../dist/frontend.js"',bundle.replace('</script','<\\/script'))
mock='''
    const academyRequests=[], hostRequests=[], academyEvents=new Map();let academyPrefs={dismissed:false,completed:[]};
    window.academyFixture={hold:false,badChunk:false,rejectWrite:false,dropChunkOnce:false,dropWriteOnce:false,holdPreference:false,holdReady:false,frames:0};
    ctx.events.on=(name,fn)=>{let handlers=academyEvents.get(name)||new Set();academyEvents.set(name,handlers);handlers.add(fn);return ()=>handlers.delete(fn)};
    window.academyLogout=()=>academyEvents.get("USER_LOGGED_OUT")?.forEach(fn=>fn());
    const packed=PACKED;
    ctx.uuid={v4:()=>`00000000-0000-4000-8000-${String(academyRequests.length+ ++academyCount).padStart(12,'0')}`};let academyCount=0;
    const send=ctx.sendToBackend.bind(ctx);ctx.sendToBackend=m=>{
      if(!m.type.includes('academy')){hostRequests.push(m);return send(m);}academyRequests.push(m);
      if(m.type==='set_academy_preferences'&&academyFixture.rejectWrite){later({type:'studio_error',requestId:m.requestId,error:'Preference write rejected'});return;}
      if(m.type==='academy_document_chunk'&&academyFixture.hold)return;
      if(m.type==='get_academy_preferences'&&academyFixture.holdPreference)return;
      let data=academyPrefs;
      if(m.type==='set_academy_preferences'){academyPrefs={dismissed:m.dismissed??academyPrefs.dismissed,completed:[...new Set([...academyPrefs.completed,...(m.completedLesson?[m.completedLesson]:[])])]};data=academyPrefs;}
      if(m.type==='academy_document_chunk'){const text=packed[m.document];data={document:m.document,offset:m.offset,total:text.length,chunk:text.slice(m.offset,m.offset+96*1024)};}
      if(m.type==='academy_document_chunk'&&academyFixture.badChunk)data.offset+=1;
      if(m.type==='academy_document_chunk'&&m.offset===96*1024&&academyFixture.dropChunkOnce){academyFixture.dropChunkOnce=false;const late={type:'academy_result',requestId:m.requestId,data};setTimeout(()=>later(late),12500);return;}
      if(m.type==='set_academy_preferences'&&academyFixture.dropWriteOnce){academyFixture.dropWriteOnce=false;return;}
      later({type:'academy_result',requestId:m.requestId,data});
    };
    ctx.dom.createSandboxFrame=options=>{if(options.allowEval!==false||options.autoResize!==false)throw Error('Unexpected sandbox options');academyFixture.frames++;const el=document.createElement('iframe');el.setAttribute('sandbox','allow-scripts');let callbacks=[];const listener=e=>{if(e.source===el.contentWindow&&e.origin==='null'&&!(academyFixture.holdReady&&e.data?.type==='academy-ready'))callbacks.forEach(fn=>fn(e.data))};window.addEventListener('message',listener);
      const bridge=`<scr`+`ipt>window.spindleSandbox={postMessage:p=>parent.postMessage(p,'*'),onMessage:f=>{window.addEventListener('message',e=>f(e.data));return ()=>{}}};</scr`+`ipt>`;el.srcdoc=options.html.replace('<head>','<head>'+bridge);
      return {element:el,onMessage:fn=>{callbacks.push(fn);return ()=>{callbacks=callbacks.filter(x=>x!==fn)}},postMessage:m=>el.contentWindow.postMessage(m,'*'),destroy(){window.removeEventListener('message',listener);el.remove();}};
    };
    window.academyRequests=academyRequests;window.getAcademyPrefs=()=>academyPrefs;window.academyHostRequests=hostRequests;window.academyStudio=()=>activeStudio;
    setup(ctx);
'''.replace('PACKED',json.dumps(packed))
html=html.replace('    setup(ctx)\n    drawerRoot.querySelector("button").click()',mock)
widths=[int(v) for v in os.environ.get('ACADEMY_WIDTHS','1440,390,320').split(',')]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in ([] if os.environ.get("ACADEMY_COURSES_ONLY") or os.environ.get("ACADEMY_PENDING_ONLY") else widths):
  page=b.new_page(viewport={'width':width,'height':900 if width>=600 else 844 if width>=390 else 640});page.route('**/*',lambda r:r.abort());page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html)
  entry=page.locator('[data-academy-open=all]').first;expect(entry).to_be_visible();page.wait_for_function('academyRequests.length===1');assert page.evaluate('academyRequests[0].type')=='get_academy_preferences'
  dialog=page.locator('.ss-academy-dialog');close=page.get_by_role('button',name='Close Academy');home=page.get_by_role('button',name='All lessons');start=page.get_by_role('button',name='Start guided lesson')
  def select(id):
   page.locator(f'[data-lesson={id}]').click()
   start.click()
  # The catalog must survive host button defaults, retain distinct text rows,
  # and expose every lesson without horizontal overflow.
  page.add_style_tag(content='button { display:inline-flex; align-items:center; justify-content:center; text-align:center; } button.primary { background:transparent!important; }')
  entry.click();expect(home).to_be_hidden();expect(dialog.locator('[data-lesson]')).to_have_count(16);expect(dialog.locator('.ss-academy-section')).to_have_count(4)
  assert dialog.locator('progress').evaluate('(e)=>e.max===16&&e.value===0')
  assert dialog.locator('[data-lesson]').evaluate_all("cards=>cards.every(c=>{const title=c.querySelector('.ss-academy-lesson-title').getBoundingClientRect(),desc=c.querySelector('.ss-academy-lesson-description').getBoundingClientRect(),foot=c.querySelector('.ss-academy-lesson-footer').getBoundingClientRect();return getComputedStyle(c).display==='grid'&&getComputedStyle(c).textAlign==='left'&&title.bottom<=desc.top&&desc.bottom<=foot.top&&c.scrollWidth<=c.clientWidth+1})")
  assert dialog.locator('main').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  expect(dialog.locator('.ss-academy-mascot')).to_be_visible();assert dialog.locator('.ss-academy-mascot').evaluate('(e)=>e.complete&&e.naturalWidth>0')
  theme=page.add_style_tag(content=':root{--lumiverse-bg:#f4f5f6;--lumiverse-fill:#ffffff;--lumiverse-fill-subtle:#e6ebee;--lumiverse-border:#c6d0d6;--lumiverse-text:#19232a;--lumiverse-text-muted:#465561;--lumiverse-accent:#256b5a;--lumiverse-accent-text:#ffffff;}')
  expect(dialog).to_have_css('background-color','rgb(244, 245, 246)');expect(dialog.locator('h2')).to_have_css('color','rgb(25, 35, 42)');expect(dialog.locator('.ss-academy-kicker')).to_have_css('color','rgb(37, 107, 90)')
  if os.environ.get('ACADEMY_SCREENSHOTS'): page.screenshot(path=os.path.join(os.environ['ACADEMY_SCREENSHOTS'],f'light-{width}.png'))
  theme.evaluate('(e)=>e.remove()');page.wait_for_timeout(180)
  if os.environ.get('ACADEMY_SCREENSHOTS'): page.screenshot(path=os.path.join(os.environ['ACADEMY_SCREENSHOTS'],f'catalog-{width}.png'))
  close.click()
  # First transfer is interrupted, and the next rejects a malformed chunk.
  entry.click();page.evaluate('academyFixture.hold=true');page.locator('[data-lesson=edit]').click();expect(dialog.locator('.ss-academy-launch')).to_be_visible();expect(start).to_have_css('min-height','42px');assert start.evaluate('(e)=>getComputedStyle(e).backgroundColor!=="rgba(0, 0, 0, 0)"');assert dialog.locator('.ss-academy-launch').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1');
  if os.environ.get('ACADEMY_SCREENSHOTS'):page.screenshot(path=os.path.join(os.environ['ACADEMY_SCREENSHOTS'],f'intro-{width}.png'))
  start.click();page.wait_for_function('academyRequests.some(m=>m.type==="academy_document_chunk")');expect(dialog.locator('.ss-academy-loading-panel')).to_be_visible();expect(dialog.get_by_role('button',name='Cancel loading')).to_be_visible()
  if os.environ.get('ACADEMY_SCREENSHOTS'):page.screenshot(path=os.path.join(os.environ['ACADEMY_SCREENSHOTS'],f'loading-{width}.png'))
  dialog.get_by_role('button',name='Cancel loading').click();expect(start).to_be_visible();home.click();page.evaluate('academyFixture.hold=false;academyFixture.badChunk=true');select('edit');expect(dialog.get_by_text('Incomplete or invalid Academy document.')).to_be_visible();assert page.evaluate('academyFixture.frames')==0
  page.evaluate('academyFixture.badChunk=false;academyFixture.dropChunkOnce=true');home.click();select('theater');f=page.frame_locator('.ss-academy-dialog iframe');expect(f.locator('.academy-bubble h2')).to_have_text('Meet the Cast',timeout=20000)
  retry=page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk"&&m.document==="theater"&&m.offset===96*1024)');assert len(retry)==2 and retry[0]['requestId']!=retry[1]['requestId'],retry
  expect(dialog.locator('.ss-academy-loading-panel')).to_have_count(0)
  expect(page.locator('.ss-academy-dialog iframe')).to_have_attribute('sandbox','allow-scripts')
  # The lesson cannot read the host's parent document.
  assert f.locator('html').evaluate('()=>{try{void parent.document.body;return false}catch{return true}}')
  # Back restores the previous lesson position, then finish normally.
  f.locator('[data-tour-action=next]').click();f.locator('[data-tour-action=back]').click();expect(f.locator('.academy-bubble h2')).to_have_text('Meet the Cast')
  page.evaluate('academyFixture.rejectWrite=true')
  for i in range(4): f.locator('[data-tour-action=next]').click()
  expect(dialog.get_by_role('heading',name='Lesson complete!')).to_be_visible();expect(dialog.locator('iframe')).to_have_count(0);expect(dialog.get_by_text('Preference write rejected')).to_be_visible();assert not page.evaluate('getAcademyPrefs().completed.includes("theater")')
  dialog.get_by_role('button',name='Back to all lessons').click();expect(dialog.locator('[data-lesson=theater]')).to_have_attribute('data-completed','false')
  page.evaluate('academyFixture.rejectWrite=false');dialog.get_by_role('button',name='Retry completion: A little café rehearsal').click();page.wait_for_function('getAcademyPrefs().completed.includes("theater")');expect(dialog.locator('[data-lesson=theater]')).to_have_attribute('data-completed','true');assert dialog.locator('progress').evaluate('(e)=>e.value===1');count=page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk").length');select('theater');expect(f.locator('.academy-bubble h2')).to_have_text('Meet the Cast');assert page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk").length')==count;f.locator('[data-tour-action=skip]').click();expect(dialog.locator("[data-lesson=theater]")).to_have_attribute("data-completed","true")
  # A committed mutation whose acknowledgement is lost is reconciled, never replayed.
  if width==1440:
   writes=page.evaluate('academyRequests.filter(m=>m.type==="set_academy_preferences").length');page.evaluate('academyFixture.dropWriteOnce=true');page.get_by_role('button',name='Dismiss contextual guides').click();expect(page.get_by_role('button',name='Restore contextual guides')).to_be_visible(timeout=22000);assert page.evaluate('getAcademyPrefs().dismissed');assert page.evaluate('academyRequests.filter(m=>m.type==="set_academy_preferences").length')==writes+1;page.get_by_role('button',name='Restore contextual guides').click();page.wait_for_function('getAcademyPrefs().dismissed===false')
  # Rejected preference write keeps the confirmed value; retry succeeds.
  page.evaluate('academyFixture.rejectWrite=true');page.get_by_role('button',name='Dismiss contextual guides').click();expect(dialog.get_by_text('Preference write rejected')).to_be_visible();assert not page.evaluate('getAcademyPrefs().dismissed');page.evaluate('academyFixture.rejectWrite=false');page.get_by_role('button',name='Dismiss contextual guides').click();page.wait_for_function('getAcademyPrefs().dismissed===true');page.get_by_role('button',name='Restore contextual guides').click();page.wait_for_function('getAcademyPrefs().dismissed===false');close.click();expect(dialog).to_have_count(0)
  # Real headings and Settings entry must work without switching workspaces.
  page.locator('.ss-launcher').get_by_role('button',name='Open Studio').click();shell=page.locator('.ss-shell');expect(shell).to_be_visible()
  for view,lesson in [('styles','styles'),('visuals','visuals'),('edit','edit'),('finalize','finalize')]:
   shell.locator(f'[data-action=studio-view][data-view={view}]').click();guide=shell.locator(f'[data-academy-guide={lesson}]');expect(guide).to_be_visible();guide.click();expect(start).to_be_visible();close.click();expect(shell).to_have_attribute('data-studio-view',view)
  # Finish a contextual lesson and return to its original workspace.
  shell.locator('[data-action=studio-view][data-view=visuals]').click();shell.locator('[data-academy-guide=visuals]').click();start.click();expect(f.locator('.academy-step')).to_be_visible();n=int(f.locator('.academy-step').inner_text().split('/')[-1]);
  for i in range(n):
   expect(f.locator('.academy-step')).to_have_text(f'{i+1} / {n}');f.locator('[data-tour-action=next]').click()
  expect(dialog.get_by_text('Your completion is saved. Replay anytime.')).to_be_visible();dialog.get_by_role('button',name='Return to workspace').click();expect(dialog).to_have_count(0);expect(shell).to_have_attribute('data-studio-view','visuals')
  # Actual Studio custom swatches and radius are reflected in the catalog.
  shell.locator('[data-action=toggle-config]').click();shell.locator('[data-settings-tab=theme]').click()
  for key,value in [('canvas','#232e34'),('accent','#ffbb44'),('raised','#394b56'),('text','#e5eaf0')]:
   shell.locator(f'[data-role=appearance-color][data-color-key={key}]').evaluate('(e,v)=>{e.value=v;e.dispatchEvent(new Event("input",{bubbles:true}))}',value)
  shell.locator('[data-role=appearance-radius]').evaluate('(e)=>{e.value="4";e.dispatchEvent(new Event("input",{bubbles:true}))}')
  shell.locator('[data-settings-tab=general]').click();shell.locator('[data-academy-open=all]').click();expect(dialog).to_have_css('background-color','rgb(35, 46, 52)');expect(dialog.locator('.ss-academy-kicker')).to_have_css('color','rgb(255, 187, 68)');expect(dialog.locator('[data-lesson=edit]')).to_have_css('background-color','rgb(57, 75, 86)');expect(dialog.locator('[data-lesson=edit]')).to_have_css('border-radius','9px')
  if os.environ.get('ACADEMY_SCREENSHOTS'): page.screenshot(path=os.path.join(os.environ['ACADEMY_SCREENSHOTS'],f'custom-{width}.png'))
  close.click();shell.locator('[data-settings-tab=theme]').click();shell.locator('[data-action=reset-appearance]').click();page.evaluate('academyStudio().closeConfigPopover()')
  # Library and the settings fallback can be opened without a practice download.
  page.evaluate('academyStudio().openLibrary()');g=shell.locator('[data-academy-guide=library]');expect(g).to_be_visible();g.click();expect(start).to_be_visible();close.click();page.evaluate('academyStudio().closeOutputLibrary()')
  shell.locator('[data-action=toggle-config]').click();shell.locator('[data-settings-tab=general]').click();shell.locator('[data-academy-open=all]').click();expect(dialog).to_be_visible();page.get_by_role('button',name='Dismiss contextual guides').click();page.wait_for_function('getAcademyPrefs().dismissed===true');close.click();assert page.evaluate('document.documentElement.dataset.ssAcademyGuides')=='hidden';shell.locator('[data-academy-open=all]').click();page.get_by_role('button',name='Restore contextual guides').click();page.wait_for_function('getAcademyPrefs().dismissed===false');close.click()
  # Logout cancels in-flight requests and suppresses subsequent entry.
  shell.locator('[data-academy-open=all]').click();count=page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk").length');page.evaluate('academyFixture.holdReady=true');select('edit');expect(dialog.locator('progress')).to_be_visible();expect(dialog.locator('iframe')).to_have_count(1);assert page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk").length')==count;page.evaluate('academyLogout()');expect(dialog).to_have_count(0);assert page.evaluate('document.documentElement.dataset.ssAcademyGuides')=='hidden'
  assert not errors,errors
  assert page.evaluate('academyHostRequests.every(m=>!(/^(generate|save_cast_library|delete_output|bulk_delete_outputs|finalize_stage|optimize_delivery_image)$/.test(m.type)))')
  print(f'Academy parent {width}: lazy transfer, delayed/invalid/aborted chunks, cache reuse, frame isolation, preference reconciliation, workspace guides, logout PASS',flush=True);page.close()
  if width==1440:
   # A silent initial preference read must not prevent starting a lesson.
   page=b.new_page(viewport={'width':width,'height':900});page.route('**/*',lambda r:r.abort());page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html.replace('holdPreference:false','holdPreference:true'))
   entry=page.locator('[data-academy-open=all]').first;expect(entry).to_be_visible();entry.click();dialog=page.locator('.ss-academy-dialog');dialog.locator('[data-lesson=theater]').click();start=dialog.get_by_role('button',name='Start guided lesson');expect(start).to_be_enabled();start.click();f=page.frame_locator('.ss-academy-dialog iframe');expect(f.locator('.academy-bubble h2')).to_have_text('Meet the Cast');assert page.evaluate('academyRequests.filter(m=>m.type==="get_academy_preferences").length')==1
   # Completion while the initial read is pending keeps the graduation screen visible.
   for i in range(4): f.locator('[data-tour-action=next]').click()
   expect(dialog.get_by_role('heading',name='Lesson complete!')).to_be_visible();expect(dialog.get_by_text('Your completion is saved. Replay anytime.')).to_be_visible(timeout=3000);assert page.evaluate('academyFixture.holdPreference');page.evaluate('academyFixture.holdPreference=false');assert page.evaluate('getAcademyPrefs().completed.includes("theater")')
   dialog.get_by_role('button',name='Back to all lessons').click();dialog.locator('[data-lesson=edit]').click();page.evaluate('academyFixture.hold=true');start.click();expect(dialog.get_by_text('Connection interrupted · retrying this part…')).to_be_visible(timeout=8000);expect(dialog.get_by_text('Practice download interrupted at 0%. Start the lesson again when the connection is ready.')).to_be_visible(timeout=15000);expect(start).to_be_enabled();assert not errors,errors;page.close();print('Academy startup preference isolation and exhausted read recovery PASS',flush=True)
 # Course traversal includes the Studio-to-Theater document boundary.
 course_title,course_lessons=('Behind the scenes',['widgets','genesis','settings','theater-controls']) if os.environ.get('ACADEMY_NEW_COURSE') else ('Bring a story to life',['cast','expressions','backgrounds','theater'])
 for width in ([] if os.environ.get("ACADEMY_PENDING_ONLY") else widths):
  page=b.new_page(viewport={'width':width,'height':900 if width>=600 else 844 if width>=390 else 640});page.route('**/*',lambda r:r.abort());page.set_default_timeout(15000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html)
  page.locator('[data-academy-open=all]').first.click();dialog=page.locator('.ss-academy-dialog');f=page.frame_locator('.ss-academy-dialog iframe');course=dialog.get_by_role('button',name=f'Take course: {course_title}')
  expect(dialog.locator('[data-course]')).to_have_count(4);assert dialog.locator('main').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
  page.evaluate('academyFixture.hold=true');course.click();expect(dialog.locator('.ss-academy-loading-panel')).to_be_visible();assert dialog.locator('.ss-academy-mascot').get_attribute('src')=='data:image/webp;base64,'+base64.b64encode((root/'docs/academy/assets/chibi-gabi-investigate.webp').read_bytes()).decode()
  dialog.get_by_role('button',name='Cancel loading').click();expect(dialog.locator('.ss-academy-launch .ss-academy-kicker')).to_have_text(f'{course_title} · Lesson 1 of 4');page.evaluate('academyFixture.hold=false');dialog.get_by_role('button',name='Start guided lesson').click()
  count=None
  for i,lesson in enumerate(course_lessons):
   expect(f.locator('.academy-step')).to_be_visible();expect(dialog.locator('.ss-academy-shell-header small')).to_contain_text(f'Lesson {i+1} of 4');assert page.evaluate('academyFixture.frames')==i+1;assert dialog.locator('iframe').count()==1
   if i==0:count=page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk"&&m.document==="studio").length')
   if i==1:page.evaluate('academyFixture.rejectWrite=true')
   n=int(f.locator('.academy-step').inner_text().split('/')[-1])
   for j in range(n):
    expect(f.locator('.academy-step')).to_have_text(f'{j+1} / {n}');f.locator('[data-tour-action=next]').click()
   if i==1:
    expect(dialog.get_by_text('Preference write rejected')).to_be_visible();expect(dialog.get_by_role('button',name='Next lesson')).to_have_count(0);page.evaluate('academyFixture.rejectWrite=false');dialog.get_by_role('button',name='Retry saving completion').click()
   expect(dialog.get_by_text('Your completion is saved. Replay anytime.')).to_be_visible();expect(dialog.locator('.ss-academy-course-route [data-state=done]')).to_have_count(i+1);assert page.evaluate('(id)=>getAcademyPrefs().completed.includes(id)',lesson);assert page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk"&&m.document==="studio").length')==count
   expect(dialog.get_by_role('heading',name='Course complete!' if i==3 else 'Lesson complete!')).to_be_visible();assert dialog.locator('iframe').count()==0
   if i<3:dialog.get_by_role('button',name='Next lesson').click()
  if os.environ.get('ACADEMY_SCREENSHOTS'):page.screenshot(path=os.path.join(os.environ['ACADEMY_SCREENSHOTS'],f'course-complete-{width}.png'))
  dialog.get_by_role('button',name='Back to all lessons').click();expect(dialog.locator('[data-completed=true]')).to_have_count(4);count=page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk").length');course.click();expect(f.locator('.academy-step')).to_be_visible();assert page.evaluate('academyRequests.filter(m=>m.type==="academy_document_chunk").length')==count;f.locator('[data-tour-action=skip]').click();expect(dialog.locator('[data-lesson]')).to_have_count(16);expect(dialog.locator('[data-completed=true]')).to_have_count(4)
  assert not errors,errors;print(f'Academy course {width}: ordered lessons, canceled loading, save recovery, cross-document transition, replay and exit PASS',flush=True);page.close()
 if os.environ.get('ACADEMY_PENDING_ONLY'):
  page=b.new_page(viewport={'width':1440,'height':900});page.route('**/*',lambda r:r.abort());page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(html)
  page.locator('[data-academy-open=all]').first.click();dialog=page.locator('.ss-academy-dialog');dialog.locator('[data-lesson=theater]').click();dialog.get_by_role('button',name='Start guided lesson').click();f=page.frame_locator('.ss-academy-dialog iframe');expect(f.locator('.academy-step')).to_be_visible();page.evaluate('academyFixture.dropWriteOnce=true')
  for i in range(4): f.locator('[data-tour-action=next]').click()
  expect(dialog.get_by_text('Saving your completion… You can return while this finishes.')).to_be_visible();dialog.get_by_role('button',name='Back to all lessons').click();expect(dialog.locator('[data-lesson=theater]')).to_have_attribute('data-completed','false');expect(dialog.locator('[data-lesson=theater]')).to_have_attribute('data-completed','true',timeout=12000);assert page.evaluate('academyRequests.filter(m=>m.type==="set_academy_preferences").length')==1;assert not errors,errors;page.close();print('Academy pending completion: return immediately, confirm after lost response, single write PASS',flush=True)
 b.close()
