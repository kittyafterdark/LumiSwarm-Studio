import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {stripTypeScriptTypes} from 'node:module'
const source=await Promise.all(['src/state/reference-adapters.ts','src/state/tool-settings.ts','src/workflows/tool-settings.ts','src/workflows/reference-adapters.ts'].map(path=>readFile(path,'utf8')))
const schemas=JSON.parse(await readFile('tests/fixtures/reference-node-schemas.json','utf8'))
schemas.VAELoader.input.required.vae_name=[['qwen_image_vae.safetensors','other/qwen_image_vae.safetensors',...Array.from({length:520},(_,i)=>`folder_${i}/unused.safetensors`)]]
const stores=new Map(),asRecord=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{},fields=info=>({...info.input?.required,...info.input?.optional})
const conn=id=>({id,name:id,model:'anima.safetensors',api_url:'http://fixture',default_parameters:{vae:'qwen_image_vae.safetensors',qwenModel:'qwen_3_06b_base.safetensors'}})
let permitted=true
const env={asRecord,recipeRecord:asRecord,asString:v=>String(v??''),spindle:{permissions:{has:()=>permitted},userStorage:{getJson:async(_file,{userId})=>structuredClone(stores.get(userId)||null),setJson:async(_file,value,{userId})=>{stores.set(userId,structuredClone(value))}}},getConnection:async(id,user)=>{if(!id||!user)throw Error('Missing owned connection');return conn(id)},resolveEffectiveCompiler:async(_mode,model)=>({known:/anima|krea/.test(model),family:/anima/.test(model)?'anima':'krea',diagnostic:'fixture'}),boundedStudioRead:f=>f(),postNode:async(_conn,name)=>{if(!permitted)throw Error('Denied');return structuredClone(schemas[name]||{})},postFields:fields,postChoices:(info,key)=>fields(info)[key]?.[0]||[],postHas:(info,keys)=>keys.every(key=>Object.hasOwn(fields(info),key)),getMetadataToken:async()=>null,getSession:async()=> 'fixture',normalizeBaseUrl:v=>v,corsJson:async()=>({list:[{id:'vae',subtype:'VAE',values:['None','native-qwen','native-other']},{id:'qwenmodel',subtype:'Clip'}],models:{Clip:[['native-encoder','qwen']]}}),withTaggedMessageFinalizeLock:async(_key,fn)=>fn(),resolveVisualReferenceImage:async()=>({data:'QUJD',mimeType:'image/png'}),finalizeNumber:(n,d,min,max)=>Number.isFinite(n)?Math.max(min,Math.min(max,n)):d}
const api=new Function(...Object.keys(env),stripTypeScriptTypes(source.join('\n'),{mode:'transform'})+';return {loadStudioToolView,saveStudioToolView,resolveStudioToolInput,readToolSettings,withModernReference,toolFamilyKey,graphComponentParameters,applyNativeAutomaticVae};')(...Object.values(env))
const base={connectionId:'A',model:'anima.safetensors',scope:'shared',method:''}
async function save(scope,method,values,user='alice',connectionId='A',model=base.model){const request={...base,scope,method,connectionId,model};const view=await api.loadStudioToolView(request,user);await api.saveStudioToolView({...request,family:view.family,baseline:view.values,values},user);return view}
await save('shared','',{vae:'native-qwen',qwenModel:'native-encoder'})
await save('edit','',{vae:null})
await save('shared','anima-ipadapter',{referenceVae:'other/qwen_image_vae.safetensors'})
await save('expressions','anima-ipadapter',{referenceVae:'qwen_image_vae.safetensors'})
const input=(connection_id='A',model='anima.safetensors',parameters={})=>({connection_id,model,prompt:'test',parameters})
const resolve=(scope,params={},method='',user='alice',connection='A',model=base.model)=>api.resolveStudioToolInput(input(connection,model,params),scope,user,params,method)
assert.deepEqual((await resolve('generate')).parameters,{vae:'native-qwen',qwenModel:'native-encoder'})
assert.equal((await resolve('edit')).parameters.vae,null)
assert.equal((await resolve('edit',{vae:'explicit'})).parameters.vae,'explicit')
assert.deepEqual((await resolve('generate',{},'anima-ipadapter')).parameters,{referenceVae:'other/qwen_image_vae.safetensors'})
assert.equal((await resolve('expressions',{},'anima-ipadapter')).parameters.referenceVae,'qwen_image_vae.safetensors')
assert.deepEqual((await resolve('generate',{},'anima')).parameters,{})
assert.deepEqual((await resolve('generate',{},'','bob')).parameters,{})
assert.deepEqual((await resolve('generate',{},'','alice','B')).parameters,{})
assert.deepEqual((await resolve('generate',{},'','alice','A','unknown.safetensors')).parameters,{})
assert.equal(api.toolFamilyKey('folder/mystery.safetensors','anima',false),'checkpoint:folder/mystery.safetensors')
const custom={rawRequestOverride:'{"comfyworkflowraw":"explicit"}'};assert.deepEqual((await resolve('generate',custom)).parameters,custom)
const view=await api.loadStudioToolView({...base,method:'anima-ipadapter'},'alice');assert.equal(view.catalog.find(x=>x.key==='referenceVae').choices.length,522)
const graphInput=await resolve('generate',{width:768,height:1024,referenceAdapter:'anima-ipadapter'},'anima-ipadapter')
const graphResult=await api.withModernReference(graphInput,{id:'saved',url:''},'anima-ipadapter','alice')
const graph=JSON.parse(JSON.parse(graphResult.parameters.rawRequestOverride).comfyworkflowraw)
const effective=await resolve('generate',{unet:'anima.safetensors'},'anima-ipadapter','alice','A','unknown.safetensors')
assert.equal(effective.parameters.referenceVae,'other/qwen_image_vae.safetensors')
await api.withModernReference(effective,{id:'saved',url:''},'anima-ipadapter','alice')
assert.equal(Object.values(graph).find(n=>n.class_type==='VAELoader').inputs.vae_name,'other/qwen_image_vae.safetensors')
await assert.rejects(()=>api.saveStudioToolView({...base,scope:'shared',family:'anima',baseline:{},values:{vae:'native-other'}},'alice'),/another window/)
const nativeView=await api.loadStudioToolView(base,'alice');await assert.rejects(()=>api.saveStudioToolView({...base,family:'anima',baseline:nativeView.values,values:{vae:'not-installed'}},'alice'),/no longer an advertised/)
permitted=false;assert.ok((await api.loadStudioToolView({...base,method:'anima-ipadapter'},'alice')).catalog.every(field=>field.error));await save('edit','',{},'alice');permitted=true
assert.equal((await resolve('edit')).parameters.vae,'native-qwen')
// Snapshot remains independent of later writes, even before graph assembly.
const snapshot=await api.readToolSettings('alice');await save('shared','anima-ipadapter',{referenceVae:'qwen_image_vae.safetensors'})
const snapInput=await api.resolveStudioToolInput(input('A',base.model,{}),'generate','alice',{},'anima-ipadapter',snapshot)
assert.equal(snapInput.parameters.referenceVae,'other/qwen_image_vae.safetensors')
assert.equal((await resolve('generate',{},'anima-ipadapter')).parameters.referenceVae,'qwen_image_vae.safetensors')
assert.equal(api.graphComponentParameters(input(),conn('A')).vae,'qwen_image_vae.safetensors')
assert.equal(api.graphComponentParameters(input('A',base.model,{vae:null}),conn('A')).vae,null)
const nativeAuto={vae:null};api.applyNativeAutomaticVae(nativeAuto);assert.deepEqual(JSON.parse(nativeAuto.rawRequestOverride),{automaticvae:true})
for(const raw of ['{"vae":"explicit"}','{"automaticvae":false}','{"comfyworkflowraw":"explicit"}','{"param_map":{"vae":"explicit"}}']){const p={vae:null,rawRequestOverride:raw};api.applyNativeAutomaticVae(p);assert.equal(p.rawRequestOverride,raw)}
const nested={vae:null,rawRequestOverride:'{"title":"test","param_map":{"steps":20}}'};api.applyNativeAutomaticVae(nested);assert.deepEqual(JSON.parse(nested.rawRequestOverride),{title:'test',param_map:{steps:20,automaticvae:true}})
console.log('Tool settings contract PASS: exact catalog paths (>500), account/connection/family/workspace/method isolation, null, precedence, stale writes, unavailable filenames, reset and actual modern graph loader')
