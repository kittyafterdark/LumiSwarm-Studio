"""Compiled Cast renderer: exact escaped slots, reused host nodes and chat-entry readiness.
No post-render source reconstruction or host DOM writes are allowed.
"""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
code=(ROOT/'dist/frontend.js').read_text()
lib={'activeGroupId':'a','groups':[{'id':'a','name':'A','defaultPresentation':'portrait'},{'id':'b','name':'B','defaultPresentation':'portrait'}],
     'members':[{'id':'a1','groupId':'a','prefix':'Shoto-shoto','name':'Shoto A','images':{'joy':{'id':'image-a'},'anger':{'id':'image-a-angry'}}},
                {'id':'b1','groupId':'b','prefix':'Shoto-shoto','name':'Shoto B','images':{'joy':{'id':'image-b'},'anger':{'id':'image-b-angry'}}}],
     'chatGroups':{'chat-a':'a','chat-b':'b'}}
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390,320):
        page=browser.new_page(viewport={'width':width,'height':850})
        errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
        page.set_content('<main id="message" data-message-content></main>')
        page.evaluate("""async code=>{const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));try{window.__cast=await import(url)}finally{URL.revokeObjectURL(url)}}""",code)
        page.evaluate('''library=>{
          let chat='chat-a'; let callback; const events=new Map();const requests=[];
          const t=window.__cast, message=document.querySelector('#message');
          const render=(key='joy',quote='Fine by me,')=>t.castRenderIslands(`Before &lt;swarm-cast=Shoto-shoto-${key} wardrobe=default&gt;"${quote}"&lt;/swarm-cast&gt; after.`);
          const ctx={getActiveChat:()=>({chatId:chat}),dom:{listMessageElements:()=>[{messageId:chat+'-message',element:message}],getMessageId:()=>chat+'-message'},
            messages:{listMessageIds:()=>[chat+'-message'],getRecent:()=>[{id:chat+'-message',chat_id:chat,is_user:false,swipe_id:0}]},
            events:{on(name,fn){events.set(name,fn);return ()=>events.delete(name)}},
            onBackendMessage(fn){callback=fn;return ()=>{}},sendToBackend(packet){requests.push(packet)}};
          window.__fixture={requests,render,message,
            deliver(){const req=requests.filter(p=>p.type==='load_cast_library').at(-1);callback({type:'cast_result',requestId:req.requestId,data:library})},
            emit(name,payload){events.get(name)?.(payload)},
            switchTo(next){events.get('CHAT_SWITCHED')?.({chatId:next});chat=next;message.innerHTML=render()},
            controller:new t.StudioCastNarrative(ctx)};
          message.innerHTML=render();
        }''',lib)
        slot=page.locator('[data-ss-cast-slot]')
        expect(slot).to_have_count(1)
        expect(slot).to_contain_text('Fine by me,')
        assert page.evaluate("window.__fixture.requests.filter(p=>p.type==='load_cast_library').every(p=>p.presentationOnly===true)")
        page.evaluate('window.__fixture.deliver()')
        expect(slot.locator('[data-swarm-cast]')).to_have_count(1)
        expect(slot.locator('img')).to_have_attribute('src','/api/v1/images/image-a')
        # React may reuse the exact span. A changed encoded payload/wardrobe
        # attribute must invalidate it even when no child nodes are replaced.
        page.evaluate('''()=>{const f=window.__fixture,host=document.querySelector('[data-ss-cast-slot]'),tmp=document.createElement('div');tmp.innerHTML=f.render('anger','Not fine.');const replacement=tmp.querySelector('[data-ss-cast-slot]');for(const attr of replacement.attributes)host.setAttribute(attr.name,attr.value)}''')
        expect(slot.locator('img')).to_have_attribute('src','/api/v1/images/image-a-angry')
        expect(slot.locator('[data-swarm-cast-dialogue]')).to_contain_text('Not fine.')
        # A chat switch may be announced before the host updates its active state.
        # A mapped chat can render from the account-local library before its read returns.
        page.evaluate("window.__fixture.switchTo('chat-b')")
        expect(slot.locator('img')).to_have_attribute('src','/api/v1/images/image-b')
        assert page.evaluate("window.__fixture.requests.filter(p=>p.type==='load_cast_library').length===2")
        page.evaluate('window.__fixture.deliver()')
        expect(slot.locator('[data-swarm-cast]')).to_have_count(1)
        # Unknown chat bindings must not inherit stale artwork before the fresh result.
        page.evaluate("window.__fixture.switchTo('unbound')")
        page.wait_for_function("window.__fixture.requests.filter(p=>p.type==='load_cast_library').length===3")
        expect(slot.locator('[data-swarm-cast]')).to_have_count(0)
        page.evaluate('window.__fixture.deliver()')
        expect(slot.locator('img')).to_have_attribute('src','/api/v1/images/image-a')
        assert page.evaluate("document.querySelector('#message').textContent.startsWith('Before ')&&document.querySelector('#message').textContent.endsWith(' after.')")
        assert not errors,errors
        page.evaluate('window.__fixture.controller.destroy()');page.close()
        print(f'Cast narrative readiness PASS {width}: escaped packet, attribute-only edit, mapped/unbound chat switch, no duplicate projections')
    browser.close()
