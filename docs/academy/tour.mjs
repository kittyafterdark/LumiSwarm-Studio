import { StoryTheaterController, castPresentationTemplate } from '../../dist/frontend.js';
import { academyAsset, buildCafeScene, cafeContext } from './scene.mjs';

// Keep production Theater preferences and resume state in a private, ephemeral store.
// This page is a standalone practice fixture, not mounted in the user's Lumiverse.
const storage = new Map();
Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}});
const fixture = document.querySelector('#fixture-chat');
buildCafeScene(fixture,castPresentationTemplate);
const theater = new StoryTheaterController(cafeContext(fixture));
const rehearsalSteps = [
  {frame:0, selector:'.stagecraft-actors [data-active=true]', mood:'investigate', title:'Meet the Cast', text:'Katsuki is a transparent expression sprite, placed over a separate café background. His first expression is neutral.'},
  {frame:1, selector:'.native-dialogue', mood:'shh', title:'Let the dialogue lead', text:'Mina takes the floor. Theater highlights the speaker and keeps Katsuki on stage. The dialogue comes from the Cast card.'},
  {frame:2, selector:'.stagecraft-actors [data-active=true]', mood:'surprise', title:'Expressions change with the scene', text:'Look at Katsuki now! The same character swaps to another expression without changing the location or removing Mina.'},
  {frame:3, selector:'[data-action="back"]', mood:'thumbs-up', title:'Your turn to explore', text:'Narration keeps the scene and actors in place. Use the playback controls or scene index to revisit the conversation.'},
];
// The same isolated Theater fixture powers a separate controls workshop. The
// normal standalone rehearsal retains its original four-frame presentation.
const controlSteps = [
  {selector:'.transport', mood:'investigate', title:'Read at your own pace', text:'Back, Next and Auto-play navigate the rendered story. Next first reveals unfinished text, then advances. Hide controls for a clean stage.'},
  {panel:'backlog',selector:'.panel-body',mood:'investigate',title:'Return to a scene',text:'Backlog lets you jump to an earlier message and expand its screens. Theater follows the rendered chat; it is not a separate copy of the story.'},
  {panel:'gallery',selector:'.panel-body',mood:'investigate',title:'Visit your illustrated moments',text:'CG gallery collects illustrations available in the rendered conversation. This café rehearsal has no inline CGs, so the gallery is empty.'},
  {panel:'settings',selector:'.quick-grid',mood:'investigate',title:'Direct the scene quickly',text:'Theater settings opens quick controls for scenery, atmosphere, actors, lighting, Cast cards and the current look. Open Full Theater Atelier for the detailed controls.'},
  {panel:'settings',selector:'.quick-field',mood:'shh',title:'Control playback',text:'Choose word, typewriter or instant reveal, reveal speed and Auto-play interval. Presentation defaults below govern transitions, framing and baseline text size where the active look permits.'},
  {tab:'looks',selector:'.art-preview-modes',mood:'investigate',title:'Looks: choose the visual language',text:'In the Full Theater Atelier, preview the preset across Cast, narration, CG and HTML screens. Changes preview live before you save the presentation.'},
  {tab:'cast',selector:'[data-art-setting=cast]',mood:'investigate',title:'Cast: how characters appear',text:'Retain the authored card, use the preset’s card, or choose an Atelier card. Composition and independent dialogue sizing control how characters and quotations fit the stage.'},
  {tab:'tokens',selector:'.art-palette',mood:'investigate',title:'Tokens: colors and materials',text:'Use available Lumiverse colors or select a backdrop, surface, text, accent and muted palette. Adjust radius, material opacity and reading width; screen treatments let narration, CGs and HTML differ.'},
  {tab:'effects',stage:'actors',selector:'[data-art-setting=actorLimit]',mood:'investigate',title:'Stagecraft: persistent actors',text:'Keep the last seen actors on stage. Actor limit, inactive saturation, scale, brightness and opacity control how supporting characters recede.'},
  {tab:'effects',stage:'scenery',selector:'.stagecraft-tabs',mood:'investigate',title:'Stagecraft: scenery',text:'Follow the story background or choose scenery manually, including library art and procedural SVG patterns. Pin a manual background when it should persist; return to Follow story to resume narrative selection.'},
  {tab:'effects',stage:'atmosphere',selector:'[data-art-setting=intensity]',mood:'surprise',title:'Stagecraft: atmosphere and FX',text:'Follow narrative weather or select an effect yourself. Intensity and motion adjust the particles; one-shot stage effects can be previewed without sending a chat message.'},
  {tab:'effects',stage:'lighting',selector:'[data-art-setting=moodIntensity]',mood:'investigate',title:'Stagecraft: light the scene',text:'Follow narrative lighting or choose a mood, then adjust actor tint, brightness, vignette, dimming and blur. These controls change presentation, not the underlying image.'},
  {tab:'library',selector:'.panel-body',mood:'thumbs-up',title:'Keep your favorite presentation',text:'The presentation library saves custom looks for reuse. Choose the intended scope (global or this chat), then apply or save your draft using the Atelier controls. Leaving without applying discards unsaved changes.'},
];
let steps=rehearsalSteps,lessonId='theater';
let guide=null, root=null, dialog=null, index=0, observer=null, frameId=0, currentTarget=null, active=false, shownFrame=0;
const status=document.querySelector('#lesson-status');
function openStage(){
  localStorage.setItem('ss-story-theater-settings-v1',JSON.stringify({reveal:'instant',transition:'fade'}));
  localStorage.setItem('ss-story-theater-art-v1',JSON.stringify({global:{preset:'renai',cast:'recommended',actors:true}}));
  localStorage.removeItem('ss-story-theater-resume-v1');
  theater.open(); dialog=document.querySelector('.ss-story-theater-dialog'); root=dialog?.firstElementChild?.shadowRoot;
  if(!root)throw new Error('Theater fixture did not mount.');
  shownFrame=0;
  const openedDialog=dialog;
  dialog.addEventListener('close',()=>{if(dialog===openedDialog)clearGuide()},{once:true});
}
function showFrame(next){
  // Use the real transport controls, not a painted representation of Theater.
  for(let guard=0;shownFrame!==next&&guard<steps.length+2;guard++){
    const forward=shownFrame<next;
    const button=root.querySelector(`[data-action="${forward?'next':'back'}"]`);
    if(!button||button.disabled)break;
    button.click();shownFrame+=forward?1:-1;
  }
}
function position(){
  if(!active||!guide||!root)return;
  const target=root.querySelector(steps[index].selector), bubble=guide.querySelector('.academy-guide'), spot=guide.querySelector('.academy-spotlight');
  if(!target||!target.getBoundingClientRect().width){spot.hidden=true;return;}
  if(currentTarget!==target){if(currentTarget)observer?.unobserve(currentTarget);currentTarget=target;observer?.observe(target);}
  const r=target.getBoundingClientRect(), pad=5, left=Math.max(3,r.left-pad),top=Math.max(3,r.top-pad),right=Math.min(innerWidth-3,r.right+pad),bottom=Math.min(innerHeight-3,r.bottom+pad);
  spot.hidden=false;Object.assign(spot.style,{left:`${left}px`,top:`${top}px`,width:`${right-left}px`,height:`${bottom-top}px`});
  const w=bubble.offsetWidth,h=bubble.offsetHeight,gap=14,margin=12;
  const clamp=(x,min,max)=>Math.max(min,Math.min(x,Math.max(min,max)));
  const choices=[{x:left-w-gap,y:top+(bottom-top-h)/2},{x:right+gap,y:top+(bottom-top-h)/2},{x:left+(right-left-w)/2,y:top-h-gap},{x:left+(right-left-w)/2,y:bottom+gap},{x:margin,y:margin},{x:innerWidth-w-margin,y:margin}];
  const overlap=(x,y)=>Math.max(0,Math.min(x+w,right)-Math.max(x,left))*Math.max(0,Math.min(y+h,bottom)-Math.max(y,top));
  const scored=choices.map(({x,y},i)=>{const nx=clamp(x,margin,innerWidth-w-margin),ny=clamp(y,margin,innerHeight-h-margin);return {x:nx,y:ny,score:overlap(nx,ny)*10+Math.hypot(nx-x,ny-y)+i};}).sort((a,b)=>a.score-b.score);
  Object.assign(bubble.style,{left:`${scored[0].x}px`,top:`${scored[0].y}px`});
}
function queuePosition(){cancelAnimationFrame(frameId);frameId=requestAnimationFrame(position);}
function clearGuide(){
  active=false; cancelAnimationFrame(frameId);observer?.disconnect();observer=null;currentTarget=null;
  window.removeEventListener('resize',queuePosition);window.visualViewport?.removeEventListener('resize',queuePosition);
  root?.removeEventListener('keydown',guideKeys,true);root?.querySelector('.shell')?.removeAttribute('inert');guide?.remove();guide=null;
}
function finish(done){clearGuide();status.textContent=done?'Lesson complete. Revisit anytime.':'Lesson skipped. Revisit anytime.';root?.querySelector('[data-action="next"]')?.focus({preventScroll:true});}
function guideKeys(event){
  if(!active)return;
  if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish(false);}
  if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();return;}
  if(event.key==='Tab'){const buttons=[...guide.querySelectorAll('button:not(:disabled)')];const i=buttons.indexOf(root.activeElement);if(event.shiftKey&&i<=0){event.preventDefault();buttons.at(-1)?.focus()}else if(!event.shiftKey&&i===buttons.length-1){event.preventDefault();buttons[0]?.focus()}}
}
function prepareControls(step){
  const panel=root.querySelector('.panel');
  const click=selector=>{const b=root.querySelector(selector);if(!b||b.disabled)throw new Error('Theater practice control unavailable: '+selector);b.click();};
  const close=()=>{if(!panel.hidden)click('[data-action=panel-close]');};
  if(step.tab){
    if(panel.hidden||panel.dataset.panel!=='art'){close();click('[data-action=settings]');click('[data-action=art]');}
    if(root.querySelector(`[data-art-tab=${step.tab}]`)?.getAttribute('aria-pressed')!=='true')click(`[data-art-tab=${step.tab}]`);
    if(step.stage&&root.querySelector(`[data-stage-tab=${step.stage}]`)?.getAttribute('aria-pressed')!=='true')click(`[data-stage-tab=${step.stage}]`);
  }else if(step.panel){if(panel.hidden||panel.dataset.panel!==step.panel){close();click(`[data-action=${step.panel}]`);}}
  else close();
  const target=root.querySelector(step.selector);if(!target||!target.getBoundingClientRect().width)throw new Error('Theater practice target unavailable: '+step.selector);
  target.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
}
function render(){
  const step=steps[index];if(lessonId==='theater-controls')prepareControls(step);else showFrame(step.frame);
  guide.querySelector('img').src=academyAsset('chibi-gabi-'+step.mood);
  guide.querySelector('.academy-step').textContent=`${index+1} / ${steps.length}`;
  guide.querySelector('h2').textContent=step.title;guide.querySelector('p').textContent=step.text;
  guide.querySelector('[data-tour-action="back"]').disabled=index===0;guide.querySelector('[data-tour-action="next"]').textContent=index===steps.length-1?'Explore':'Next';
  queuePosition();
}
async function start(id='theater'){
  if(active)return;
  lessonId=id;steps=id==='theater-controls'?controlSteps:rehearsalSteps;
  openStage();
  const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('tour.css',import.meta.url).href;root.append(link);
  guide=document.createElement('div');guide.className='academy-tour';guide.setAttribute('role','dialog');guide.setAttribute('aria-label','Gabi’s café rehearsal');guide.innerHTML=`<div class="academy-spotlight" aria-hidden="true"></div><div class="academy-guide"><img alt="Gabi, your guide"><section class="academy-bubble"><div class="academy-meta"><span>Gabi · Theater</span><span class="academy-step"></span></div><h2></h2><p aria-live="polite"></p><div class="academy-controls"><button data-tour-action="skip">Skip</button><button data-tour-action="back">Back</button><button data-tour-action="next">Next</button></div></section></div>`;
  root.append(guide);index=0;active=true;
  guide.addEventListener('click',e=>{const action=e.target.closest('button')?.dataset.tourAction;if(action==='skip')finish(false);else if(action==='back'&&index>0){index--;render();}else if(action==='next'){if(index===steps.length-1)finish(true);else{index++;render();}}});
  // Keep the lesson deterministic; the user can explore the actual Theater after Skip/Explore.
  // showFrame uses programmatic clicks even while the shell is inert.
  root.querySelector('.shell').setAttribute('inert','');
  observer=new ResizeObserver(queuePosition);observer.observe(guide.querySelector('.academy-guide'));
  window.addEventListener('resize',queuePosition);window.visualViewport?.addEventListener('resize',queuePosition);root.addEventListener('keydown',guideKeys,true);
  render();guide.querySelector('[data-tour-action="next"]').focus({preventScroll:true});
  link.addEventListener('load',queuePosition,{once:true});
}
document.querySelector('#start').addEventListener('click',()=>start().catch(error=>{clearGuide();theater.close();status.textContent=error.message;}));
document.querySelector('#explore').addEventListener('click',()=>{openStage();showFrame(1)});
