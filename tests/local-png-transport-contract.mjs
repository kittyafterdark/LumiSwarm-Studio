import assert from 'node:assert/strict'
import { StudioController,bindRequestUuid } from '../dist/frontend.js'
const CHUNK=96*1024
const png='data:image/png;base64,'+'A'.repeat(CHUNK*2+4)
let next=0
const unbind=bindRequestUuid({uuid:{v4:()=>`host-${++next}`}})
function fixture({rejectChunk=false,badAck=false,abortOnAck,abortOnCommit,failCommit=false}={}){
  const calls=[],messages=[],statuses=[];let bytes=''
  const controller={disposed:false,ctx:{sendToBackend:message=>messages.push(message)},async editRequest(type,data,progress,signal,idleMs){
    calls.push({type,data,idleMs});assert.equal(signal,undefined)
    if(type==='edit_png_chunk'){
      assert.equal(idleMs,15000);assert.equal(data.offset,bytes.length);assert.equal(data.total,png.length);assert.ok(data.chunk.length<=CHUNK)
      if(rejectChunk)throw Error('Rejected fixture chunk')
      bytes+=data.chunk;abortOnAck?.abort();return {received:bytes.length+(badAck?1:0)}
    }
    assert.equal(type,'save_local_edit');assert.equal(idleMs,60000);assert.equal(bytes,png);assert.ok(!('png' in data));progress?.({message:'Persisting PNG'});abortOnCommit?.abort();if(failCommit)throw Error('Unknown storage outcome');return {id:'saved-image',url:'/api/v1/images/saved-image'}
  }}
  return {calls,messages,statuses,run:options=>StudioController.prototype.saveEditPNG.call(controller,png,'source-image','Despill',message=>statuses.push(message),options)}
}
try{
  const complete=fixture();assert.equal((await complete.run({operation:'finalize-despill',workspaceId:'workspace-id'})).id,'saved-image');assert.deepEqual(complete.calls.map(c=>c.type),['edit_png_chunk','edit_png_chunk','edit_png_chunk','save_local_edit']);assert.equal(new Set(complete.calls.map(c=>c.data.uploadId)).size,1);assert.match(complete.calls[0].data.uploadId,/^host-/);assert.equal(complete.calls.at(-1).data.workspaceId,'workspace-id');assert.equal(complete.calls.at(-1).data.operation,'finalize-despill');assert.equal(complete.calls.at(-1).data.sourceId,'source-image');assert.ok(complete.statuses.includes('Persisting PNG'));assert.equal(complete.messages.length,0)
  for(const [options,pattern] of [[{rejectChunk:true},/Rejected fixture chunk/],[{badAck:true},/acknowledgement mismatch/]]){const f=fixture(options);await assert.rejects(f.run({}),pattern);assert.equal(f.calls.length,1);assert.deepEqual(f.messages,[{type:'discard_edit_png',uploadId:f.calls[0].data.uploadId}])}
  const stop=new AbortController(),stopped=fixture({abortOnAck:stop});await assert.rejects(stopped.run({signal:stop.signal}),/abort/i);assert.equal(stopped.calls.length,1);assert.equal(stopped.messages[0].type,'discard_edit_png')
  const alreadyStopped=new AbortController();alreadyStopped.abort();const noWrite=fixture();await assert.rejects(noWrite.run({signal:alreadyStopped.signal}),/abort/i);assert.equal(noWrite.calls.length,0)
  const stopCommit=new AbortController(),committed=fixture({abortOnCommit:stopCommit});assert.equal((await committed.run({signal:stopCommit.signal})).id,'saved-image');assert.equal(committed.messages.length,0)
  const uncertain=fixture({failCommit:true});await assert.rejects(uncertain.run({}),/Unknown storage outcome/);assert.equal(uncertain.calls.filter(c=>c.type==='save_local_edit').length,1);assert.equal(uncertain.messages.length,0)
}finally{unbind()}
console.log('Shared local PNG transport: ordered acknowledgements, operation/workspace, failure, pre-commit discard, post-commit completion and no retry PASS')
