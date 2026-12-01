import assert from 'node:assert/strict'
import { summarizeTiming,decodeTimingLog } from '../scripts/summarize-provider-timing.mjs'
const event=(kind,action,atMs,fields)=>`01:00:00[Spindle] [Swarm Studio ${kind}] ${JSON.stringify({action,atMs,...fields})}`
const job={jobId:'secret-job',attemptId:'attempt-a',slot:'PRIVATE_SLOT',chatId:'PRIVATE_CHAT'}
const stage={attemptId:'attempt-a',stage:'inline_illustration'}
const text=[event('inline','reserved',1000,{...job,attemptId:''}),event('inline','prepare-complete',1100,job),event('timing','metadata-start',1100,stage),event('timing','metadata-ready',1200,stage),event('timing','provider-dispatch',1200,stage),event('timing','provider-dispatch',1300,{attemptId:'attempt-b',stage:'general_generation'}),event('timing','provider-summary',3000,{...stage,imageId:'PRIVATE_IMAGE',outcome:'returned',sinceDispatchMs:1800,firstProgressMs:100,lastProgressToResultMs:1000,lastStep:23,lastTotal:25,progressCount:2,previewCount:1}),event('inline','provider-returned',3000,{...job,imageId:'PRIVATE_IMAGE'}),event('inline','attached',3200,{...job,imageId:'PRIVATE_IMAGE'}),event('timing','provider-dispatch',3300,{attemptId:'attempt-c',stage:'inline_upscale_result',parentImageId:'PRIVATE_IMAGE'}),event('timing','provider-summary',4000,{attemptId:'attempt-c',stage:'inline_upscale_result',parentImageId:'PRIVATE_IMAGE',outcome:'returned',sinceDispatchMs:700}),event('timing','swarm-reported-timing',4100,{attemptId:'attempt-a',source:'swarm',prepSeconds:0.25,generationSeconds:1.25}), '01:00:00[runtime] critical memory pressure','[Swarm Studio timing] {bad'].join('\r\n')
const report=summarizeTiming(decodeTimingLog(Buffer.concat([Buffer.from([255,254]),Buffer.from(text,'utf16le')])));
assert.equal(report.malformed_events,1);assert.equal(report.memory_pressure_count,1);assert.equal(report.runs.length,3)
const [a,b,c]=report.runs;assert.equal(a.preparation_s,.2);assert.equal(a.provider_total_s,1.8);assert.equal(a.result_to_publish_s,.2);assert.equal(a.swarm_generation_s,1.25);assert.equal(a.last_step,'23/25');assert.equal(b.provider_total_s,null);assert.equal(c.parent,'CG 1');assert.equal(c.kind,'upscale');assert.doesNotMatch(JSON.stringify(report),/PRIVATE_|secret-job|attempt-[abc]/)
const old=summarizeTiming('23:59:59[Spindle] [Swarm Studio inline] {"action":"reserved","jobId":"a"}\n00:00:01[Spindle] [Swarm Studio inline] {"action":"provider-returned","jobId":"a","attemptId":"b","imageId":"c"}\n00:00:02[Spindle] [Swarm Studio inline] {"action":"attached","jobId":"a","attemptId":"b","imageId":"c"}')
assert.equal(old.runs[0].reservation_to_result_s,2);assert.equal(old.runs[0].result_to_publish_s,1)
console.log('Provider timing report: interleaving, incomplete runs, derivatives, UTF-16, legacy midnight rollover and identifier redaction: ok')

// Exact shape emitted by merged Lumiverse bfe8e74, with interleaved native
// streams, duplicate log lines, partial/failed requests and an unrelated result.
const native=(traceId,action,atMs,fields={})=>`[image-gen:swarm-timing] ${JSON.stringify({traceId,action,atMs,...fields})}`
const n=(action,at,fields)=>native('PRIVATE_TRACE_A',action,at,fields)
const hostLines=[
 n('host-resolved',1250,{hostElapsedMs:50,transport:'swarm-ws'}),
 native('PRIVATE_TRACE_B','host-resolved',1300,{hostElapsedMs:10,transport:'comfy-proxy'}),
 n('session-start',1250,{providerElapsedMs:0}),n('session-ready',1300,{providerElapsedMs:50}),
 n('socket-open-start',1300,{providerElapsedMs:50}),n('socket-open',1350,{providerElapsedMs:100}),
 n('request-sent',1350,{providerElapsedMs:100}),n('first-progress-frame',1400,{providerElapsedMs:150,overall:.92,current:.1}),
 n('raw-progress-summary',2400,{providerElapsedMs:1150,progressCount:3,previewCount:2,overallRegressions:1,currentRegressions:0,lastOverall:.92,lastCurrent:.9,maxOverall:.92,longestRoundedPlateauMs:250,longestHighWaterPlateauMs:1000,droppedSamples:1,samples:[[150,.92,.1,true],[450,.85,.5,false],[1000,.92,.9,true],[0,0,0,'PRIVATE_PAYLOAD']]}),
 n('image-frame',2100,{providerElapsedMs:850}),n('image-consumed',2150,{providerElapsedMs:900}),
 n('batch-complete-frame',2350,{providerElapsedMs:1100}),n('batch-complete-consumed',2400,{providerElapsedMs:1150}),
 n('socket-cleanup-start',2400,{providerElapsedMs:1150}),n('socket-cleanup-complete',2450,{providerElapsedMs:1200}),
 n('image-fetch-start',2450,{providerElapsedMs:1200}),n('image-fetch-complete',2600,{providerElapsedMs:1350}),
 n('host-provider-returned',2600,{hostElapsedMs:1400}),n('host-persist-start',2600,{hostElapsedMs:1400}),
 n('host-persist-complete',2800,{hostElapsedMs:1600,imageId:'PRIVATE_IMAGE',persisted:true}),
 native('PRIVATE_TRACE_B','host-stream-failed',2850,{hostElapsedMs:1550,aborted:true}),
 n('host-done-posted',2900,{hostElapsedMs:1700,imageId:'PRIVATE_IMAGE'}),
 native('PRIVATE_TRACE_C','host-persist-complete',3001,{hostElapsedMs:99,imageId:'PRIVATE_OTHER_IMAGE',persisted:true}),
 native('PRIVATE_TRACE_C','host-done-posted',3002,{hostElapsedMs:100,imageId:'PRIVATE_OTHER_IMAGE'}),
 native('PRIVATE_TRACE_D','host-persist-complete',3003,{hostElapsedMs:100,persisted:false}),
]
const joined=summarizeTiming([text,...hostLines,hostLines[0]].join('\n'))
assert.equal(joined.native_events,hostLines.length)
assert.equal(joined.native_matched_runs,1);assert.equal(joined.native_unmatched_runs,3)
const nr=joined.runs[0].native
assert.equal(nr.transport,'swarm-ws');assert.equal(nr.host_resolve_s,.05);assert.equal(nr.session_s,.05);assert.equal(nr.socket_open_s,.05)
assert.equal(nr.request_to_first_progress_s,.05);assert.equal(nr.request_to_image_frame_s,.75)
assert.equal(nr.image_frame_to_consumed_s,.05);assert.equal(nr.image_frame_to_batch_complete_s,.25);assert.equal(nr.batch_frame_to_consumed_s,.05)
assert.equal(nr.socket_cleanup_s,.05);assert.equal(nr.image_fetch_s,.15);assert.equal(nr.host_persist_s,.2);assert.equal(nr.host_total_s,1.7);assert.equal(nr.host_done_to_studio_return_s,.1)
assert.equal(nr.raw_overall_regressions,1);assert.equal(nr.raw_last_overall,.92);assert.equal(nr.high_water_plateau_s,1)
assert.deepEqual(nr.samples,[[150,.92,.1,true],[450,.85,.5,false],[1000,.92,.9,true]])
assert.equal(joined.runs[1].native,null);assert.equal(joined.runs[2].native,null)
assert.equal(joined.unmatched_native[0].outcome,'aborted');assert.equal(joined.unmatched_native[0].image_fetch_s,null)
assert.doesNotMatch(JSON.stringify(joined),/PRIVATE_|secret-job|attempt-[abc]/)
const nativeOnly=summarizeTiming(hostLines.join('\n'));assert.equal(nativeOnly.runs.length,0);assert.equal(nativeOnly.native_unmatched_runs,4)
const duplicateImage=native('PRIVATE_TRACE_COLLISION','host-persist-complete',2800,{persisted:true,imageId:'PRIVATE_IMAGE'})
const ambiguous=summarizeTiming([text,...hostLines,duplicateImage].join('\n'));assert.equal(ambiguous.native_matched_runs,0);assert.equal(ambiguous.runs[0].native,null)
const duplicateStudio=event('timing','provider-summary',3000,{attemptId:'attempt-duplicate',outcome:'returned',imageId:'PRIVATE_IMAGE'})
assert.equal(summarizeTiming([text,...hostLines,duplicateStudio].join('\n')).native_matched_runs,0)
const mismatchedPost=native('PRIVATE_TRACE_A','host-done-posted',2901,{imageId:'PRIVATE_OTHER_IMAGE'})
assert.equal(summarizeTiming([text,...hostLines,mismatchedPost].join('\n')).native_matched_runs,0)
console.log('Native timing: exact persisted-image join, isolation, redaction, raw sample validation, partial/failed and ambiguous runs: ok')

// Current request-owned Spindle trace: same attempt, native clocks only. Receipt
// timestamps are intentionally buffered and cannot be treated as provider time.
const st=(attemptId,traceId,nativeAction,atMs,fields={})=>event('timing','native-provider-trace',atMs,{attemptId,traceId,nativeAction,...fields})
const live=[
 event('timing','provider-dispatch',1000,{attemptId:'live-a',stage:'general_generation'}),
 event('timing','provider-dispatch',1010,{attemptId:'live-b',stage:'general_generation'}),
 st('live-a','PRIVATE_STREAM_A','raw-progress-summary',5000,{providerElapsedMs:4000,details:{lastProgressMs:1000,progressCount:60,previewCount:60,overallRegressions:0,secret:'PRIVATE_SECRET'}}),
 st('live-b','PRIVATE_STREAM_B','first-progress-frame',5010,{providerElapsedMs:300}),
 st('live-a','PRIVATE_STREAM_A','image-frame',5010,{providerElapsedMs:1028}),
 st('live-a','PRIVATE_STREAM_A','image-preview-ready',5011,{providerElapsedMs:1029}),
 event('timing','provider-image-preview-dispatch',5012,{attemptId:'live-a'}),
 event('timing','inline-preview-cached',5050,{attemptId:'live-a',reason:'cached'}),
 st('live-a','PRIVATE_STREAM_A','batch-complete-frame',5020,{providerElapsedMs:3341}),
 st('live-a','PRIVATE_STREAM_A','socket-cleanup-start',5020,{providerElapsedMs:3341}),
 st('live-a','PRIVATE_STREAM_A','socket-cleanup-complete',5020,{providerElapsedMs:4343}),
 st('live-a','PRIVATE_STREAM_A','provider-result-ready',5020,{providerElapsedMs:4343}),
 st('live-a','PRIVATE_STREAM_A','host-provider-returned',5020,{hostElapsedMs:4345}),
 st('live-a','PRIVATE_STREAM_A','host-persist-start',5020,{hostElapsedMs:4345}),
 st('live-a','PRIVATE_STREAM_A','host-persist-complete',5020,{hostElapsedMs:4356,details:{persisted:true}}),
 event('timing','provider-summary',5020,{attemptId:'live-a',outcome:'returned',imageId:'PRIVATE_STREAM_IMAGE',nativeLastProgressToSavedMs:3354,lastProgressToResultMs:0}),
 event('timing','manual-result-published',5100,{attemptId:'live-a'}),
].join('\n')
const lr=summarizeTiming(live),la=lr.runs[0],lb=lr.runs[1]
assert.equal(lr.native_stream_runs,2);assert.equal(la.native.source,'stream');assert.equal(la.native.outcome,'returned');assert.equal(la.native_progress_tail_s,3.354);assert.equal(la.native.last_native_progress_to_saved_s,3.354);assert.equal(la.native.last_native_progress_to_image_s,.028);assert.equal(la.native.image_frame_to_batch_complete_s,2.313);assert.equal(la.native.socket_cleanup_s,1.002);assert.equal(la.native.host_persist_s,.011);assert.equal(la.native.host_done_to_studio_return_s,null);assert.equal(la.preview_dispatch_to_cache_s,.038);assert.equal(la.preview_cache_to_publish_s,.05);assert.equal(lb.native.outcome,'partial');assert.equal(lb.native.socket_cleanup_s,null);assert.doesNotMatch(JSON.stringify(lr),/PRIVATE_|live-[ab]/)
const conflict=summarizeTiming(live+'\n'+st('live-b','PRIVATE_STREAM_A','socket-open',5100,{providerElapsedMs:7}));assert.equal(conflict.native_stream_runs,0);assert.equal(conflict.native_stream_ambiguous_runs,2);assert.ok(conflict.runs.every(r=>r.native===null))
console.log('Live native stream report: receipt vs source clock, concurrent attempts, early image cache, partial data, ambiguity and redaction: ok')
