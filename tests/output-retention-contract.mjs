import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../dist/backend.js',import.meta.url),'utf8');
const start=source.indexOf('const studioAssetWrites = new Map()'),end=source.indexOf('async function rememberStudioAsset',start);
assert.ok(start>=0&&end>start);
const store=new Map(),writes=[];let pauseWrite=null;
const key=(user,file)=>JSON.stringify([user,file]);
const spindle={userStorage:{getJson:async(file,o)=>structuredClone(store.get(key(o.userId,file))??o.fallback),setJson:async(file,v,o)=>{if(pauseWrite&&o.userId==='race')await pauseWrite;store.set(key(o.userId,file),structuredClone(v));writes.push([o.userId,file,v]);}}};
let uuid=0;
const api=new Function('spindle','backendUuid','asRecord','asString',source.slice(source.indexOf('const CAST_LOCATION_VARIANTS ='),source.indexOf('function cleanCastLocationVariants'))+'\n'+source.slice(start,end)+'\nreturn {readStudioRetention,writeStudioRetention,tagStudioGeneration};')(spindle,async()=>`asset-${++uuid}`,x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{},x=>typeof x==='string'?x:'');
const file='studio-output-retention.json',profile='studio-generation-profile.json';
const tag=async(user,parameters={},studioStage='general_generation',extra={})=>{const input={parameters:structuredClone(parameters),studioStage,...extra};const metadata=await api.tagStudioGeneration(input,user);return {metadata,raw:JSON.parse(input.parameters.rawRequestOverride)}};
assert.equal(await api.readStudioRetention('one',true),undefined);
store.set(key('one',profile),{input:{parameters:{rawRequestOverride:'{"param_map":{"donotsave":true,"cfgscale":3}}'}}});
assert.equal(await api.readStudioRetention('one',true),true);assert.deepEqual(store.get(key('one',file)),{skipSwarmSave:true});
store.delete(key('one',profile));assert.equal(await api.readStudioRetention('one',true),true);assert.equal(await api.readStudioRetention('two',true),undefined);
for(const stage of ['general_generation','inline_illustration','expression_draft','cast_background','inpaint_variant','refinement_result']){
 const {metadata,raw}=await tag('one',{rawRequestOverride:'{"param_map":{"maskblur":3,"donotsave":false,"extra_metadata":{"custom":"kept"}}}'},stage);
 assert.equal(raw.donotsave,true);assert.equal(raw.maskblur,3);assert.equal(raw.extra_metadata.custom,'kept');assert.equal(metadata.studio_storage,'lumi_only');
}
for(const [stage,params] of [['upscale_result',{rawRequestOverride:'{"comfyworkflowraw":"graph"}'}],['detailer_result',{rawRequestOverride:'{"comfyuicustomworkflow":"saved"}'}],['selection_mask',{rawRequestOverride:'{"param_map":{"comfyworkflowraw":"graph"}}'}]]){
 const {metadata,raw}=await tag('one',params,stage);assert.equal(raw.donotsave,true);assert.equal(metadata.studio_storage,'swarm_no_save_requested');assert.notEqual(metadata.studio_storage,'lumi_only');
}
const direct=await tag('one',{workflow:{nodes:[]},rawRequestOverride:'{"donotsave":true}'},'background_removed');assert.equal(direct.raw.donotsave,undefined);assert.equal(direct.metadata.studio_storage,'workflow_managed');
assert.equal((await tag('two')).raw.donotsave,undefined);
await api.writeStudioRetention(false,'one');assert.equal((await tag('one',{rawRequestOverride:'{"donotsave":true,"maskblur":3}'})).raw.donotsave,undefined);
assert.equal((await tag('one',{rawRequestOverride:'{"donotsave":true}'},'expression_draft',{studioGenesisJob:'job'})).raw.donotsave,true,'explicit album retention still applies');
assert.equal((await tag('one',{rawRequestOverride:'{"donotsave":true}'},'local_edit')).metadata.studio_storage,'lumi_only');
await assert.rejects(()=>api.writeStudioRetention('true','one'),/valid output retention/);
store.set(key('two',profile),{input:{parameters:{rawRequestOverride:'{"donotsave":true}'}}});assert.equal(await api.readStudioRetention('two',true),true);assert.equal(await api.readStudioRetention('one',true),false);
let release;pauseWrite=new Promise(r=>release=r);const save=api.writeStudioRetention(true,'race'),dispatch=tag('race');assert.equal((await tag('other')).raw.donotsave,undefined);release();await save;assert.equal((await dispatch).raw.donotsave,true,'dispatch waits for an already received preference write');
console.log('Output retention compiled metadata boundary: account isolation, migration, native and workflow stages, normal/off, Genesis/local Edit, invalid input and write/dispatch race: PASS');
