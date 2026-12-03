import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {stripTypeScriptTypes} from 'node:module'
import {JSDOM} from 'jsdom'
import {StudioUpdateNoticeController as Controller,UPDATE_NOTICE} from '../dist/frontend.js'
const dom=new JSDOM('<main id="workspace"><button data-action="open-update-notice">Notes</button></main>',{url:'https://studio.fixture'})
for(const key of ['window','document','HTMLElement'])globalThis[key]=dom.window[key]
dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;this.querySelector('[autofocus]')?.focus()}
const root=document.querySelector('main'),trigger=root.querySelector('button')
let now=0,sequence=0;const timers=new Map();window.setTimeout=(fn,ms)=>{const id=++sequence;timers.set(id,{at:now+ms,fn});return id};window.clearTimeout=id=>timers.delete(id)
const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve()}
const advance=async(ms)=>{now+=ms;for(const [id,row]of [...timers])if(row.at<=now){timers.delete(id);row.fn()}await flush()}
const store=new Map(),writes=[],responses=[],listeners=new Map(),held=[];let writeFailure=false,holdRead=false,drop=false,requestSequence=0
const requestTypes=new Map()
const spindle={userStorage:{async getJson(key,{fallback,userId}){return structuredClone(store.get(userId+':'+key)??fallback)},async setJson(key,value,{userId}){if(writeFailure)throw Error('offline');store.set(userId+':'+key,structuredClone(value));writes.push(userId)}},sendToFrontend(payload,userId){responses.push({payload,userId});if(holdRead&&requestTypes.get(payload.requestId)==='get_studio_update_notice')held.push({payload,userId});else for(const fn of listeners.get(userId)||[])fn(payload)}}
const backend=new Function('spindle','UPDATE_NOTICE',stripTypeScriptTypes(await readFile('src/updates/backend.ts','utf8'),{mode:'transform'})+';return handleStudioUpdateNotice')(spindle,UPDATE_NOTICE)
function context(userId){const logout=new Set();return{host:{capabilities:{'frontend-uuid-v1':1}},uuid:{v4:()=>`fixture-request-${++requestSequence}`},events:{on(name,fn){logout.add(fn);return()=>logout.delete(fn)}},onBackendMessage(fn){let set=listeners.get(userId);if(!set)listeners.set(userId,set=new Set());set.add(fn);return()=>set.delete(fn)},sendToBackend(message){requestTypes.set(message.requestId,message.type);if(drop)return;void backend(message.type,message.requestId,message,userId).catch(error=>{for(const fn of listeners.get(userId)||[])fn({type:'studio_error',requestId:message.requestId,error:error.message})})},logout(){for(const fn of logout)fn()}}}
const visible=()=>document.querySelector('.ss-update-notice-dialog')
const acknowledge=()=>visible().querySelector('.ss-update-notice-ack').click()
const revision=UPDATE_NOTICE.revision
for(const path of ['package.json','spindle.json','package-lock.json'])assert.equal(JSON.parse(await readFile(path,'utf8')).version,UPDATE_NOTICE.version)
assert.equal(JSON.parse(await readFile('package-lock.json','utf8')).packages[''].version,UPDATE_NOTICE.version)
// Accounts that acknowledged 2.0 see the new curated announcement once.
store.set('upgrading:studio-update-notice-v1.json',{lastSeenUpdateNotice:'studio-2.0-release-01'})
const upgrading=context('upgrading');let upgrade=new Controller(upgrading);await upgrade.enter(root);assert.ok(visible());acknowledge();await flush();assert.equal(store.get('upgrading:studio-update-notice-v1.json').lastSeenUpdateNotice,revision);upgrade.destroy();upgrade=new Controller(upgrading);await upgrade.enter(root);assert.equal(visible(),null);upgrade.destroy()
// Server-side scoping, idempotence, old revision rejection and malformed data.
await assert.rejects(()=>backend('ack_studio_update_notice','r',{revision:'old'},'a'),/updated/)
await assert.rejects(()=>backend('get_studio_update_notice','r',{},undefined),/authenticated/)
await Promise.all([backend('ack_studio_update_notice','r1',{revision},'a'),backend('ack_studio_update_notice','r2',{revision},'a')])
assert.equal(writes.filter(id=>id==='a').length,1)
await backend('get_studio_update_notice','r3',{},'b');assert.equal(responses.at(-1).payload.data.lastSeenUpdateNotice,'')
store.set('corrupt:studio-update-notice-v1.json',[]);await assert.rejects(()=>backend('ack_studio_update_notice','r4',{revision},'corrupt'),/read/);assert.deepEqual(store.get('corrupt:studio-update-notice-v1.json'),[])
// No startup requests; Close/Escape are session-only, not acknowledgements.
const ctx=context('b');let c=new Controller(ctx);assert.equal(c.pending.size,0);assert.equal(visible(),null)
await c.enter(root);assert.ok(visible());visible().querySelector('.ss-update-notice-close').click();await c.enter(root);assert.equal(visible(),null);assert.equal(writes.filter(id=>id==='b').length,0)
c.destroy();c=new Controller(ctx);await c.enter(root);assert.ok(visible());visible().dispatchEvent(new dom.window.Event('cancel',{cancelable:true}));assert.equal(visible(),null)
// Got it closes immediately, saves per account and survives a new frontend.
c.open();trigger.focus();acknowledge();assert.equal(visible(),null);await flush();assert.equal(store.get('b:studio-update-notice-v1.json').lastSeenUpdateNotice,revision)
c.destroy();c=new Controller(ctx);await c.enter(root);assert.equal(visible(),null);c.open();assert.ok(visible());c.close();c.destroy()
// Another account/revision is independent. Disabled notices stay manually accessible.
const nextCtx=context('new');c=new Controller(nextCtx);UPDATE_NOTICE.enabled=false;await c.enter(root);assert.equal(visible(),null);c.open();assert.ok(visible());c.close();c.destroy();UPDATE_NOTICE.enabled=true
UPDATE_NOTICE.revision='studio-next-announcement';c=new Controller(ctx);await c.enter(root);assert.ok(visible());c.destroy();UPDATE_NOTICE.revision=revision
// Failed saves cannot trap or prevent workspace use; manual Got it retries.
writeFailure=true;c=new Controller(nextCtx);await c.enter(root);acknowledge();assert.equal(visible(),null);await flush();c.open();assert.match(visible().textContent,/offline/);writeFailure=false;acknowledge();await flush();assert.equal(c.seen,revision);c.destroy()
// Read arriving after ack must not resurrect the unread marker.
holdRead=true;c=new Controller(context('race'));const entering=c.enter(root);await flush();c.open();acknowledge();await flush();holdRead=false;for(const {payload,userId}of held.splice(0))for(const fn of listeners.get(userId)||[])fn(payload);await entering;assert.equal(c.seen,revision);assert.equal(trigger.dataset.updateUnread,'false');c.destroy()
// Leaving during a pending read prevents delayed opening. Timeout is nonblocking.
drop=true;const lateCtx=context('late');c=new Controller(lateCtx);const pending=c.enter(root);c.leave();await advance(6000);await pending;assert.equal(visible(),null);drop=false;c.destroy()
// UUID host incompatibility is reported, never replaced with a local generator.
const missing=context('missing');missing.host.capabilities={};c=new Controller(missing);await c.enter(root);assert.equal(visible(),null);c.open();acknowledge();await flush();c.open();assert.match(visible().textContent,/frontend-uuid-v1/);missing.logout();assert.equal(visible(),null);c.open();assert.equal(visible(),null);c.destroy()
// Feature links use the real configured lesson IDs and do not acknowledge.
let lesson='';c=new Controller(context('links'),id=>{lesson=id});await c.enter(root);visible().querySelector('.ss-update-notice-learn').click();assert.equal(lesson,'settings');assert.equal(visible(),null);c.destroy()
assert.equal(timers.size,0);assert.ok([...listeners.values()].every(set=>set.size===0));dom.window.close()
console.log('Update notice PASS: account isolation, revision guard/idempotence, entry-only display, Close/Escape, acknowledgement/retry, read race, disabled/manual, logout, timeout, host UUID and lesson links')
