// Project-owned demo assets, never imported into a user's account.
export const academyAsset = name => new URL(`assets/${name}.webp`, import.meta.url).href;
export const cafeAssets = Object.freeze({mina: academyAsset('mina'), katsuki: academyAsset('katsuki'), cafe: academyAsset('cafe'), katsukiNeutral: academyAsset('katsuki-neutral')});
export const cafeDialogue = Object.freeze([
  {actor:'katsuki', expression:'neutral', line:'“Why did you even drag me out here again?”'},
  {actor:'mina', expression:'curiosity', line:'“Blasty! We need to get in line for the super limited-edition Plus Ultra Mega-Smash: Bakugo’s Explosive Carolina Reaper & Nitro-Charged Citrus Fury Blast, with bonus All Might boba, Todoroki frost-fire shaved ice, and Present Mic carbonation. UA Sports Festival Champion’s Edition!”'},
  {actor:'katsuki', expression:'curiosity', line:'“Get your fucking crap by yourself, Raccoon Eyes.”'},
  {narration:'Sunlight slipped across the counter. The line for the limited-edition drink was not getting any shorter.'},
]);
export function buildCafeScene(root, renderCard) {
  root.replaceChildren();
  for (const [index, entry] of cafeDialogue.entries()) {
    const article = document.createElement('article');
    article.dataset.id = `academy-message-${index}`;
    const body = document.createElement('div');
    body.setAttribute('data-message-content','');
    article.append(body); root.append(article);
    if (entry.narration) { const p=document.createElement('p'); p.textContent=entry.narration; body.append(p); continue; }
    const mina = entry.actor === 'mina', name = mina ? 'Mina Ashido' : 'Katsuki Bakugo';
    const expression=entry.expression, key=`${entry.actor}-${expression}`, src=entry.actor==='katsuki'&&expression==='neutral'?cafeAssets.katsukiNeutral:cafeAssets[entry.actor];
    const slot=document.createElement('span'); slot.dataset.ssCastSlot='1'; slot.dataset.ssCastKey=key; slot.dataset.ssCastBackground='cafe'; body.append(slot);
    const shadow=slot.attachShadow({mode:'open'});
    shadow.innerHTML=renderCard('vn-hero', {key:key,src,name,label:expression,dialogue:entry.line,color:mina?'#f4b6df':'#f8c98d',background:{id:'academy-cafe',name:'The café'},side:mina?'right':'left',crop:{enabled:false,x:50,y:20,zoom:1}}, s=>s);
    const card=shadow.querySelector('[data-swarm-cast]');
    card.dataset.castMemberId=entry.actor; card.dataset.castSceneId='academy-cafe'; card.style.setProperty('--cast-world',`url("${cafeAssets.cafe}")`);
  }
}
export function cafeContext(root) {
  const listeners=new Map(), rows=()=>[...root.querySelectorAll('article')];
  return {
    getActiveChat:()=>({chatId:'academy-cafe-chat'}),
    dom:{listMessageElements:()=>rows().map(element=>({messageId:element.dataset.id,element}))},
    messages:{listMessageIds:()=>rows().map(element=>element.dataset.id)},
    events:{on(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);return()=>listeners.get(name).delete(fn);}},
    sendToBackend(){ /* The demo has no real backend. */ },
  };
}
