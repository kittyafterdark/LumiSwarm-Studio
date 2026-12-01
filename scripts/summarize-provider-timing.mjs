// Offline, read-only timing report. Supports UTF-8 and Windows PowerShell UTF-16LE.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function decodeTimingLog(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le')
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return Buffer.from(bytes.subarray(2)).swap16().toString('utf16le')
  return bytes.toString('utf8').replace(/^\uFEFF/, '')
}
const seconds = n => Number.isFinite(n) ? Number((n / 1000).toFixed(3)) : null
const difference = (a,b) => Number.isFinite(a)&&Number.isFinite(b)&&b>=a ? seconds(b-a) : null
// Current hosts deliver request-owned trace events through Spindle. Older host
// console captures can be correlated only by an unambiguous persisted image ID.
// Never join by queue order, timing proximity, or percentage.
const finite = n => typeof n === 'number' && Number.isFinite(n) ? n : null
const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null
const fraction = n => finite(n) !== null && n >= 0 && n <= 1 ? n : null
function nativeSummary(events, studioEnd, source = "host-log") {
  const get = action => events.find(e => e.action === action)
  const provider = action => get(action)?.providerElapsedMs
  const host = action => get(action)?.hostElapsedMs
  const raw = get('raw-progress-summary'), resolved = get('host-resolved')
  const samples = Array.isArray(raw?.samples) ? raw.samples.slice(0, 64).filter(sample =>
    Array.isArray(sample) && sample.length === 4 && finite(sample[0]) !== null && sample[0] >= 0
    && (sample[1] === null || fraction(sample[1]) !== null) && (sample[2] === null || fraction(sample[2]) !== null)
    && typeof sample[3] === 'boolean').map(([ms, overall, current, preview]) => [ms, overall, current, preview]) : []
  const done = get('host-done-posted')
  return {
    source,
    transport: ['swarm-ws','comfy-proxy'].includes(resolved?.transport) ? resolved.transport : null,
    outcome: done ? 'done' : get('host-stream-failed') ? (get('host-stream-failed').aborted === true ? 'aborted' : 'error') : source === 'stream' && ['returned','aborted','error'].includes(studioEnd?.outcome) ? studioEnd.outcome : 'partial',
    host_resolve_s: seconds(host('host-resolved')),
    session_s: difference(provider('session-start'), provider('session-ready')),
    socket_open_s: difference(provider('socket-open-start'), provider('socket-open')),
    request_to_first_progress_s: difference(provider('request-sent'), provider('first-progress-frame')),
    request_to_image_frame_s: difference(provider('request-sent'), provider('image-frame')),
    last_native_progress_to_image_s: difference(raw?.lastProgressMs, provider('image-frame')),
    last_native_progress_to_saved_s: seconds(studioEnd?.nativeLastProgressToSavedMs ?? (() => { const providerTail=difference(raw?.lastProgressMs,provider('provider-result-ready')??provider('image-fetch-complete')); const hostTail=difference(host('host-provider-returned'),host('host-persist-complete')); return get("host-persist-complete")?.persisted!==true||providerTail===null||hostTail===null?null:Math.round((providerTail+hostTail)*1000) })()),
    image_frame_to_consumed_s: difference(provider('image-frame'), provider('image-consumed')),
    image_frame_to_preview_ready_s: difference(provider('image-frame'),provider('image-preview-ready')),
    image_frame_to_batch_complete_s: difference(provider('image-frame'), provider('batch-complete-frame')),
    batch_frame_to_consumed_s: difference(provider('batch-complete-frame'), provider('batch-complete-consumed')),
    socket_cleanup_s: difference(provider('socket-cleanup-start'), provider('socket-cleanup-complete')),
    image_fetch_s: difference(provider('image-fetch-start'), provider('image-fetch-complete')),
    host_persist_s: difference(host('host-persist-start'), host('host-persist-complete')),
    host_total_s: seconds(host('host-done-posted') ?? host('host-stream-failed')),
    // A stream trace's atMs is Studio receipt time, not the host clock.
    host_done_to_studio_return_s: source === 'host-log' ? difference(done?.atMs, studioEnd?.atMs) : null,
    raw_progress_frames: count(raw?.progressCount), raw_preview_frames: count(raw?.previewCount),
    raw_overall_regressions: count(raw?.overallRegressions), raw_current_regressions: count(raw?.currentRegressions),
    raw_last_overall: fraction(raw?.lastOverall), raw_last_current: fraction(raw?.lastCurrent), raw_max_overall: fraction(raw?.maxOverall),
    rounded_plateau_s: seconds(raw?.longestRoundedPlateauMs), high_water_plateau_s: seconds(raw?.longestHighWaterPlateauMs),
    dropped_samples: count(raw?.droppedSamples), sample_fields: ['elapsedMs','overall','current','preview'], samples,
  }
}
export function summarizeTiming(text) {
  const jobs = new Map(), attempts = new Map(), images = new Map(), memory = [], all = []
  const nativeTraces = new Map(), nativeSeen = new Set()
  const streamTraceOwners = new Map(), streamTraces = new Map()
  let nativeParsed = 0, streamParsed = 0, streamMatched = 0, streamAmbiguous = 0
  let day=0, previousClock=-1, ignored=0, parsed=0
  for (const line of text.split(/\r?\n/)) {
    const clock = /^(\d{2}):(\d{2}):(\d{2})/.exec(line.trim())
    let fallback
    if (clock) {
      const t=(Number(clock[1])*3600+Number(clock[2])*60+Number(clock[3]))*1000
      if(previousClock-t>43200000)day+=86400000
      previousClock=t;fallback=day+t
    }
    if(line.includes('critical memory pressure'))memory.push(fallback)
    const nativeMarker = /\[image-gen:swarm-timing\]\s+/.exec(line)
    if (nativeMarker) {
      try {
        const e = JSON.parse(line.slice(nativeMarker.index + nativeMarker[0].length).trim())
        if (!e || typeof e.action !== 'string' || typeof e.traceId !== 'string' || !e.traceId) throw Error()
        const signature = JSON.stringify(e)
        if (!nativeSeen.has(signature)) {
          nativeSeen.add(signature); nativeParsed++
          if (!nativeTraces.has(e.traceId)) nativeTraces.set(e.traceId, [])
          nativeTraces.get(e.traceId).push(e)
        }
      } catch { ignored++ }
      continue
    }
    const marker=/\[Swarm Studio (timing|inline)\]\s+/.exec(line)
    if(!marker)continue
    let e
    try {e=JSON.parse(line.slice(marker.index+marker[0].length).trim());if(!e||typeof e.action!=='string')throw Error()}catch{ignored++;continue}
    parsed++;e.t=Number.isFinite(e.atMs)?e.atMs:fallback;all.push(e)
    // Never include arbitrary log fields in the report. IDs remain internal.
    if(marker[1]==='inline'&&e.jobId){
      if(!jobs.has(e.jobId))jobs.set(e.jobId,{events:[],attemptIds:new Set()})
      const j=jobs.get(e.jobId);j.events.push(e)
      if(e.attemptId)j.attemptIds.add(e.attemptId)
    }
    if(e.attemptId){if(!attempts.has(e.attemptId))attempts.set(e.attemptId,[]);attempts.get(e.attemptId).push(e)}
    if(e.action==='provider-summary'&&e.imageId)images.set(e.imageId,e.attemptId)
    if(e.action==='native-provider-trace' && typeof e.attemptId==='string' && e.attemptId && typeof e.traceId==='string' && e.traceId && typeof e.nativeAction==='string') {
      streamParsed++
      if(!streamTraceOwners.has(e.traceId))streamTraceOwners.set(e.traceId,new Set())
      streamTraceOwners.get(e.traceId).add(e.attemptId)
      if(!streamTraces.has(e.attemptId))streamTraces.set(e.attemptId,new Map())
      const traces=streamTraces.get(e.attemptId)
      if(!traces.has(e.traceId))traces.set(e.traceId,[])
      // Only numeric/boolean trace details are emitted by Studio. Keep the
      // source elapsed clocks separate from the receipt timestamp.
      const details=Object.fromEntries(Object.entries(e.details||{}).filter(([,v])=>typeof v==='boolean'||Number.isFinite(v)))
      traces.get(e.traceId).push({...details,action:e.nativeAction,providerElapsedMs:e.providerElapsedMs,hostElapsedMs:e.hostElapsedMs})
    }
  }
  const rows=[], names=new Map(), jobNames=new Map();let manual=0, inline=0, derivatives=0, other=0
  const times=all.map(e=>e.t).filter(Number.isFinite)
  const mixedClock=all.some(e=>Number.isFinite(e.atMs))&&all.some(e=>!Number.isFinite(e.atMs)&&Number.isFinite(e.t))
  const origin=times.reduce((min,t)=>Math.min(min,t),Infinity)
  const offset=e=>mixedClock?null:difference(origin,e?.t)
  const terminals=all.filter(e=>e.action==='terminal-received')
  for(const [id,j] of jobs){if(!j.events.some(e=>['reserved','prepare-start','provider-returned','bitmap-saved','attached','prepare-complete'].includes(e.action)))continue;jobNames.set(id,`CG ${++inline}`)}
  const attemptToJob=new Map()
  for(const [id,j] of jobs)for(const attempt of j.attemptIds)attemptToJob.set(attempt,id)
  // Alias everything, including provider IDs. No prompt, slot or account identifiers are emitted.
  for(const [id,es] of attempts){
    if(!es.some(e=>['provider-dispatch','provider-summary','metadata-start','manual-prepare-start','provider-returned','prepare-complete','native-provider-trace'].includes(e.action)))continue
    const j=attemptToJob.get(id), stage=es.find(e=>typeof e.stage==='string')?.stage||''
    let label=jobNames.get(j)
    if(label){const siblings=[...names.values()].filter(n=>n===label||n.startsWith(label+' retry '));if(siblings.length)label+=` retry ${siblings.length}`}
    else if(stage.includes('upscale')||stage.includes('background_removed'))label=`Derivative ${++derivatives}`
    else if(es.some(e=>e.action==='manual-prepare-start'))label=`Manual ${++manual}`
    else label=`Other ${++other}`
    names.set(id,label)
  }
  const nativeByImage = new Map(), studioByImage = new Map(), matchedNative = new Set()
  const addIndex = (map, image, id) => { if (!map.has(image)) map.set(image, new Set()); map.get(image).add(id) }
  for (const [id, events] of nativeTraces) {
    const persisted = new Set(events.filter(e => e.action === 'host-persist-complete' && e.persisted === true && typeof e.imageId === 'string' && e.imageId).map(e => e.imageId))
    const posted = new Set(events.filter(e => e.action === 'host-done-posted' && typeof e.imageId === 'string' && e.imageId).map(e => e.imageId))
    if (persisted.size === 1 && (posted.size === 0 || (posted.size === 1 && posted.has([...persisted][0])))) addIndex(nativeByImage, [...persisted][0], id)
  }
  for (const [id, es] of attempts) {
    const resultIds = new Set(es.filter(e => e.action === 'provider-summary' && e.outcome === 'returned' && typeof e.imageId === 'string' && e.imageId).map(e => e.imageId))
    if (resultIds.size === 1) addIndex(studioByImage, [...resultIds][0], id)
  }
  for(const [id,es] of attempts){
    const label=names.get(id);if(!label)continue
    const get=a=>es.find(e=>e.action===a), end=get('provider-summary'), dispatch=get('provider-dispatch'), ready=get('provider-returned'), report=get('swarm-reported-timing'), job=jobs.get(attemptToJob.get(id)), stage=es.find(e=>typeof e.stage==='string')?.stage|| (job?'inline_illustration':'unknown')
    const parent=es.find(e=>e.parentImageId)?.parentImageId
    const derivativeStart=parent&&dispatch?all.filter(e=>e.action==='derivative-prepare-start'&&e.parentImageId===parent&&e.stage===stage&&e.t<=dispatch.t):[]
    const start=get('manual-prepare-start')||job?.events.find(e=>e.action==='reserved'||e.action==='prepare-start')||(derivativeStart.length===1?derivativeStart[0]:undefined)
    const generation=job?.events.find(e=>e.generationId)
    const terminal=generation&&terminals.find(e=>e.generationId===generation.generationId&&e.chatId===generation.chatId)
    const nearEnd=get('provider-near-end')
    const attached=es.find(e=>e.action==='attached'&&(!ready?.imageId||e.imageId===ready.imageId))
    const publication=get('manual-result-published')||attached
    const candidates = nativeByImage.get(end?.imageId)
    const owners = studioByImage.get(end?.imageId)
    const nativeId = candidates?.size === 1 && owners?.size === 1 && owners.has(id) ? [...candidates][0] : undefined
    const streamed = streamTraces.get(id)
    const streamId = streamed?.size===1 ? [...streamed.keys()][0] : undefined
    const streamValid = streamId && streamTraceOwners.get(streamId)?.size===1
    // Stream events are already scoped to the attempt. Prefer that contract.
    // Never merge conflicting traces, even if an old console log has an image ID.
    let native=null
    if(streamed) {
      if(streamValid) {
        native=nativeSummary(streamed.get(streamId),end,'stream');streamMatched++
        if(nativeId===streamId)matchedNative.add(nativeId)
      } else streamAmbiguous++
    } else if(nativeId) { native=nativeSummary(nativeTraces.get(nativeId),end);matchedNative.add(nativeId) }
    const previewDispatch=get('provider-image-preview-dispatch'), previewCached=es.find(e=>e.action==='inline-preview-cached'&&e.reason==='cached')
    rows.push({run:label,kind:stage==='inline_illustration'?'inline draft':stage.includes('upscale')?'upscale':stage.includes('background_removed')?'background removal':stage==='general_generation'?'manual':stage==='unknown'?'unknown':'other',parent:names.get(images.get(parent))||null, status:['returned','aborted','error'].includes(end?.outcome)?end.outcome:(ready?'returned (legacy log)':'incomplete'), start_offset_s:offset(start), dispatch_offset_s:offset(dispatch), first_progress_offset_s:offset(get('provider-first-progress')), near_end_offset_s:offset(nearEnd), result_offset_s:offset(ready||end), terminal_offset_s:offset(terminal), preparation_s:difference(start?.t,dispatch?.t), metadata_s:difference(get('metadata-start')?.t,get('metadata-ready')?.t), dispatch_to_first_event_s:seconds(end?.firstEventMs??get('provider-first-event')?.sinceDispatchMs), dispatch_to_first_progress_s:seconds(end?.firstProgressMs??get('provider-first-progress')?.sinceDispatchMs), provider_total_s:seconds(end?.sinceDispatchMs), reservation_to_result_s:difference(start?.t,(ready||end)?.t), last_progress_to_result_s:seconds(end?.lastProgressToResultMs), max_read_wait_s:seconds(end?.maxReadWaitMs), max_event_gap_s:seconds(end?.maxEventGapMs), max_forward_call_s:seconds(end?.maxForwardMs), last_step:Number.isFinite(end?.lastStep)&&Number.isFinite(end?.lastTotal)&&end.progressCount?`${end.lastStep}/${end.lastTotal}`:null, progress_updates:count(end?.progressCount), preview_events:count(end?.previewCount), swarm_prep_s:report?.source==='swarm'&&Number.isFinite(report.prepSeconds)?report.prepSeconds:null, swarm_generation_s:report?.source==='swarm'&&Number.isFinite(report.generationSeconds)?report.generationSeconds:null, result_to_publish_s:difference((ready||end)?.t,publication?.t), native, native_progress_tail_s:seconds(end?.nativeLastProgressToSavedMs), preview_dispatch_to_cache_s:difference(previewDispatch?.t,previewCached?.t), preview_cache_to_publish_s:difference(previewCached?.t,publication?.t)})
  }
  const reservationsWithoutAttempt=[...jobs].filter(([id,j])=>jobNames.has(id)&&!rows.some(r=>r.run===jobNames.get(id))&&j.events.some(e=>e.action==='reserved')).length
  rows.sort((a,b)=>(a.start_offset_s??a.dispatch_offset_s??a.result_offset_s??Infinity)-(b.start_offset_s??b.dispatch_offset_s??b.result_offset_s??Infinity))
  // Native-only logs are useful too, but never mislabel unmatched runs as Studio
  // attempts. Aborts and unpersisted results have no exact join key in this API.
  const unmatched = [...nativeTraces].filter(([id]) => !matchedNative.has(id))
    .map(([, events], i) => ({ run: `Native ${i + 1}`, ...nativeSummary(events) }))
  return {parsed_events:parsed, native_events:nativeParsed, native_stream_events:streamParsed, native_stream_runs:streamMatched, native_stream_ambiguous_runs:streamAmbiguous, native_matched_runs:matchedNative.size, native_unmatched_runs:unmatched.length,
    malformed_events:ignored, mixed_clock:mixedClock, memory_pressure_count:memory.length, reservations_without_reported_attempt:reservationsWithoutAttempt, runs:rows, unmatched_native:unmatched}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const paths=process.argv.slice(2)
  if(!paths.length){console.error('Usage: bun scripts/summarize-provider-timing.mjs <studio-trace.txt> [lumiverse-host.log]');process.exitCode=2}
  else {try {const result=summarizeTiming(paths.map(path=>decodeTimingLog(readFileSync(path))).join('\n'));console.log(JSON.stringify(result,null,2));if(!result.parsed_events&&!result.native_events)console.error('No Studio or native Swarm timing events found. Confirm both captures and the diagnostic build.')}catch(e){console.error(`Unable to read timing log: ${e.message}`);process.exitCode=1}}
}
