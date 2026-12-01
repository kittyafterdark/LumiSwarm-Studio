"""Compiled controller + Expression Studio, shared Finalize RPC and real local despill."""
import os, io, base64
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]
BUNDLE=(ROOT/'dist/frontend.js').read_text('utf8').replace('</script','<\\/script')
cutout=Image.new('RGBA',(9,9),(0,0,0,0))
for y in range(1,8):
 for x in range(1,8):cutout.putpixel((x,y),(30,190,120,255))
buffer=io.BytesIO();cutout.save(buffer,format='PNG')
ART='data:image/png;base64,'+base64.b64encode(buffer.getvalue()).decode()
HTML='''<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;background:#0c0b10;min-height:100vh}</style><main id="root"></main><script type="module">'''+BUNDLE+'''
const sheet=document.createElement('style');sheet.textContent=STYLES+STUDIO_V3_STYLES;document.head.append(sheet);
const root=document.querySelector('#root');root.style.height='100dvh';root.style.setProperty('--lumiverse-accent','#aca5fa');
const art='''+repr(ART)+''';
window.mock={calls:[],saves:[],pending:new Map(),transfers:new Map(),pngs:[],uuid:0,delay:30,failKind:'',saveConflict:false,recipes:[
 {name:'Portrait finishing',stages:[{kind:'refine',creativity:.18,scale:1,steps:55,reference:true,guidance:3.2,end:.8},{kind:'detail',enabled:false},{kind:'upscale',model:'Anime.pth',scale:1},{kind:'cutout'},{kind:'despill',channel:'green',strength:.7}],optimizeWebp:true},
 {name:'Local edge cleanup',stages:[{kind:'despill',channel:'green',strength:.7}]},
 {name:'Unavailable model',stages:[{kind:'upscale',model:'missing.pth',scale:1}]},
 {name:'Disabled stages',stages:[{kind:'cutout',enabled:false}]}
]};
const originalFetch=window.fetch;window.fetch=async(url,opts)=>String(url).startsWith('/api/v1/images/')?new Response(Uint8Array.from(atob(art.split(',')[1]),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png'}}):originalFetch(url,opts);
const ctx={uuid:{v4:()=>`00000000-0000-4000-8000-${String(++mock.uuid).padStart(12,'0')}`},sendToBackend(p){
 mock.calls.push(structuredClone(p));
 const reply=(data,type='postproduction_result')=>queueMicrotask(()=>controller.onMessage({type,requestId:p.requestId,data}));
 const error=message=>queueMicrotask(()=>controller.onMessage({type:'studio_error',operation:p.type,requestId:p.requestId,error:message}));
 if(p.type==='load_expression_bank'){reply([],'expression_bank_result');return}
 if(p.type==='load_expression_enhance_options'){reply({mode:'model',factor:2});return}
 if(p.type==='check_expression_upscale_model'){reply({status:'installed',mode:'model',model:'Anime.pth',available:1});return}
 if(p.type==='check_expression_background_model'){reply({status:'installed'});return}
 if(p.type==='finalize_recipes'){setTimeout(()=>{if(mock.recipeError)error('Recipe catalog unavailable');else reply(mock.recipes)},mock.recipeDelay||0);return}
 if(p.type==='postproduction_capabilities'){reply({samModels:[],reference:true,referenceEnd:true,detectors:[],upscalers:['Anime.pth'],background:'installed'});return}
 if(p.type==='postproduction_source'){
  if(!p.workingSource)throw Error('Expected retained working source lookup');
  if(p.imageId==='missing'){error('Choose a saved Studio output you own.');return}
  const id=p.imageId==='webp-neutral'?'original-neutral':p.imageId;
  const record=p.imageId==='import-no-record'?null:{model:'recorded-'+id+'.safetensors',prompt:'unresolved '+id,resolvedPrompt:'portrait '+id,negativePrompt:'bad',resolvedNegativePrompt:'resolved bad '+id,parameters:{sampler:'euler',scheduler:'simple',rawRequestOverride:'unsafe raw'},loras:[{name:'identity.safetensors',weight:.8}]};
  reply({image:{id,url:'/api/v1/images/'+id},record});return
 }
 if(p.type==='finalize_stage'){
  const ordinal=mock.calls.filter(c=>c.type==='finalize_stage').length;
  controller.onMessage({type:'folder_expression_progress',requestId:p.requestId,data:{step:2,totalSteps:10,preview:art}});
  const timer=setTimeout(()=>{mock.pending.delete(p.requestId);if(mock.failKind===p.stage.kind){error('Fixture stage failed');return}const id='stage-'+ordinal;reply({id,url:'/api/v1/images/'+id,record:{prompt:'MUTATED DO NOT INHERIT',model:'wrong-model'}},'folder_expression_result')},mock.delay);
  mock.pending.set(p.requestId,timer);return
 }
 if(p.type==='stop_folder_expression'){clearTimeout(mock.pending.get(p.requestId));mock.pending.delete(p.requestId);reply(null,'folder_expression_stopped');return}
 if(p.type==='edit_png_chunk'){
  const transfer=mock.transfers.get(p.uploadId)||'';if(p.offset!==transfer.length)throw Error('Bad chunk offset');const data=transfer+p.chunk;mock.transfers.set(p.uploadId,data);reply({received:data.length},'edit_result');return
 }
 if(p.type==='discard_edit_png'){mock.transfers.delete(p.uploadId);return}
 if(p.type==='save_local_edit'){
  const data=mock.transfers.get(p.uploadId);if(!data||p.png)throw Error('Missing chunk transfer');mock.pngs.push({data,request:p});mock.transfers.delete(p.uploadId);const id='despill-'+mock.pngs.length;reply({id,url:'/api/v1/images/'+id},'edit_result');return
 }
 if(p.type==='optimize_delivery_image'){
  if(mock.failOptimize){error('Encoder unavailable');return}
  reply({id:'webp-'+p.imageId,url:'/api/v1/images/webp-'+p.imageId,optimized:true,originalBytes:4000,encodedBytes:1000},'edit_result');return
 }
}};
bindRequestUuid(ctx);
window.controller=new StudioController(ctx,{root},()=>{},()=>{},defaultStudioBehavior(),()=>{});
controller.state.permissions={images:true,imageGen:true,metadata:true};controller.state.connection={id:'swarm-1',model:'fallback.safetensors',provider:'swarmui',default_parameters:{}};controller.state.connections=[controller.state.connection];controller.connectionHydrated=true;controller.workflowCatalogDeferred=false;
window.openFixture=(images={neutral:'webp-neutral',joy:'source-joy'},connection=true)=>{
 const member={id:'actor',name:'Actor',prefix:'actor',images:Object.fromEntries(Object.entries(images).map(([label,id])=>[label,{id,url:art}])),settings:null};
 window.member=member;controller.state.connection=connection?controller.state.connections[0]:null;
 controller.openFolderExpressions({member,save:async value=>{mock.saves.push(structuredClone(value));if(mock.saveConflict&&Object.values(value.images).some(i=>/^(webp-)?(stage|despill)-/.test(i.id)))throw Error('Wardrobe changed');},publish:async()=>{}})
};openFixture();</script>'''
def choose(dialog,name):dialog.get_by_role('combobox',name='Processing recipe',exact=True).select_option(name)
def stage_two(dialog):
 dialog.get_by_role('button',name='Enhance',exact=True).click()
 expect(dialog.get_by_role('combobox',name='Processing recipe').locator('option[value="Portrait finishing"]')).to_have_count(1)
def close_open(page,dialog,images,connection=True):
 dialog.get_by_role('button',name='Close',exact=True).first.click();expect(dialog).not_to_be_visible()
 page.evaluate('([images,connection])=>openFixture(images,connection)',[images,connection]);expect(dialog).to_be_visible();stage_two(dialog)
def recipe_geometry(dialog):
 return dialog.locator('.ss-expression-recipe-picker').evaluate("""e=>{const p=e.querySelector('select').getBoundingClientRect(),r=e.querySelector('button').getBoundingClientRect(),c=e.closest('.ss-expression-config').getBoundingClientRect();return {x:r.left-c.left,y:r.top-c.top,w:r.width,h:r.height,gap:r.left-p.right,bottom:r.bottom-p.bottom,overflow:e.scrollWidth>e.clientWidth+1}}""")
def assert_geometry(dialog,baseline=None):
 g=recipe_geometry(dialog)
 assert not g['overflow'] and 0<=g['gap']<=10 and abs(g['bottom'])<=1 and 30<=g['w']<=40 and 30<=g['h']<=40,g
 if baseline:assert all(abs(g[k]-baseline[k])<=1 for k in ('x','y','w','h')), (g,baseline)
 return g
def count(page):return page.evaluate('mock.calls.filter(c=>c.type==="finalize_stage").length')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
 try:
  for width in (1440,390,320):
   page=browser.new_page(viewport={'width':width,'height':850});page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(e.stack or str(e)))
   page.set_content(HTML,wait_until='domcontentloaded');dialog=page.locator('.ss-expression-dialog');expect(dialog).to_be_visible()
   assert page.evaluate('mock.calls.filter(c=>c.type==="finalize_recipes").length')==0
   stage_two(dialog)
   expect(dialog.locator('.ss-expression-upscale-check')).to_have_attribute('data-status','installed')
   refresh=dialog.get_by_role('button',name='Refresh recipes',exact=True)
   manual_geometry=assert_geometry(dialog)
   (ROOT/'test-results').mkdir(exist_ok=True);page.screenshot(path=str(ROOT/f'test-results/expression-finalize-manual-{width}.png'))
   page.evaluate('mock.recipeDelay=300;mock.recipeError=true');refresh.click();expect(refresh).to_have_attribute('aria-busy','true');assert_geometry(dialog,manual_geometry)
   expect(dialog.get_by_text('Recipe catalog unavailable',exact=True)).to_be_visible();assert_geometry(dialog,manual_geometry)
   page.evaluate('mock.recipeError=false');refresh.click();expect(refresh).to_have_attribute('aria-busy','false');assert_geometry(dialog,manual_geometry)
   choose(dialog,'Portrait finishing');assert_geometry(dialog,manual_geometry)
   expect(dialog.get_by_text('Refinement → AI upscale → Background removal → Despill → WebP',exact=True)).to_be_visible()
   assert dialog.locator('.ss-expression-config').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
   (ROOT/'test-results').mkdir(exist_ok=True);page.screenshot(path=str(ROOT/f'test-results/expression-finalize-recipe-{width}.png'))
   page.evaluate('mock.delay=300');dialog.get_by_role('button',name='Finalize all',exact=True).click()
   expect(refresh).to_be_disabled();assert_geometry(dialog,manual_geometry)
   expect(dialog.get_by_text('2/2 finished · originals retained',exact=True)).to_be_visible(timeout=20000)
   assert_geometry(dialog,manual_geometry);page.evaluate('mock.delay=30')
   calls=page.evaluate('mock.calls.filter(c=>c.type==="finalize_stage")');assert [c['stage']['kind'] for c in calls]==['refine','upscale','cutout']*2,calls
   assert calls[0]['imageId']=='original-neutral' and calls[3]['imageId']=='source-joy'
   for i,source in ((0,'original-neutral'),(3,'source-joy')):
    config=calls[i]['config'];assert config['model']=='recorded-'+source+'.safetensors' and config['prompt']=='portrait '+source
    assert config['parameters']['loras']==['identity.safetensors'] and config['parameters']['loraWeights']==[.8] and 'rawRequestOverride' not in config['parameters']
    assert all(c['config']==config for c in calls[i:i+3]);assert calls[i+1]['imageId']==f'stage-{i+1}' and calls[i+2]['imageId']==f'stage-{i+2}'
   pngs=page.evaluate('mock.pngs');assert len(pngs)==2
   for i,saved in enumerate(pngs):
    assert saved['request']['sourceId']==f'stage-{(i+1)*3}' and saved['request']['operation']=='finalize-despill'
    cleaned=Image.open(io.BytesIO(base64.b64decode(saved['data'].split(',')[1]))).convert('RGBA');assert cleaned.size==cutout.size and cleaned.getchannel('A').tobytes()==cutout.getchannel('A').tobytes();assert cleaned.getpixel((1,1))==(30,141,120,255)
   assert page.evaluate('mock.calls.filter(c=>c.type==="optimize_delivery_image").map(c=>[c.imageId,c.force])')==[['despill-1',True],['despill-2',True]]
   assert page.evaluate('member.images.neutral.id')=='webp-despill-1' and page.evaluate('member.images.joy.id')=='webp-despill-2'
   assert page.evaluate('mock.saves.every(s=>Object.values(s.images).every(i=>["webp-neutral","source-joy","webp-despill-1","webp-despill-2"].includes(i.id)))')
   assert page.evaluate('mock.calls.filter(c=>c.type==="finalize_protect"&&c.release).length')==2
   dialog.get_by_role('button',name='Next / Publish',exact=True).click();assert dialog.locator('[data-expression-focus=run-send]').is_visible()
   assert page.evaluate('mock.calls.filter(c=>c.type==="process_folder_expression").length')==0
   close_open(page,dialog,{'neutral':'stop-source','joy':'next-source'});choose(dialog,'Portrait finishing');page.evaluate('mock.delay=1500');start=count(page)
   dialog.get_by_role('button',name='Finalize all',exact=True).click();page.wait_for_function('(n)=>mock.calls.filter(c=>c.type==="finalize_stage").length===n+1',arg=start)
   dialog.get_by_role('button',name='Stop finalize all',exact=True).click();expect(dialog.get_by_text('Stopped · 0/2 finished · originals retained',exact=True)).to_be_visible()
   assert page.evaluate('member.images.neutral.id')=='stop-source' and page.evaluate('member.images.joy.id')=='next-source' and count(page)==start+1;page.evaluate('mock.delay=30')
   close_open(page,dialog,{'neutral':'import-no-record'});choose(dialog,'Unavailable model');start=count(page)
   dialog.get_by_role('button',name='Finalize all',exact=True).click();expect(dialog.get_by_text('AI upscale: Choose an installed upscaler and integer 1–4× factor',exact=True)).to_be_visible()
   choose(dialog,'Disabled stages');assert not dialog.get_by_role('button',name='Finalize all',exact=True).is_enabled()
   choose(dialog,'Portrait finishing');dialog.get_by_role('button',name='Finalize all',exact=True).click();expect(dialog.locator('[data-expression-recipe-result]').get_by_text('Refinement: Choose model and prompt · source has no recorded render context',exact=True)).to_be_visible();assert count(page)==start
   close_open(page,dialog,{'neutral':'import-no-record'},False);choose(dialog,'Local edge cleanup');caps=page.evaluate('mock.calls.filter(c=>c.type==="postproduction_capabilities").length')
   dialog.get_by_role('button',name='Finalize all',exact=True).click();expect(dialog.get_by_text('1/1 finished · originals retained',exact=True)).to_be_visible();assert page.evaluate('mock.calls.filter(c=>c.type==="postproduction_capabilities").length')==caps
   close_open(page,dialog,{'neutral':'failed-source','joy':'good-source'});choose(dialog,'Portrait finishing');page.evaluate('mock.failKind="cutout"')
   dialog.get_by_role('button',name='Finalize all',exact=True).click();expect(dialog.get_by_text('0/2 finished · 2 failed · Fixture stage failed · originals retained',exact=True)).to_be_visible()
   assert page.evaluate('member.images.neutral.id')=='failed-source' and page.evaluate('member.images.joy.id')=='good-source'
   page.evaluate('mock.failKind=""');dialog.get_by_role('button',name='Retry failed',exact=True).click();expect(dialog.get_by_text('2/2 finished · originals retained',exact=True)).to_be_visible()
   close_open(page,dialog,{'neutral':'conflict-source','joy':'unchanged-source'});choose(dialog,'Portrait finishing');page.evaluate('mock.saveConflict=true');start=count(page)
   dialog.get_by_role('button',name='Finalize all',exact=True).click();expect(dialog.get_by_text('0/2 finished · 1 failed · Finished copy saved in Library; Cast replacement not confirmed. Reopen before retrying. Wardrobe changed · originals retained',exact=True)).to_be_visible()
   assert count(page)==start+3 and not dialog.get_by_role('button',name='Finalize all',exact=True).is_enabled() and page.evaluate('member.images.joy.id')=='unchanged-source'
   assert not errors,errors
   print(f'Expression shared Finalize {width}px: controller RPC, source lineage, fixed context, disabled stages, terminal WebP, pixel despill, preflight, Stop, retry and save acknowledgement PASS',flush=True);page.close()
 finally:browser.close()
