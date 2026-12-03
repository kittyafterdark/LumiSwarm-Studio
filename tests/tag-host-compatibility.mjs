import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {stripTypeScriptTypes} from 'node:module'
const source=await readFile('src/backend.ts','utf8')
const capability=source.slice(source.indexOf('function taggedMutationCapability('),source.indexOf('\nfunction rememberTaggedTerminal'))
const mutations=source.slice(source.indexOf('function taggedMessagePatch('),source.indexOf('\nfunction taggedMessageMatchScore('))
const compile=(spindle)=>new Function('spindle','cleanTaggedSwipeId','asString','asRecord',stripTypeScriptTypes(capability+'\n'+mutations,{mode:'transform'})+';return {taggedMessagePatch,updateTaggedMessage}')(
 spindle,v=>Number.isInteger(v)&&v>=0?v:undefined,v=>String(v??''),v=>v&&typeof v==='object'?v:{})
for(const conditional of [false,true])for(const metadataMerge of [false,true]){
 let row={id:'row',content:'A',swipe_id:0,swipes:['A','B'],metadata:{other:'keep',swarm_studio_tagged_images:[]}}
 const target={...structuredClone(row),studioSwipeId:1,content:'B'},writes=[]
 const host={host:{capabilities:{...(conditional?{'chat-conditional-message-v1':1}:{}),...(metadataMerge?{'chat-metadata-patch-v1':1}:{})}},chat:{
  async getMessages(){row.metadata.concurrent='latest';return[structuredClone(row)]},
  async updateMessage(chatId,id,patch){
   assert.equal(chatId,'chat');assert.equal(id,'row');writes.push(patch)
   assert.equal(Object.hasOwn(patch,'expectedSource'),conditional)
   assert.equal(Object.hasOwn(patch,'metadata_patch'),metadataMerge)
   if(patch.swipes)row.swipes=[...patch.swipes]
   if(patch.metadata_patch)row.metadata={...row.metadata,...patch.metadata_patch}
   if(patch.metadata)row.metadata=patch.metadata
   row.content=row.swipes[row.swipe_id]
  }
 }}
 const api=compile(host)
 await api.updateTaggedMessage('chat','row',target,'illustrated B',{swarm_studio_tagged_images:[{jobId:'fixture'}]},'user')
 assert.equal(writes.length,1);assert.deepEqual(row.swipes,['A','illustrated B']);assert.equal(row.content,'A');assert.equal(row.swipe_id,0);assert.equal(row.metadata.other,'keep')
 if(!conditional||!metadataMerge)assert.equal(row.metadata.concurrent,'latest')
 assert.equal(row.metadata.swarm_studio_tagged_images[0].jobId,'fixture')
 // A base host must reject a source changed since the caller's read, before write.
 if(!conditional){
  const before=writes.length;row.swipes[0]='new user edit'
  await assert.rejects(()=>api.updateTaggedMessage('chat','row',target,'stale B'),/MESSAGE_SOURCE_CHANGED/)
  assert.equal(writes.length,before);assert.equal(row.swipes[0],'new user edit')
 }
 console.log(`PASS conditional=${conditional} metadataMerge=${metadataMerge}: source/swipe preservation, metadata and supported payloads`)
}
// No host descriptor is required for the existing mutation API.
const {taggedMessagePatch}=compile({})
assert.deepEqual(taggedMessagePatch({content:'old'},'new'),{content:'new'})
