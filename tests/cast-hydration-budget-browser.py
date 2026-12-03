"""Compiled Cast hydration through the public mock context and exact projected slots.
Deterministic animation-frame scheduling measures work counts, not wall-clock speed.
"""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CODE = (ROOT / 'dist/frontend.js').read_text().rsplit('export {', 1)[0].replace('export function ', 'function ')
CODE += '\nwindow.T={StudioCastNarrative,castRenderIslands,stageCueProject,castDecodeIsland};'
SETUP = r'''()=>{
 const t=T, root=document.querySelector('main'), rows=[], events=new Map(), listeners=new Set(), frames=new Map(), counts={recent:0,ids:0,dom:0,paint:0},library={groups:[{id:'crew',name:'Crew',defaultPresentation:'portrait'}],activeGroupId:'crew',chatGroups:{chat:'crew'},members:[{id:'shoto',groupId:'crew',prefix:'shoto',name:'Shoto',presentation:'portrait',images:{neutral:{id:'shoto-img'}}},{id:'mina',groupId:'crew',prefix:'mina',name:'Mina',presentation:'portrait',images:{neutral:{id:'mina-img'}}}]};
 let serial=0;window.requestAnimationFrame=cb=>{frames.set(++serial,cb);return serial};window.cancelAnimationFrame=id=>frames.delete(id);
 const packet=(key,body)=>`<swarm-cast=${key}-neutral>${body}</swarm-cast>`;
 function add(id,key,body){const content=packet(key,body),element=document.createElement('article');element.dataset.id=id;element.innerHTML='<p>'+t.castRenderIslands(content)+'</p>';root.append(element);rows.push({id,chat_id:'chat',is_user:false,swipe_id:0,content,element});element.getBoundingClientRect=()=>({top:id==='m90'?100:12000,bottom:id==='m90'?300:12200});return element;}
 for(let i=0;i<96;i++)add('m'+i,i%2?'mina':'shoto','"Line '+i+'."');
 const plain=document.createElement('article');plain.textContent='Ordinary prose';root.append(plain);rows.push({id:'plain',chat_id:'chat',is_user:false,swipe_id:0,content:'Ordinary prose',element:plain});
 const ctx={getActiveChat:()=>({chatId:'chat'}),dom:{listMessageElements(){counts.dom++;return rows.map(r=>({messageId:r.id,element:r.element}))}},messages:{getRecent(){counts.recent++;return rows.map(({element,...row})=>structuredClone(row))},listMessageIds(){counts.ids++;return rows.map(r=>r.id)}},events:{on(name,cb){events.set(name,cb);return()=>events.delete(name)}},onBackendMessage(cb){listeners.add(cb);return()=>listeners.delete(cb)},sendToBackend(p){queueMicrotask(()=>{const reply=p.type==='load_cast_library'?{type:'cast_result',requestId:p.requestId,data:library}:p.type==='load_cast_card_overrides'?{type:'cast_card_overrides_result',requestId:p.requestId,chatId:'chat',data:{},preferences:{}}:null;if(reply)for(const cb of listeners)cb(reply)})}};
 const controller=new t.StudioCastNarrative(ctx),orig=controller.renderCard;controller.renderCard=function(...args){counts.paint++;return orig.apply(this,args)};
 const slot=id=>root.querySelector('[data-id="'+id+'"] [data-ss-cast-slot]'),card=id=>slot(id)?.shadowRoot?.querySelector('[data-swarm-cast]');
 const countCards=()=>rows.filter(r=>card(r.id)).length;
 const flush=async()=>{await Promise.resolve();const callbacks=[...frames.values()];frames.clear();for(const cb of callbacks)cb(performance.now());await Promise.resolve();return callbacks.length;};
 const drain=async()=>{for(let i=0;i<200;i++){await flush();if(!frames.size)return}throw Error('Hydration never settled')};
 window.fixture={counts,frames,rows,events,listeners,controller,slot,card,countCards,flush,drain,plain,add,packet};
}'''
with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'), args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':850});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/api/v1/images/**',lambda r:r.fulfill(content_type='image/png',body=(ROOT/'tests/fixtures/cast-portrait.png').read_bytes()))
        page.set_content('<!doctype html><base href="http://studio.local/"><main></main>');page.add_script_tag(content=CODE);page.evaluate(SETUP)
        result=page.evaluate('''async()=>{const f=fixture;await f.flush();return {cards:f.countCards(),visible:!!f.card('m90'),reads:f.counts.recent,paint:f.counts.paint}}''')
        assert 1<=result['cards']<=6 and result['visible'] and result['reads']==1,result
        page.evaluate('fixture.drain()')
        assert page.evaluate('fixture.countCards()')==96
        assert page.evaluate('fixture.counts.recent')==1,'Frame-budget continuation must not rescan history'
        result=page.evaluate('''async()=>{const f=fixture,before={...f.counts};window.stable=f.card('m0');for(let i=0;i<60;i++){f.plain.firstChild.data='Ordinary token '+i;f.events.get('GENERATION_TOKEN')?.({chatId:'chat'});f.events.get('STREAM_TOKEN_RECEIVED')?.({chatId:'chat',token:'more',seq:i});await f.flush()}return Object.fromEntries(Object.keys(before).map(k=>[k,f.counts[k]-before[k]]))}''')
        assert result=={'recent':0,'ids':0,'dom':0,'paint':0},result
        result=page.evaluate('''async()=>{const f=fixture,before={...f.counts};f.add('new','shoto','"New."');await f.drain();return {reads:f.counts.recent-before.recent,paint:f.counts.paint-before.paint,stable:stable===f.card('m0'),new:!!f.card('new')}}''')
        assert result=={'reads':1,'paint':1,'stable':True,'new':True},result
        result=page.evaluate('''async()=>{const f=fixture,host=f.slot('new'),encoded=host.dataset.ssCastPacket;host.dataset.ssCastPacket='invalid!';await f.drain();const fallback=!f.card('new')&&!!host.shadowRoot.querySelector('slot');host.dataset.ssCastPacket=encoded;await f.drain();return {fallback,restored:!!f.card('new'),count:host.shadowRoot.querySelectorAll('[data-swarm-cast]').length}}''')
        assert result=={'fallback':True,'restored':True,'count':1},result
        result=page.evaluate("""async()=>{const f=fixture,host=f.slot('new');host.removeAttribute('data-ss-cast-slot');await f.drain();const plain=!host.shadowRoot.querySelector('[data-swarm-cast]')&&!!host.shadowRoot.querySelector('slot');host.dataset.ssCastSlot='1';await f.drain();return {plain,restored:!!f.card('new')}}""")
        assert result=={'plain':True,'restored':True},result
        result=page.evaluate('''async()=>{const f=fixture,before=f.counts.paint,mina=f.card('m1');for(const cb of f.listeners)cb({type:'cast_member_preference_changed',memberId:'shoto',preference:{side:'right'}});await f.drain();return {paint:f.counts.paint-before,mina:mina===f.card('m1'),side:f.card('m0').dataset.castSide}}''')
        assert result=={'paint':49,'mina':True,'side':'right'},result
        result=page.evaluate('''async()=>{const f=fixture;f.add('unicode','shoto','漢'.repeat(16000));await f.drain();return {decoded:T.castDecodeIsland(f.slot('unicode').dataset.ssCastPacket).length,card:!!f.card('unicode')}}''')
        assert result=={'decoded':16000,'card':True},result
        assert not errors,errors
        page.evaluate('fixture.controller.destroy()');page.close();print(f'Cast hydration budget {width}px PASS: 96 cards / 1 history read, <=6 mounts per frame, 60 ordinary token updates / 0 history reads, one-card append, corrupt payload recovery, scoped preference and Unicode',flush=True)
    browser.close()
