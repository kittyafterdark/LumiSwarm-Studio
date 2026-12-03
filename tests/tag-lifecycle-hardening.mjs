import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {stripTypeScriptTypes} from 'node:module'
const source=await readFile('src/backend.ts','utf8')
const packets=await readFile('src/inline/packets.ts','utf8')
const parse=new Function(stripTypeScriptTypes(packets,{mode:'transform'})+';return swarmRequestPackets')()
const packet='<swarm-image request="generate" slot="one">harbor</swarm-image>'
for(const source of ['```xml\n'+packet+'\n```','~~~\n'+packet,'<!--'+packet+'-->','<think>'+packet+'</think>','`'+packet+'`'])assert.equal(parse(source).length,0)
assert.equal(parse(packet+'<pre>'+packet+'</pre>'+packet).length,2)
let chatReads=0,storeReads=0
const start=source.indexOf('async function resolveTaggedTerminalSource('),mid=source.indexOf('\nasync function finalizeTaggedImageJobWithRetry(',start),end=source.indexOf('\ninterface TaggedImageRetryOverrides',mid)
const job={id:'j',chatId:'c',messageId:'inline-stream:g',generationId:'g',fullMatch:packet,status:'ready',imageUrl:'/saved',awaitingSource:true,clientJobId:'a'}
const env={taggedFinalizeRetries:new Map(),TAGGED_FINALIZE_RETRY_DELAYS_MS:[0,250,750,1500,3000,5000,8000,12000,18000,25000],removedTaggedJobs:new Set(),waitTaggedAttachment:async()=>{},
 restoreTaggedTerminalReceipt:async()=>{},loadTaggedImageJobs:async()=>{storeReads++;return[job]},spindle:{chat:{getMessages:async()=>{chatReads++;return[]}}},taggedSavedSourceCandidates:new Map(),settledTaggedSources:new Map(),taggedTerminalSources:new Map(),taggedTerminalCandidates:new Map(),taggedTerminalKey:(u,c,g)=>JSON.stringify([u,c,g]),applyTaggedSourceSettlement:()=>{},asString:x=>String(x??''),finalizeTaggedImageJob:async()=>false,traceTaggedLifecycle:()=>{},recoverCommittedInlineImage:async()=>false,upsertTaggedImageJob:async()=>{},sendTaggedJobState:()=>{}}
const retry=new Function(...Object.keys(env),stripTypeScriptTypes(source.slice(start,end),{mode:'transform'})+';return finalizeTaggedImageJobWithRetry;')(...Object.values(env))
await retry(job,'u')
assert.equal(chatReads,0,'No chat scan without terminal evidence')
assert.ok(storeReads<=2,'Waiting must not repeatedly deserialize the admission ledger')
console.log(`Protected packets PASS; absent-terminal retry: ${chatReads} chat reads, ${storeReads} job-store reads PASS`)
