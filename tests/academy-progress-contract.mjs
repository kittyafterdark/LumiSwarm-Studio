// Virtual-time protocol regression: production controller, account-scoped mock transport.
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import assert from 'node:assert/strict';
let now=0,sequence=0,requestSequence=0;const timers=new Map();
const schedule=(fn,delay)=>{const id=++sequence;timers.set(id,{fn,at:now+delay});return id};
async function advance(ms){const end=now+ms;for(;;){await flush();const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();}now=end;await flush();}
async function flush(){for(let i=0;i<20;i++)await Promise.resolve();}
const doc={addEventListener(){},removeEventListener(){},querySelectorAll:()=>[],documentElement:{dataset:{}}};
const context=vm.createContext({console,AbortController,Error,Map,Set,Promise,document:doc,window:{setTimeout:schedule,clearTimeout:id=>timers.delete(id),addEventListener(){},removeEventListener(){}},storedStudioAppearance:()=>({}),cloneStudioAppearance:v=>v,createRequestId:()=>`fixture-request-${++requestSequence}`});
const source=(await readFile('src/academy/catalog.ts','utf8'))+'\n'+(await readFile('src/academy/controller.ts','utf8'))+'\nglobalThis.Controller=StudioAcademyController';vm.runInContext(stripTypeScriptTypes(source,{mode:'transform'}),context);
let listener,prefs={dismissed:false,completed:[]},mode='normal',requests=[];
const ctx={onBackendMessage(fn){listener=fn;return()=>{}},events:{on(){return()=>{}}},sendToBackend(m){requests.push(m);if(mode==='lost-request'&&m.type==='set_academy_preferences'){mode='normal';return;}if(m.type==='set_academy_preferences')prefs={dismissed:m.dismissed??prefs.dismissed,completed:[...new Set([...prefs.completed,...(m.completedLesson?[m.completedLesson]:[])])]};if(mode==='lost-ack'&&m.type==='set_academy_preferences'){mode='normal';return;}const data=structuredClone(prefs);schedule(()=>listener({type:'academy_result',requestId:m.requestId,data}),mode==='slow'?6500:0)}};
mode='slow';const academy=new context.Controller(ctx);await advance(6500);assert.equal(academy.preferencesConfirmed,true);assert.equal(requests.length,1,'slow initial read is not a disconnected first attempt');
const saving=academy.updatePreferences({completedLesson:'settings'});await advance(6500);await saving;assert.equal(academy.statusError,false);assert(academy.prefs.completed.includes('settings'));assert.equal(requests.filter(m=>m.type==='set_academy_preferences').length,1,'slow completion is saved once');
mode='lost-ack';let pending=academy.updatePreferences({completedLesson:'styles'});await advance(12000);await pending;assert.equal(academy.statusError,false);assert(academy.prefs.completed.includes('styles'));assert.equal(requests.filter(m=>m.completedLesson==='styles').length,1,'lost ack is reconciled without replay');
mode='lost-request';pending=academy.updatePreferences({completedLesson:'cast'});await advance(12000);await pending;assert.equal(academy.statusError,false);assert(academy.prefs.completed.includes('cast'));assert.equal(requests.filter(m=>m.completedLesson==='cast').length,2,'absent idempotent completion is safely retried after read');
mode='normal';pending=academy.loadPreferences();await advance(0);await pending;assert.equal(academy.prefs.completed.length,3);academy.destroy();assert.equal(timers.size,0);console.log('Academy progress PASS: slow startup/save, lost ack, lost request, readback and teardown');

