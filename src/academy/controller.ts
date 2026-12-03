// The installed frontend never evaluates the lesson documents in its own realm.
// They run in a public Spindle sandbox frame, with only a narrow completion bridge.
let activeAcademy:StudioAcademyController|null=null
function academyGuideMarkup(id:AcademyLessonId):string{
  return activeAcademy?`<button type="button" class="ss-academy-guide" data-academy-guide="${id}" aria-label="Guide: ${ACADEMY_LESSONS.find(x=>x.id===id)!.title}" title="Open guided lesson" ${activeAcademy.guidesHidden?"hidden":""}>${ACADEMY_ICON}<span>Guide</span></button>`:""
}
function academyWorkspaceHeading(id:AcademyLessonId,title:string,subtitle:string,icon:string):string{
  return `<div class="ss-academy-workspace-head"><span class="ss-academy-mark" aria-hidden="true">${icon}</span><div class="ss-academy-workspace-copy"><div class="ss-academy-title-row"><h1>${widgetEscape(title)}</h1>${academyGuideMarkup(id)}</div><p>${widgetEscape(subtitle)}</p></div></div>`
}

const ACADEMY_COURSES: {title:string;description:string;ids:AcademyLessonId[]}[]=[
  {title:"Start exploring",description:"Get comfortable with the Studio and its creative foundations.",ids:["overview","menus","styles","visuals"]},
  {title:"Bring a story to life",description:"Build a cast, dress a stage and see them in motion.",ids:["cast","expressions","backgrounds","theater"]},
  {title:"In the workshop",description:"Shape your world, refine artwork and organize your collection.",ids:["lore","edit","finalize","library"]},
  {title:"Behind the scenes",description:"Master production, shortcuts and the controls that shape your experience.",ids:["widgets","genesis","settings","theater-controls"]},
]
class AcademyResponseTimeout extends Error {}
type AcademyFrame=import("lumiverse-spindle-types").SpindleSandboxFrameHandle
class StudioAcademyController{
  private prefs:AcademyPreferences={dismissed:false,completed:[]}
  private loaded=false
  private preferencesConfirmed=false
  private documents=new Map<"studio"|"theater",string>()
  private disposed=false
  private accountEnded=false
  private pending=new Map<string,{resolve:(value:any)=>void;reject:(error:Error)=>void;timer:number}>()
  private off:()=>void
  private offLogout:()=>void=()=>{}
  private dialog:HTMLDialogElement|null=null
  private body:HTMLElement|null=null
  private frame:AcademyFrame|null=null
  private offFrame:()=>void=()=>{}
  private abort:AbortController|null=null
  private previousFocus:HTMLElement|null=null
  private preferenceLoad:Promise<void>|null=null
  private preferenceReadAbort:AbortController|null=null
  private preferenceBusy=false
  private selected:AcademyLessonId|null=null
  private course:typeof ACADEMY_COURSES[number]|null=null
  private catalogOrigin=false
  private catalogScroll=0
  private completion:AcademyLessonId|null=null
  private unsavedCompletions=new Set<AcademyLessonId>()
  private status=""
  private statusError=false
  private appearance=storedStudioAppearance()
  setAppearance(appearance:StudioAppearance){this.appearance=cloneStudioAppearance(appearance);if(this.dialog)applyAppearanceVariables(this.dialog,this.appearance)}
  get guidesHidden(){return !this.loaded||this.prefs.dismissed||this.disposed||this.accountEnded}
  constructor(private readonly ctx:FrontendContext){
    this.off=ctx.onBackendMessage((p:any)=>{
      if(p?.type!=="academy_result"&&p?.type!=="studio_error")return
      const request=this.pending.get(String(p.requestId||""));if(!request)return
      if(p.type==="studio_error")request.reject(new Error(String(p.error||p.message||"Academy request failed.")))
      else request.resolve(p.data)
    })
    try{const off=ctx.events?.on?.("USER_LOGGED_OUT",()=>{this.accountEnded=true;this.close();this.cancelPending();this.documents.clear();this.loaded=false;this.preferencesConfirmed=false;this.prefs={dismissed:false,completed:[]};this.unsavedCompletions.clear();this.syncGuides()});if(typeof off==="function")this.offLogout=off}catch{}
    document.addEventListener("click",this.guideClick,true)
    window.addEventListener("keydown",this.keyDown,true)
    // A single tiny account preference read, no lesson bytes or renderer work.
    void this.loadPreferences()
  }
  private request(type:string,fields:Record<string,unknown>={},signal?:AbortSignal,timeoutMs=12000):Promise<any>{
    return new Promise((resolve,reject)=>{
      if(this.disposed||this.accountEnded||signal?.aborted){reject(new Error("Academy closed."));return}
      const requestId=createRequestId()
      const cleanup=()=>{const row=this.pending.get(requestId);if(row)window.clearTimeout(row.timer);this.pending.delete(requestId);signal?.removeEventListener("abort",stop)}
      const stop=()=>{cleanup();reject(new Error("Academy request canceled."))}
      const timer=window.setTimeout(()=>{cleanup();reject(new AcademyResponseTimeout("Academy did not receive a response."))},timeoutMs)
      this.pending.set(requestId,{resolve:value=>{cleanup();resolve(value)},reject:error=>{cleanup();reject(error)},timer})
      signal?.addEventListener("abort",stop,{once:true})
      try{this.ctx.sendToBackend({type,requestId,...fields})}catch(error){cleanup();reject(error instanceof Error?error:new Error(String(error)))}
    })
  }
  // Only read-only requests are retried automatically. Each attempt gets a
  // fresh correlation ID so a late response cannot complete the new attempt.
  private async readRequest(type:"get_academy_preferences"|"academy_document_chunk",fields:Record<string,unknown>={},signal?:AbortSignal,onRetry?:()=>void):Promise<any>{
    try{return await this.request(type,fields,signal,12000)}catch(error){
      if(!(error instanceof AcademyResponseTimeout)||signal?.aborted||this.disposed||this.accountEnded)throw error
      onRetry?.()
      return this.request(type,fields,signal)
    }
  }
  private cancelPending(){for(const row of [...this.pending.values()])row.reject(new Error("Academy closed."))}
  private syncGuides(){
    document.documentElement.dataset.ssAcademyGuides=this.guidesHidden?"hidden":"shown"
    const update=(root:ParentNode)=>root.querySelectorAll<HTMLButtonElement>(".ss-academy-guide").forEach(b=>{b.hidden=this.guidesHidden})
    update(document)
    for(const host of document.querySelectorAll(".ss-story-theater-dialog > div"))if(host.shadowRoot)update(host.shadowRoot)
  }
  private loadPreferences():Promise<void>{
    if(this.preferenceLoad)return this.preferenceLoad
    if(this.preferenceBusy)return Promise.resolve()
    const controller=new AbortController();this.preferenceReadAbort=controller
    this.preferenceLoad=this.readRequest("get_academy_preferences",{},controller.signal).then(value=>{
      if(this.disposed||this.accountEnded||controller.signal.aborted)return
      this.prefs=cleanAcademyPreferences(value);for(const id of this.prefs.completed)this.unsavedCompletions.delete(id);this.loaded=true;this.preferencesConfirmed=true;if(!this.preferenceBusy&&!this.abort){this.status="";this.statusError=false}this.syncGuides();if(this.dialog&&!this.frame&&!this.abort&&!this.preferenceBusy)this.renderLanding()
    }).catch(error=>{
      if(this.disposed||this.accountEnded||controller.signal.aborted)return
      if(!this.preferenceBusy&&!this.abort){this.status=error instanceof AcademyResponseTimeout?"Guide progress could not be loaded. You can still practice, or retry preferences.":String(error.message||error);this.statusError=true}
      // A failed read must not persist defaults or hide access to the Academy.
      this.loaded=true;this.syncGuides();if(this.dialog&&!this.frame&&!this.abort&&!this.preferenceBusy)this.renderLanding()
    }).finally(()=>{if(this.preferenceReadAbort===controller){this.preferenceReadAbort=null;this.preferenceLoad=null}})
    return this.preferenceLoad
  }
  private async updatePreferences(patch:Record<string,unknown>){
    if(this.preferenceBusy||this.disposed||this.accountEnded)return
    if(academyLessonId(patch.completedLesson))this.unsavedCompletions.add(patch.completedLesson)
    this.preferenceBusy=true;this.status="Saving guide preferences…";this.statusError=false;if(this.dialog&&!this.frame&&!this.abort)this.renderLanding();else this.renderStatus()
    try{
      // The worker merges patches under the account lock. A startup read
      // is not a prerequisite for a completion write; ignore its stale reply.
      this.preferenceReadAbort?.abort();this.preferenceReadAbort=null;this.preferenceLoad=null
      if(this.disposed||this.accountEnded)return
      this.status="Saving guide preferences…";this.statusError=false;this.renderStatus()
      // A missing acknowledgement is not proof of failure. Read the saved
      // account state instead of automatically replaying a mutation.
      let value:unknown
      try{value=await this.request("set_academy_preferences",patch,undefined,12000)}catch(error){
        if(!(error instanceof AcademyResponseTimeout)||this.disposed||this.accountEnded)throw error
        this.status="Checking saved guide progress…";this.renderStatus()
        const confirmed=cleanAcademyPreferences(await this.readRequest("get_academy_preferences"))
        if(this.disposed||this.accountEnded)return
        this.prefs=confirmed;for(const id of confirmed.completed)this.unsavedCompletions.delete(id);this.loaded=true;this.preferencesConfirmed=true;this.syncGuides()
        if(academyLessonId(patch.completedLesson)&&!confirmed.completed.includes(patch.completedLesson)){
          // Completion is an idempotent set-add under the account lock.
          value=await this.request("set_academy_preferences",{completedLesson:patch.completedLesson});
        }else if((typeof patch.dismissed==="boolean"&&confirmed.dismissed!==patch.dismissed)||(academyLessonId(patch.completedLesson)&&!confirmed.completed.includes(patch.completedLesson)))throw new Error("The preference change could not be confirmed. Retry saving.")
        value=value??confirmed
      }
      if(this.disposed||this.accountEnded)return
      this.prefs=cleanAcademyPreferences(value);for(const id of this.prefs.completed)this.unsavedCompletions.delete(id);this.loaded=true;this.preferencesConfirmed=true;this.syncGuides();this.status="Guide preferences saved."
    }catch(error){this.status=error instanceof AcademyResponseTimeout?"Could not confirm saved guide progress. Retry when the connection is ready.":String((error as Error).message||error);this.statusError=true}
    finally{this.preferenceBusy=false;if(this.dialog&&!this.frame&&!this.abort)this.renderLanding();else this.renderStatus()}
  }
  private keyDown=(event:KeyboardEvent)=>{if(this.dialog?.open&&event.key==="Escape"){event.preventDefault();event.stopImmediatePropagation();this.close()}}
  private guideClick=(event:MouseEvent)=>{
    const button=event.composedPath().find(node=>node instanceof HTMLButtonElement&&(node.hasAttribute("data-academy-guide")||node.hasAttribute("data-academy-open"))) as HTMLButtonElement|undefined
    if(!button||button.disabled||button.hidden)return
    if(!event.composedPath().some(node=>node instanceof HTMLElement&&node.matches(".ss-shell,.ss-launcher,.ss-story-theater-dialog")))return
    const id=button.dataset.academyGuide||button.dataset.academyOpen
    if(id!=="all"&&!academyLessonId(id))return
    event.preventDefault();event.stopImmediatePropagation();this.open(id==="all"?null:id)
  }
  open(lesson:AcademyLessonId|null=null){
    if(this.disposed||this.accountEnded)return
    this.course=null;this.catalogOrigin=lesson===null;this.catalogScroll=0;this.completion=null
    if(this.dialog){this.stopLesson();this.selected=lesson;this.renderLanding();return}
    this.previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null
    const d=document.createElement("dialog");d.className="ss-academy-dialog";d.setAttribute("aria-label","Studio Academy")
    d.innerHTML=`<header class="ss-academy-shell-header"><div><strong>Studio Academy</strong><small>Practice only · no live assets or GPU</small></div><button type="button" data-academy-home hidden>All lessons</button><button type="button" data-academy-close aria-label="Close Academy">Close</button></header><main class="ss-academy-shell-body"></main>`
    applyAppearanceVariables(d,this.appearance)
    this.dialog=d;this.body=d.querySelector("main")!;this.selected=lesson;this.status="";this.statusError=false
    d.addEventListener("cancel",e=>{e.preventDefault();this.close()});d.addEventListener("close",()=>this.close())
    d.querySelector("[data-academy-close]")!.addEventListener("click",()=>this.close())
    d.querySelector("[data-academy-home]")!.addEventListener("click",()=>this.returnToCatalog())
    document.documentElement.append(d)
    try{d.showModal()}catch(error){this.close();reportStudioError("Academy",error);return}
    this.renderLanding();if(!this.preferencesConfirmed&&!this.preferenceBusy)void this.loadPreferences()
  }
  private renderStatus(){
    const node=this.dialog?.querySelector<HTMLElement>(".ss-academy-status")
    if(node&&!this.completion){node.textContent=this.status;node.dataset.error=String(this.statusError);node.hidden=!this.status}
    const note=this.dialog?.querySelector<HTMLElement>(".ss-academy-shell-header small")
    if(note)note.textContent=this.frame&&this.statusError?this.status:this.course&&this.selected?`${this.course.title} · Lesson ${this.course.ids.indexOf(this.selected)+1} of ${this.course.ids.length} · Practice only`:"Practice only · no live assets or GPU"
  }
  private returnToCatalog(){
    const lesson=this.selected
    this.stopLesson();this.course=null;this.completion=null;this.selected=null;this.catalogOrigin=true;this.renderLanding()
    if(this.body){this.body.scrollTop=this.catalogScroll;const card=lesson?this.body.querySelector<HTMLButtonElement>(`[data-lesson="${lesson}"]`):null;card?.focus({preventScroll:true});card?.scrollIntoView({block:"nearest"})}
  }
  private renderCompletion(){
    if(!this.body||!this.dialog||!this.completion)return
    const id=this.completion,lesson=ACADEMY_LESSONS.find(x=>x.id===id)!,saved=this.prefs.completed.includes(id)
    const course=this.course,position=course?course.ids.indexOf(id)+1:0,next=course?.ids[position],finished=!!course&&!next&&saved
    this.dialog.querySelector<HTMLButtonElement>("[data-academy-home]")!.hidden=true
    const root=element("section","ss-academy-completion")
    const mascot=document.createElement("img");mascot.className="ss-academy-mascot";mascot.src=ACADEMY_MASCOT;mascot.alt="Gabi celebrates your finished workshop";root.append(mascot)
    const heading=element("h2","",finished?"Course complete!":"Lesson complete!");heading.tabIndex=-1
    root.append(element("span","ss-academy-kicker",course?`${course.title} · Lesson ${position} of ${course.ids.length}`:"Studio Academy · Workshop finished"),heading,element("h3","",finished?course!.title:lesson.title),element("p","",finished?"You made it through every workshop in this course. Take your new skills back into Studio!":next?"Your next workshop is ready when you are.":"Take what you learned back into Studio, or explore another workshop whenever you like."))
    const recap=element("section","ss-academy-recap");recap.append(element("strong","","Take it into Studio"),element("p","",lesson.description));root.append(recap)
    if(next){const upcoming=ACADEMY_LESSONS.find(x=>x.id===next)!;const preview=element("section","ss-academy-recap");preview.append(element("span","ss-academy-kicker","Up next"),element("strong","",upcoming.title),element("p","",upcoming.description));root.append(preview)}
    if(course){const route=element("ol","ss-academy-course-route");for(const [i,lessonId] of course.ids.entries()){const row=element("li","",ACADEMY_LESSONS.find(x=>x.id===lessonId)!.title);row.dataset.state=i<position-1||(i===position-1&&saved)?"done":i===position-1?"current":"pending";row.prepend(element("span","ss-academy-course-step",row.dataset.state==="done"?"✓":String(i+1)));route.append(row)}root.append(route)}
    const meter=element("div","ss-academy-progress")
    meter.append(element("strong","",`${this.prefs.completed.length} of ${ACADEMY_LESSONS.length} lessons completed`))
    const progress=document.createElement("progress");progress.max=ACADEMY_LESSONS.length;progress.value=this.prefs.completed.length;progress.setAttribute("aria-label","Lessons completed");meter.append(progress);root.append(meter)
    const note=element("p","ss-academy-status",saved?"Your completion is saved. Replay anytime.":this.preferenceBusy?"Saving your completion… You can return while this finishes.":this.statusError?this.status:"Completion has not been saved yet.")
    note.dataset.error=String(!saved&&this.statusError);note.setAttribute("role","status");root.append(note)
    const actions=element("div","ss-academy-completion-actions")
    if(!saved&&!this.preferenceBusy){const retry=element("button","academy-button primary","Retry saving completion");retry.type="button";retry.addEventListener("click",()=>void this.updatePreferences({completedLesson:id}));actions.append(retry)}
    if(next&&saved){const advance=element("button","academy-button primary","Next lesson");advance.type="button";advance.disabled=this.preferenceBusy;advance.addEventListener("click",()=>void this.start(next));actions.append(advance)}
    const back=element("button",`academy-button${saved&&!next?" primary":""}`,this.catalogOrigin?"Back to all lessons":"Return to workspace");back.type="button";back.addEventListener("click",()=>this.catalogOrigin?this.returnToCatalog():this.close());actions.append(back)
    if(!this.catalogOrigin){const all=element("button","academy-button","Explore all lessons");all.type="button";all.disabled=this.preferenceBusy;all.addEventListener("click",()=>this.returnToCatalog());actions.append(all)}
    root.append(actions);if(this.body.querySelector(".ss-academy-completion"))root.style.animation="none";const restoreFocus=this.body.contains(document.activeElement);this.body.replaceChildren(root);this.body.scrollTop=0
    if(restoreFocus)(actions.querySelector<HTMLButtonElement>("button:not(:disabled)")||heading).focus({preventScroll:true})
  }
  private renderLanding(){
    if(!this.body||!this.dialog)return
    if(this.completion){this.renderCompletion();return}
    this.dialog.querySelector<HTMLButtonElement>("[data-academy-home]")!.hidden=this.selected===null
    const selected=ACADEMY_LESSONS.find(x=>x.id===this.selected)
    const root=element("div",`ss-academy-intro${selected?" ss-academy-detail":" ss-academy-catalog"}`)
    const hero=element("div","ss-academy-hero")
    const heroCopy=element("div","ss-academy-hero-copy")
    heroCopy.append(element("span","ss-academy-kicker",selected?"Guided workshop":"Your creative curriculum"))
    const gabi=document.createElement("img");gabi.className="ss-academy-mascot";gabi.src=ACADEMY_MASCOT;gabi.alt="Gabi, your Academy guide";gabi.decoding="async"
    hero.append(heroCopy,gabi)
    const heading=element("h2","",selected?.title||"Make something wonderful.")
    heroCopy.append(heading,element("p","",selected?.description||"Meet Gabi, your guide to LumiSwarm. Take the grand tour or choose a little workshop. All practice happens in an isolated demo."));root.append(hero)
    if(selected){
      const launch=element("section","ss-academy-launch")
      const copy=element("div","ss-academy-launch-copy")
      const eyebrow=element("span","ss-academy-kicker",this.course?`${this.course.title} · Lesson ${this.course.ids.indexOf(selected.id)+1} of ${this.course.ids.length}`:this.prefs.completed.includes(selected.id)?"Completed · replay anytime":"Ready to practice")
      copy.append(eyebrow,element("strong","","Your practice workspace"),element("p","","Follow Gabi through a guided demonstration. Your real artwork and account data stay untouched."))
      const meta=element("div","ss-academy-launch-meta");meta.append(element("span","","Isolated demo"),element("span","","No GPU needed"));copy.append(meta)
      const start=element("button","academy-button primary","Start guided lesson");start.type="button";start.disabled=this.preferenceBusy;start.addEventListener("click",()=>void this.start(selected.id));start.append(element("span","ss-academy-action-arrow","→"));start.setAttribute("aria-label","Start guided lesson");launch.append(copy,start);root.append(launch)
    }else{
      const progressBox=element("div","ss-academy-progress")
      const progressLabel=element("div","ss-academy-progress-label")
      progressLabel.append(element("strong","","Your progress"),element("small","",`${this.prefs.completed.length}/${ACADEMY_LESSONS.length} lessons completed`))
      const progress=document.createElement("progress");progress.max=ACADEMY_LESSONS.length;progress.value=this.prefs.completed.length;progress.setAttribute("aria-label","Lessons completed")
      progressBox.append(progressLabel,progress);heroCopy.append(progressBox)
      for(const [index,group] of ACADEMY_COURSES.entries()){
        const section=element("section","ss-academy-section")
        const sectionHeader=element("div","ss-academy-section-heading")
        sectionHeader.append(element("span","ss-academy-section-number",`0${index+1}`))
        const copy=element("div","ss-academy-section-copy");copy.append(element("h3","",group.title),element("p","",group.description));sectionHeader.append(copy)
        const take=element("button","academy-button ss-academy-take-course","Take course");take.type="button";take.dataset.course=String(index);take.setAttribute("aria-label",`Take course: ${group.title}`);take.disabled=this.preferenceBusy;take.addEventListener("click",()=>{this.catalogScroll=this.body?.scrollTop||0;this.catalogOrigin=true;this.course=group;void this.start(group.ids[0])});sectionHeader.append(take)
        const grid=element("div","ss-academy-lesson-grid")
        for(const id of group.ids){
          const lesson=ACADEMY_LESSONS.find(x=>x.id===id)!
          const completed=this.prefs.completed.includes(id)
          const card=element("button","academy-button academy-lesson-card");card.type="button";card.dataset.lesson=id;card.dataset.completed=String(completed)
          const mark=element("span","ss-academy-lesson-mark");mark.setAttribute("aria-hidden","true");mark.innerHTML=completed?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>':ACADEMY_ICON
          const title=element("strong","ss-academy-lesson-title",lesson.title)
          const description=element("span","ss-academy-lesson-description",lesson.description)
          const footer=element("span","ss-academy-lesson-footer");footer.append(element("span","",completed?"Completed · Replay":this.unsavedCompletions.has(id)?"Completion not yet confirmed":"Open lesson"),element("span","ss-academy-lesson-arrow","→"))
          card.append(mark,title,description,footer)
          card.addEventListener("click",()=>{this.catalogScroll=this.body?.scrollTop||0;this.catalogOrigin=true;this.selected=lesson.id;this.renderLanding();this.body?.querySelector<HTMLButtonElement>(".primary")?.focus({preventScroll:true})});grid.append(card)
        }
        section.append(sectionHeader,grid);root.append(section)
      }
    }
    const actions=element("div","ss-academy-intro-actions")
    const dismiss=element("button","academy-button",this.prefs.dismissed?"Restore contextual guides":"Dismiss contextual guides");dismiss.type="button";dismiss.disabled=this.preferenceBusy||!this.loaded;dismiss.addEventListener("click",()=>void this.updatePreferences({dismissed:!this.prefs.dismissed}));actions.append(dismiss)
    if(this.loaded&&!this.preferencesConfirmed&&!this.preferenceBusy){const retry=element("button","academy-button","Retry preferences");retry.type="button";retry.addEventListener("click",()=>void this.loadPreferences());actions.append(retry)}
    const preferences=element("div","ss-academy-preferences")
    const preferencesCopy=element("div","ss-academy-preferences-copy");preferencesCopy.append(element("strong","","Contextual guides"),element("small","","Dismissal only hides the little Guide pills. You can always open Academy from the launcher or Studio settings."));preferences.append(preferencesCopy,actions);root.append(preferences)
    if(this.unsavedCompletions.size){
      const unsaved=element("section","ss-academy-preferences")
      const copy=element("div","ss-academy-preferences-copy");copy.append(element("strong","","Unsaved lesson progress"),element("small","","Finished lessons are only checked off after the account save is confirmed. You can retry without repeating a lesson."));unsaved.append(copy)
      const retryActions=element("div","ss-academy-intro-actions")
      for(const id of this.unsavedCompletions){const retry=element("button","academy-button",`Retry completion: ${ACADEMY_LESSONS.find(x=>x.id===id)!.title}`);retry.type="button";retry.disabled=this.preferenceBusy;retry.addEventListener("click",()=>void this.updatePreferences({completedLesson:id}));retryActions.append(retry)}
      unsaved.append(retryActions);root.append(unsaved)
    }
    const status=element("div","ss-academy-status");status.setAttribute("role","status");root.append(status);this.body.replaceChildren(root);this.renderStatus()
  }
  private async loadDocument(kind:"studio"|"theater",signal:AbortSignal,progress:(n:number,phase:string)=>void):Promise<string>{
    signal.throwIfAborted()
    const cached=this.documents.get(kind)
    if(cached){progress(1,"Using practice assets already loaded in this session.");return cached}
    const chunks:string[]=[];let offset=0,total=0
    do{
      signal.throwIfAborted()
      let value: any
      try{value=await this.readRequest("academy_document_chunk",{document:kind,offset},signal,()=>progress(total?offset/total:0,"Still preparing this part · reconnecting…"))}catch(error){
        if(error instanceof AcademyResponseTimeout)throw new Error(`Practice download interrupted at ${total?Math.floor(offset/total*100):0}%. Start the lesson again when the connection is ready.`)
        throw error
      }
      if(value?.document!==kind||value.offset!==offset||!Number.isSafeInteger(value.total)||value.total<1||value.total>8_000_000||(total&&value.total!==total)||typeof value.chunk!=="string"||value.chunk.length!==Math.min(96*1024,value.total-offset)||!/^[A-Za-z0-9+/=]+$/.test(value.chunk))throw new Error("Incomplete or invalid Academy document.")
      total=value.total;chunks.push(value.chunk);offset+=value.chunk.length;progress(offset/total,`Receiving practice assets · ${Math.floor(offset/total*100)}%`)
    }while(offset<total)
    signal.throwIfAborted()
    progress(1,"Unpacking the practice workspace…")
    const binary=atob(chunks.join(""));const bytes=Uint8Array.from(binary,ch=>ch.charCodeAt(0))
    if(typeof DecompressionStream!=="function")throw new Error("This browser cannot unpack the Academy practice document.")
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();const decoder=new TextDecoder();let html="",size=0
    try{while(true){signal.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>12_000_000)throw new Error("Academy practice document exceeds its size limit.");html+=decoder.decode(part.value,{stream:true})}html+=decoder.decode()}finally{await reader.cancel().catch(()=>{})}
    signal.throwIfAborted()
    if(this.disposed||this.accountEnded)throw new Error("Academy closed.")
    // Two immutable, demo-only documents at most; each is size-validated.
    // Frames are never reused, and caches are cleared on logout/teardown.
    this.documents.set(kind,html)
    return html
  }
  private async start(id:AcademyLessonId){
    if(!this.body||!this.dialog||this.abort||this.frame)return
    const lesson=ACADEMY_LESSONS.find(x=>x.id===id)!
    const controller=new AbortController();this.abort=controller;this.selected=id;this.completion=null;this.status="";this.statusError=false
    const loading=element("div","ss-academy-loading")
    const panel=element("section","ss-academy-loading-panel"),mascot=document.createElement("img");mascot.className="ss-academy-mascot";mascot.src=ACADEMY_LOADING_MASCOT;mascot.alt="";mascot.decoding="async"
    const copy=element("div","ss-academy-loading-copy");copy.append(element("span","ss-academy-kicker",this.course?`Opening your workshop · ${this.course.ids.indexOf(id)+1} of ${this.course.ids.length}`:"Opening your workshop"),element("h2","",lesson.title),element("p","","Setting up the isolated practice workspace. No renderer connection is needed."));panel.append(mascot,copy)
    const progress=document.createElement("progress");progress.max=1;progress.value=0;progress.setAttribute("aria-label","Practice document loading")
    const phase=element("p","ss-academy-load-phase","Connecting to Studio…");phase.setAttribute("role","status")
    const cancel=element("button","academy-button","Cancel loading");cancel.type="button";cancel.addEventListener("click",()=>{this.stopLesson();this.renderLanding()})
    panel.append(progress,phase,cancel);loading.append(panel);this.body.replaceChildren(loading);this.body.scrollTop=0;this.dialog.querySelector<HTMLButtonElement>("[data-academy-home]")!.hidden=false;this.renderStatus()
    try{
      const html=await this.loadDocument(lesson.kind,controller.signal,(n,text)=>{progress.value=n;phase.textContent=text})
      if(controller.signal.aborted||!this.body||!this.dialog||this.abort!==controller)return
      phase.textContent="Starting the isolated practice frame…";progress.removeAttribute("value")
      const frame:AcademyFrame=this.ctx.dom.createSandboxFrame({html,autoResize:false,initialHeight:Math.max(200,this.body.clientHeight),allowEval:false})
      this.frame=frame;frame.element.title="Studio Academy isolated practice"
      let ready=false
      this.offFrame=frame.onMessage((message:unknown)=>{
        if(this.frame!==frame||this.disposed||this.accountEnded||!message||typeof message!=="object")return
        const m=message as Record<string,unknown>
        if(m.type==="academy-ready"&&!ready){ready=true;window.clearTimeout(timer);loading.remove();frame.postMessage({type:"academy-start",lesson:id})}
        if(ready&&m.type==="academy-completed"&&m.lesson===id){
          this.stopLesson();this.completion=id;this.status="";this.statusError=false
          if(!this.prefs.completed.includes(id))void this.updatePreferences({completedLesson:id});else this.renderLanding()
          this.body?.querySelector<HTMLElement>(".ss-academy-completion h2")?.focus({preventScroll:true})
        }
        if(ready&&m.type==="academy-exit"){if(this.catalogOrigin)this.returnToCatalog();else{this.stopLesson();this.selected=id;this.renderLanding()}}
      })
      const timer=window.setTimeout(()=>{if(this.frame===frame&&!ready){this.stopLesson();this.status="The practice frame did not start. Reopen the lesson or use the README guide.";this.statusError=true;this.renderLanding()}},12000)
      controller.signal.addEventListener("abort",()=>window.clearTimeout(timer),{once:true})
      this.body.replaceChildren(frame.element,loading);loading.classList.add("ss-academy-loading-overlay")
    }catch(error){if(controller.signal.aborted||this.abort!==controller)return;this.stopLesson();this.status=String((error as Error).message||error);this.statusError=true;this.renderLanding()}
  }
  private stopLesson(){this.abort?.abort();this.abort=null;this.offFrame();this.offFrame=()=>{};this.frame?.destroy();this.frame=null}
  close(){const dialog=this.dialog;if(!dialog)return;this.dialog=null;this.body=null;this.course=null;this.completion=null;this.stopLesson();if(dialog.open)dialog.close();dialog.remove();if(this.previousFocus?.isConnected)this.previousFocus.focus({preventScroll:true});this.previousFocus=null}
  destroy(){if(this.disposed)return;this.disposed=true;this.close();this.cancelPending();this.documents.clear();this.off();this.offLogout();document.removeEventListener("click",this.guideClick,true);window.removeEventListener("keydown",this.keyDown,true);delete document.documentElement.dataset.ssAcademyGuides}
}
