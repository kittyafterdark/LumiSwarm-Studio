"""Compact Cast workspace: real compiled host, scoped mock transport and touch viewports."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
ROOT=Path(__file__).resolve().parents[1]
JS=(ROOT/'dist/frontend.js').read_text('utf8').rsplit('export {',1)[0].replace('export function ', 'function ')+'''\nwindow.t={cleanCastLibrary,StudioCastWorkspace,StudioCastNarrative,castRenderIslands,STYLES,CAST_PRESENTATION_CSS,cleanCastCardOverride,cleanCastMemberPreference};'''
ART=(ROOT/'tests/fixtures/cast-portrait.png').read_bytes()
(ROOT/'test-results').mkdir(exist_ok=True)
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
 for width in (1440,650,390,320):
  page=browser.new_page(viewport={'width':width,'height':860},has_touch=width<=720);errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
  page.route('**/api/v1/images/**',lambda route:route.fulfill(content_type='image/png',body=ART))
  page.set_content('''<!doctype html><html><head><base href="http://cast.local/"></head><body style="margin:0;background:#15131a;color:#f0eaf2;font:14px system-ui"><div class="ss-shell"><div class="ss-cast-workspace" id="cast" style="width:min(1360px,100%);height:820px;overflow:auto"></div></div><main id="chat" style="width:min(100%,640px)"></main></body></html>''')
  page.add_script_tag(content=JS)
  page.evaluate('''()=>{
    const style=document.createElement('style');style.textContent=t.STYLES+t.CAST_PRESENTATION_CSS;document.head.append(style);
    window.mock={library:t.cleanCastLibrary({groups:[{id:'crew',name:'BNHA',inject:true}],members:[{id:'actor',groupId:'crew',name:'Katsuki',prefix:'katsuki',identityPrompt:'blond hair',images:{neutral:{id:'casual-neutral'},joy:{id:'casual-joy'},'patrol-neutral':{id:'hero-neutral'},'patrol-confident':{id:'hero-confident'}}},{id:'mina',groupId:'crew',name:'Mina',prefix:'mina',images:{neutral:{id:'mina-neutral'}}}],chatGroups:{chat:'crew'}}),calls:[],callbacks:new Set(),opened:null,overrides:{},preferences:{}};
    for(let i=0;i<24;i++)mock.library.members[0].images['extra-'+i]={id:'extra-'+i,url:'/api/v1/images/extra-'+i};mock.library=t.cleanCastLibrary(mock.library);
    const emit=p=>{for(const fn of [...mock.callbacks])fn(structuredClone(p))};mock.emit=emit;
    window.ctx={getActiveChat:()=>({chatId:'chat'}),dom:{listMessageElements:()=>[{messageId:'m1',element:document.querySelector('#chat')}],getMessageId:()=> 'm1'},messages:{getRecent:()=>[{id:'m1',chat_id:'chat',swipe_id:0}]},events:{on:()=>()=>{}},onBackendMessage(fn){mock.callbacks.add(fn);return()=>mock.callbacks.delete(fn)},sendToBackend(p){mock.calls.push(structuredClone(p));queueMicrotask(()=>{
      const reply=data=>emit({type:'cast_result',requestId:p.requestId,data});
      if(p.type==='load_cast_library')reply({...mock.library,chatId:'chat'});
      else if(p.type==='save_cast_library'){
        if(p.baseSignature!==JSON.stringify(mock.library)){emit({type:'studio_error',requestId:p.requestId,error:'Fixture stale write'});return}
        mock.library=t.cleanCastLibrary(p.library);reply(mock.library);emit({type:'cast_library_changed',library:mock.library});
      }else if(p.type==='load_cast_card_overrides')emit({type:'cast_card_overrides_result',requestId:p.requestId,chatId:p.chatId,data:mock.overrides,preferences:mock.preferences});
      else if(p.type==='set_cast_card_override'){if(p.override)mock.overrides[p.key]=t.cleanCastCardOverride(p.override);else delete mock.overrides[p.key];emit({type:'cast_card_override_result',requestId:p.requestId,chatId:p.chatId,key:p.key,override:p.override})}
    })}};
    window.workspace=new t.StudioCastWorkspace(ctx,document.querySelector('#cast'),()=>[],options=>mock.opened=options,()=>{},undefined,(image,target)=>mock.edit={image,target});
  }''')
  page.set_default_timeout(7000)
  page.locator('.cast-card[data-id=crew]').click()
  action=lambda key:page.locator(f'[data-cast-action="{key}"]')
  modal=page.locator('#ss-cast-dialog')
  grid=page.locator('[data-cast-expression-grid]')
  assert grid.locator('[data-expression-slot]').count()==28
  toggle=action('roster-open')
  if width<=720:
   assert toggle.is_visible()
   assert page.locator('.workspace>.roster').is_hidden()
   sizes=grid.locator('.expression-tile').first.evaluate("e=>{const img=e.querySelector('img').getBoundingClientRect(),actions=e.querySelector('.cast-expression-actions').getBoundingClientRect();return {imageBottom:img.bottom,actionsTop:actions.top,actionsRight:actions.right,tileRight:e.getBoundingClientRect().right}}")
   assert sizes['actionsTop']>=sizes['imageBottom']-1 and sizes['actionsRight']<=sizes['tileRight']+1,sizes
   assert page.locator('.head-actions').evaluate("e=>Array.from(e.children).every(b=>b.getBoundingClientRect().height<=36 && b.getBoundingClientRect().width<e.clientWidth*.85)")
   page.locator('#cast').evaluate('e=>e.scrollTop=420')
   before=page.locator('#cast').evaluate('e=>e.scrollTop');assert before>200
   assert toggle.evaluate('(e)=>e.getBoundingClientRect().top>=0 && e.getBoundingClientRect().bottom<innerHeight')
   toggle.click();modal.wait_for();assert modal.get_attribute('data-cast-modal')=='roster'
   assert modal.evaluate("e=>e.getBoundingClientRect().left<=1 && e.getBoundingClientRect().right<=innerWidth && e.getBoundingClientRect().bottom<=innerHeight")
   assert modal.locator('[data-cast-action=new-member]').is_visible()
   assert modal.locator('[data-cast-action=registry-open]').is_visible()
   page.keyboard.press('Escape');modal.wait_for(state='hidden');assert page.locator('#cast').evaluate('e=>e.scrollTop')==before
   toggle.click();modal.locator('[data-cast-action=member][data-id=mina]').click();modal.wait_for(state='hidden')
   assert page.locator('.member-profile h2').inner_text()=='Mina'
   assert grid.locator('[data-expression-slot]').count()==1
   toggle.click();modal.locator('[data-cast-action=member][data-id=actor]').click();modal.wait_for(state='hidden')
   assert grid.locator('[data-expression-slot]').count()==28
  else:
   assert toggle.is_hidden() and page.locator('.workspace>.roster').is_visible()
   page.locator('.workspace>.roster [data-id=mina]').click();assert page.locator('.member-profile h2').inner_text()=='Mina'
   page.locator('.workspace>.roster [data-id=actor]').click()
  art=grid.locator('[data-expression-slot=neutral]');art.hover()
  art.get_by_role('button',name='Edit Neutral artwork').click();page.wait_for_function('mock.edit?.target.memberId==="actor"')
  assert page.evaluate('mock.edit.target.expression')=='neutral'
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
  assert not errors,errors
  print(f'Compact Cast {width}px: roster, switch, expression geometry, artwork action PASS',flush=True)
  page.close()
 browser.close()
