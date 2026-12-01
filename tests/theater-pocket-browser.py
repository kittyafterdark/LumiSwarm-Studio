"""Pocket-shaped open shadow cards in compiled Theater. No live Pocket state or actions.
The fixture uses the public inline anchor/shadow contract and independent CSS rules
that exercise the visual data selectors used in Pocket's inline redesign.
"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
code=Path(os.environ.get('STUDIO_FRONTEND',str(ROOT/'dist/frontend.js'))).read_text().rsplit('export {',1)[0].replace('export function ','function ')+'\nwindow.T={StoryTheaterController,theaterSnapshot};'
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 for width in (1440,390,320):
  page=browser.new_page(viewport={'width':width,'height':860},reduced_motion='reduce');page.set_default_timeout(5000)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.set_content('<!doctype html><button id="launch">Theater</button><article><div data-message-content><p>Before.</p><div class="pocket-inline-anchor" data-pocket-inline-anchor="activity_123" data-pocket-mounted="true"><pocket-inline-ui data-pocket-shadow="true"></pocket-inline-ui></div><p>After.</p></div></article>')
  page.evaluate('''()=>{const store=new Map();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});localStorage.setItem('ss-story-theater-settings-v1',JSON.stringify({reveal:'instant'}))}''')
  page.add_script_tag(content=code)
  page.evaluate('''()=>{
   const host=document.querySelector('pocket-inline-ui'),sr=host.attachShadow({mode:'open'}),sheet=new CSSStyleSheet();
   sheet.replaceSync(`:host{display:block;min-width:0}.pocket-artifact-stack[data-pocket-ui="true"]{display:grid;justify-items:center}.pocket-inline-frame[data-pocket-ui="true"][data-appearance="cards"]{width:min(100%,280px);background:rgb(25,35,50);padding:12px;color:white;border-radius:17px}.pk-msg-row[data-direction="sent"]{text-align:right;color:rgb(123,200,230)}.pk-msg-row[data-continuation="true"]{margin-top:3px}.pk-screen[data-wallpaper="lock"]{background:rgb(50,60,70)}.pocket-phone-device[data-playback="playing"] .pocket-phone-step{opacity:0}.pocket-phone-device[data-playback="complete"] .pocket-phone-step{opacity:1}`);
   sr.adoptedStyleSheets=[sheet];sr.innerHTML=`<div class="pocket-artifact-stack" data-pocket-ui="true"><div class="pocket-inline-frame pocket-phone-device" data-pocket-ui="true" data-appearance="cards" data-theme="rose" data-playback="playing" data-reduced-motion="false" data-pocket-activity-id="secret-id"><div class="pk-screen" data-wallpaper="lock"><div class="pk-msg-row pocket-phone-step" data-direction="sent" data-continuation="true">Hello from Pocket</div><button data-pocket-action="open" data-lumiverse-regex-action="send" onclick="window.bad++">Open phone</button><a href="https://invalid.example">Open link</a><svg viewBox="0 0 20 20" width="20" height="20"><path d="M0 0L20 20" stroke="currentColor"/></svg><script>window.bad++</script><iframe></iframe></div></div></div>`;
   window.bad=0;sr.querySelector('button').addEventListener('click',()=>window.bad++);window.original=sr.innerHTML;
   const a=document.querySelector('article');window.ctx={getActiveChat:()=>({chatId:'chat'}),dom:{listMessageElements:()=>[{messageId:'m1',element:a}]},messages:{listMessageIds:()=>['m1']},events:{on:()=>()=>{}},sendToBackend:()=>window.bad++};window.theater=new T.StoryTheaterController(ctx);document.querySelector('#launch').onclick=()=>theater.open();
  }''')
  # Confirm the actual production snapshot classifies the mounted custom element as one HTML frame.
  assert page.evaluate("T.theaterSnapshot('m1',document.querySelector('[data-message-content]')).map(f=>f.kind)")==['narration','html','narration']
  page.locator('#launch').click();shell=page.locator('.ss-story-theater-dialog .shell');expect(shell.locator('[data-count]')).to_have_text('1 / 3')
  shell.locator('[data-action=next]').click();expect(shell.locator('[data-count]')).to_have_text('2 / 3')
  stage=shell.locator('.stage');card=stage.locator('.pocket-inline-frame');expect(card).to_be_visible()
  assert card.get_attribute('data-pocket-ui')=='true' and card.get_attribute('data-appearance')=='cards'
  assert card.get_attribute('data-theme')=='rose' and card.get_attribute('data-playback')=='complete'
  assert card.evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(25, 35, 50)'
  row=card.locator('.pk-msg-row');assert row.evaluate('e=>[getComputedStyle(e).textAlign,getComputedStyle(e).color,getComputedStyle(e).opacity]')==['right','rgb(123, 200, 230)','1']
  assert card.locator('.pk-screen').evaluate('e=>getComputedStyle(e).backgroundColor')=='rgb(50, 60, 70)'
  assert card.locator('button').evaluate('e=>e.inert && !e.hasAttribute("onclick")')
  assert not stage.locator('[data-pocket-action],[data-pocket-activity-id],[data-pocket-inline-anchor],[data-lumiverse-regex-action],script,iframe,a[href]').count()
  assert stage.locator('svg path').count()==1
  assert page.evaluate("document.querySelector('pocket-inline-ui').shadowRoot.innerHTML===original && bad===0")
  shell.locator('[data-action=next]').click();expect(shell.locator('[data-count]')).to_have_text('3 / 3')
  assert not errors,errors
  page.evaluate('theater.destroy()');page.close();print(f'Pocket visual projection {width}px PASS',flush=True)
 browser.close()
