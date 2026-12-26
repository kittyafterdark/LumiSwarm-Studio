// Offline design contract. Build after npm run build; never included in the extension.
import {readFile, mkdir, writeFile} from 'node:fs/promises'
const root = new URL('../', import.meta.url)
const read = path => readFile(new URL(path,root))
const image = async path => 'data:image/webp;base64,'+(await read(path)).toString('base64')
const art = {
  actor:await image('docs/readme/gallery/portrait-cutout.webp'),
  room:await image('docs/academy/assets/cafe.webp'),
  cg:await image('docs/readme/gallery/inline-midnight-ramen.webp')
}
const bundle = (await read('dist/frontend.js')).toString().replace(/<\/script/gi,'<\\/script')
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; base-uri 'none'; form-action 'none'">
<title>Story Theater · Presentation lab</title>
<style>
:root{color-scheme:dark;font:15px/1.5 system-ui,sans-serif;--paper:#191822;--line:#494556;--muted:#cac2d8;--accent:#dec8ff;background:#101017;color:#fff8ff}
*{box-sizing:border-box}body{margin:0}main{max-width:980px;margin:auto;padding:clamp(16px,5vw,68px)}
h1{font:400 clamp(34px,6vw,56px)/1.05 Georgia,serif;margin:12px 0}p{color:var(--muted);max-width:72ch}small{color:var(--accent);letter-spacing:.14em;text-transform:uppercase}
nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:12px;margin-block:24px}
button,select,summary{cursor:pointer;font:inherit;color:inherit;min-height:44px}button,select,details{border-radius:12px;border:1px solid var(--line);background:var(--paper);padding:12px}button{text-align:left;display:grid;gap:8px;align-content:start}button strong{font-size:20px}button span{color:var(--muted)}button:hover,select:hover{border-color:var(--accent)}:focus-visible{outline:3px solid var(--accent);outline-offset:3px}button::after{content:'Play demo →';margin-top:10px;color:var(--accent);font-weight:650}
.strip{display:flex;gap:5px;height:8px}.strip i{flex:1;background:var(--tone)}.strip i:last-child{flex:3}label,select{display:block}select{margin-top:6px;max-width:100%}details{margin-top:18px}summary{align-content:center;color:var(--accent)}.fixture{position:fixed;inset:0;overflow:hidden;z-index:-1;opacity:0;pointer-events:none}
</style>
<main><small>LumiSwarm Studio / Offline demo</small><h1>Story Theater</h1>
<p>Play the same scene three ways. Use Settings → Look to compare presentations mid-scene. Escape closes a panel or returns here.</p>
<label>Demo sequence<select id="sample"><option value="story">Café · dialogue, narration, CG and message</option><option value="long">Long names and dialogue</option><option value="missing">No backdrop</option><option value="empty">No mounted messages</option></select></label>
<nav aria-label="Play a look"></nav>
<p role="status">Demo only. Changes and named looks stay in this page’s memory. No account, network or chat actions. The background library simulates a failed load and an empty retry.</p>
<details><summary>Design contract · placement, actions and boundaries</summary>
<p><b>Ren’ai</b> keeps the speakers above a low twilight panel. <b>Redline</b> sets a cut-paper caption against the speaker. <b>Low Tide</b> puts a weathered transcript opposite a single speaker on wide screens. Below tablet width, dialogue returns to the lower edge. Long text scrolls with the stage.</p>
<p>Header: presentation, source count, refresh and exit. Footer: previous, play, next, progress, backlog, gallery, settings and hide. Phone progress sits above transport. Tap the left quarter to go back, elsewhere to advance. Arrow keys navigate; H toggles controls. HTML disclosures scroll and expand independently.</p>
<p>Settings → Look previews a draft. Apply commits it to the chosen scope; closing discards unapplied edits. Cast, Tokens, Stagecraft and Library remain independent. Try Cast → Override: choose Atelier card to search. In production the scope is browser-local, not account sync.</p>
<p>Use only mounted, sanitized chat content, Cast identity, expression, voice colors, crop, side, existing sprites, scenery and illustrations. Never write to chat or the Cast album, replay HTML actions, replace Studio branding, or force recommended cards. Respect reduced motion and keep the inspector independent of story colors. This demo uses project fixtures, not live data.</p></details></main>
<div class="fixture" inert aria-hidden="true"></div>
<script type="module">
// Isolate every preference including resume, before any frontend initialization.
const memory=new Map()
Object.defineProperty(window,'localStorage',{value:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)}})
${bundle}
{
  const assets=${JSON.stringify(art)}, fixture=document.querySelector('.fixture'), sample=document.querySelector('#sample')
  const rows=()=>Array.from(fixture.children,element=>({messageId:element.dataset.id,element}))
  let request=0, libraryAttempt=0
  const listeners=new Set(),ctx={getActiveChat:()=>({chatId:'demo'}),dom:{listMessageElements:rows},messages:{listMessageIds:()=>rows().map(row=>row.messageId)},
    host:{capabilities:{'frontend-uuid-v1':1}},uuid:{v4:()=>'fixture-'+(++request)},
    onBackendMessage(fn){listeners.add(fn);return()=>listeners.delete(fn)},
    sendToBackend({type,requestId,chatId}){if(type!=='load_theater_scenery')throw Error('Offline demo');const fail=libraryAttempt++===0;setTimeout(()=>{for(const fn of listeners)fn(fail?{type:'studio_error',requestId,error:'Demo: background library offline. Refresh to retry.'}:{type:'theater_scenery_result',requestId,data:{chatId,assets:[]}})},800)}
  }
  bindRequestUuid(ctx)
  const player=new StoryTheaterController(ctx)
  function message(html){const row=document.createElement('article');row.dataset.id='sample-'+fixture.childElementCount;row.innerHTML='<div data-message-content>'+html+'</div>';fixture.append(row);return row.firstChild.firstChild}
  function play(preset){
    fixture.replaceChildren();libraryAttempt=0
    localStorage.removeItem(THEATER_RESUME_KEY);localStorage.setItem(THEATER_ART_KEY,JSON.stringify({global:{preset,cast:'recommended'}}));localStorage.setItem(THEATER_SETTINGS_KEY,JSON.stringify({reveal:'instant'}))
    const long=sample.value==='long',missing=sample.value==='missing'
    if(sample.value!=='empty'){
      const slot=message('<span data-ss-cast-slot="1" data-ss-cast-key="ren-neutral"></span>')
      const card=slot.attachShadow({mode:'open'})
      card.innerHTML=castPresentationTemplate('vn-hero',{key:'ren-neutral',src:assets.actor,name:long?'Ren Matsumoto de la Croix, Acting Stationmaster':'Ren',label:'pensive',side:'right',color:long?'#352338':'#ffe1bd',dialogue:long?'Every evening, the last tram crosses the water with one light still burning. '.repeat(14):'“They left the lights on. I thought you’d be here.”',background:missing?undefined:{id:'cafe',name:long?'East platform, old municipal ferry terminal':'Harbor café'},crop:{enabled:false,x:50,y:20,zoom:1}},s=>s)
      if(!missing){slot.dataset.ssCastBackground='cafe';card.querySelector('[data-swarm-cast]').style.setProperty('--cast-world','url('+assets.room+')')}
      message('<p>A spoon rang against the rim of a cup. <em>Somewhere outside, the last tram went by.</em></p>')
      message('<figure data-swarm-studio-image="true"><img alt="Supper by the window"></figure>').firstChild.src=assets.cg
      message('<div data-html-island></div>').attachShadow({mode:'open'}).innerHTML='<section style="background:#20202b;color:#f5ede1;padding:20px"><details><summary>One message · 23:42</summary><p>Keep the window seat for me.</p></details></section>'
    }
    player.open()
    const shadow=document.querySelector('.ss-story-theater-dialog > div').shadowRoot
    const label=document.createElement('small');label.textContent='Demo';label.style.cssText='font:600 10px system-ui;text-transform:uppercase;letter-spacing:.09em;color:var(--chrome-accent)';shadow.querySelector('.brand > div').prepend(label)
  }
  for(const id of ['renai','redline','low-tide']){
    const p=THEATER_ART_INDEX.get(id),button=document.createElement('button');button.dataset.look=id
    button.innerHTML='<span class="strip" aria-hidden="true"></span><strong></strong><span></span>';button.querySelector('strong').textContent=p.name;button.lastChild.textContent=p.tag
    for(const tone of p.palette.slice(1,4)){const swatch=document.createElement('i');swatch.style.setProperty('--tone',tone);button.firstChild.append(swatch)}
    button.onclick=()=>play(id);document.querySelector('nav').append(button)
  }
}
</script></html>`
await mkdir(new URL('artifacts/',root),{recursive:true})
await writeFile(new URL('artifacts/theater-lab.html',root),html)
console.log('Open artifacts/theater-lab.html in a browser')
