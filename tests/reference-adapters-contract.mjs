import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {stripTypeScriptTypes} from 'node:module'
const definitions=JSON.parse(await readFile('tests/fixtures/reference-node-schemas.json','utf8'))
const shared=await readFile('src/state/reference-adapters.ts','utf8'),workflow=await readFile('src/workflows/reference-adapters.ts','utf8'),tools=await readFile('src/workflows/tool-settings.ts','utf8')
let schemas=structuredClone(definitions),reads=0
const asRecord=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{}
const fields=info=>({...info.input?.required,...info.input?.optional})
const env={asRecord,recipeRecord:asRecord,asString:v=>String(v??''),finalizeNumber:(n,d,min,max)=>typeof n==='number'&&Number.isFinite(n)?Math.max(min,Math.min(max,n)):d,
 getConnection:async()=>({id:'connection'}),resolveEffectiveCompiler:async(_mode,model)=>({known:/anima|krea2/.test(model),family:/anima/.test(model)?'anima':'krea'}),
 resolveVisualReferenceImage:async(id)=>{reads++;if(id==='missing')return null;return{data:'QUJD',mimeType:'image/png'}},
 boundedStudioRead:f=>f(),postNode:async(_c,name)=>structuredClone(schemas[name]||{}),postFields:fields,postHas:(info,keys)=>keys.every(key=>Object.hasOwn(fields(info),key)),postChoices:(info,key)=>{const field=fields(info)[key];return Array.isArray(field?.[0])?field[0]:[]},
 withAnimaReference:async(input)=>({...input,legacy:true}),getMetadataToken:async()=>null,getSession:async()=> 'fixture',corsJson:async()=>({list:[{id:'useipadapter',values:['PLUS (high strength)']}]}),normalizeBaseUrl:()=>'',}
const api=new Function(...Object.keys(env),stripTypeScriptTypes(shared+'\n'+workflow+'\n'+tools,{mode:'transform'})+';return {withReferenceAdapter,referenceAdapterOptions,cleanReferenceSettings};')(...Object.values(env))
const input=(method,extra={})=>({connection_id:'connection',model:method.startsWith('anima')?'anima.safetensors':'krea2_turbo.safetensors',prompt:'new scene',parameters:{width:768,height:1024,steps:20,cfgScale:4,referenceAdapter:method,...extra}})
const graph=result=>JSON.parse(JSON.parse(result.parameters.rawRequestOverride).comfyworkflowraw)
const named=(graph,type)=>Object.entries(graph).filter(([,n])=>n.class_type===type)
for(const method of ['anima-ipadapter','krea-identity','krea-reid','krea-reference']){
 schemas=structuredClone(definitions)
 const result=await api.withReferenceAdapter(input(method),{id:'saved',url:''},'user'),nodes=graph(result)
 const sampler=named(nodes,'KSampler')[0][1]
 assert.equal(sampler.inputs.denoise,1)
 assert.equal(named(nodes,'SwarmLoadImageB64').length,1)
 assert.equal(result.parameters.referenceImages[0].data,'QUJD')
 for(const n of Object.values(nodes))for(const v of Object.values(n.inputs))if(Array.isArray(v)&&typeof v[0]==='string'&&Number.isInteger(v[1]))assert.ok(nodes[v[0]],`Dangling link ${v}`)
 if(method==='anima-ipadapter'){
  assert.equal(named(nodes,'AnimaIPAdapterApply')[0][1].inputs.strength,.65)
  assert.equal(named(nodes,'AnimaIPAdapterLoader')[0][1].inputs.auto_download,false)
  assert.equal(named(nodes,'AnimaIPAdapterApply')[0][1].inputs.use_lora,true)
 }
 if(method==='krea-identity'){
  const patch=named(nodes,'Krea2EditModelPatch')[0][1]
  assert.deepEqual(patch.inputs.target_latent,sampler.inputs.latent_image)
  assert.equal(patch.inputs.ref_position,'beside (right of target)')
  assert.equal(named(nodes,'Krea2EditGroundedEncode').length,2)
  assert.equal(named(nodes,'LoraLoaderModelOnly')[0][1].inputs.lora_name,'krea2_identity_edit_v2.safetensors')
 }
 if(method==='krea-reid'){
  assert.equal(named(nodes,'Krea2OstrisEditModelPatch')[0][1].inputs.kv_cache,true)
  assert.equal(named(nodes,'FluxKontextMultiReferenceLatentMethod').length,2)
  assert.equal(named(nodes,'ImageScaleToTotalPixels')[0][1].inputs.megapixels,.140625)
  assert.equal(sampler.inputs.steps,8);assert.equal(sampler.inputs.cfg,1);assert.equal(result.parameters.steps,8);assert.equal(result.parameters.cfgScale,1)
 }
 if(method==='krea-reference'){
  const card=named(nodes,'KGKrea2ImageGuideCardV11')[0]
  assert.equal(card[1].inputs['Use image for'],'keep the same subject')
  assert.deepEqual(nodes[sampler.inputs.positive[0]].inputs['Reference 1 guide card'],[card[0],0])
  assert.equal(named(nodes,'LoraLoaderModelOnly').length,0,'V11 is training-free, no functional edit LoRA')
 }
 const before=reads
 await assert.rejects(()=>api.withReferenceAdapter(input(method,{rawRequestOverride:'{"comfyworkflowraw":"custom"}'}),{id:'saved',url:''}),/custom workflow/)
 assert.equal(reads,before,'Workflow conflict is rejected before reading source pixels')
 await assert.rejects(()=>api.withReferenceAdapter(input(method),{id:'missing',url:''}),/accessible saved/)
 await assert.rejects(()=>api.withReferenceAdapter({...input(method),model:'other.safetensors'},{id:'saved',url:''}),/recognized/)
 console.log('PASS adapter graph + failure paths:',method)
}
schemas=structuredClone(definitions);delete schemas.AnimaIPAdapterApply
await assert.rejects(()=>api.withReferenceAdapter(input('anima-ipadapter'),{id:'saved',url:''}),/Install.*AnimaIPAdapterApply/)
schemas=structuredClone(definitions);delete schemas.Krea2EditModelPatch.input.optional.target_latent
await assert.rejects(()=>api.withReferenceAdapter(input('krea-identity'),{id:'saved',url:''}),/Update Krea2EditModelPatch/)
schemas=structuredClone(definitions);schemas.AnimaIPAdapterLoader.input.required.ip_adapter_name=[['a.safetensors','b.safetensors']]
await assert.rejects(()=>api.withReferenceAdapter(input('anima-ipadapter'),{id:'saved',url:''}),/Multiple/)
const picked=await api.withReferenceAdapter(input('anima-ipadapter',{referenceAdapterModel:'b.safetensors'}),{id:'saved',url:''})
assert.equal(named(graph(picked),'AnimaIPAdapterLoader')[0][1].inputs.ip_adapter_name,'b.safetensors')
schemas=structuredClone(definitions)
const styles=await api.withReferenceAdapter(input('krea-identity',{loras:['style.safetensors','krea2_identity_edit_v2.safetensors'],loraWeights:[.8,1]}),{id:'saved',url:''})
assert.equal(named(graph(styles),'LoraLoader').length,1);assert.equal(named(graph(styles),'LoraLoaderModelOnly').length,1)
await assert.rejects(()=>api.withReferenceAdapter(input('krea-identity',{loras:['krea2_general_edit_v2.safetensors']}),{id:'saved',url:''}),/one reference method/)
await assert.rejects(()=>api.withReferenceAdapter(input('krea-identity',{referenceAdapterModel:'krea2_reid_rank32.safetensors'}),{id:'saved',url:''}),/do not match/)
assert.equal((await api.withReferenceAdapter(input('anima'),{id:'saved',url:''})).legacy,true)
assert.equal(api.referenceAdapterOptions('krea').length,3)
assert.deepEqual(api.cleanReferenceSettings({referenceAdapterModel:' weights ',referenceStrength:Infinity,referencePurpose:'arbitrary'}),{referenceAdapterModel:'weights'})
console.log('PASS installed-schema discovery, ambiguity selection, duplicate/conflicting adapters, migration and persistence sanitization')
