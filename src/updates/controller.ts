const UPDATE_NOTICE_ICON=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2L12 3Z"/><path d="M20 3v4M18 5h4"/></svg>`
class StudioUpdateNoticeController{
  private pending=new Map<string,{resolve:(data:any)=>void;reject:(error:Error)=>void;timer:number}>()
  private off:()=>void
  private logout:()=>void=()=>{}
  private disposed=false
  private ended=false
  private shown=false
  private seen=""
  private loaded=false
  private readTask:Promise<void>|null=null
  private workspace:HTMLElement|null=null
  private epoch=0
  private dialog:HTMLDialogElement|null=null
  private focus:HTMLElement|null=null
  private saving=false
  private saveError=""
  private appearance=storedStudioAppearance()
  constructor(private readonly ctx:FrontendContext,private readonly learn?: (lesson:AcademyLessonId)=>void){
    this.off=ctx.onBackendMessage((payload:any)=>{
      if(!["studio_update_notice_result","studio_error"].includes(payload?.type))return
      const request=this.pending.get(String(payload.requestId||""));if(!request)return
      if(payload.type==="studio_error")request.reject(new Error(String(payload.error||"Could not save acknowledgement.")))
      else if(payload.data?.revision!==UPDATE_NOTICE.revision)request.reject(new Error("Studio was updated. Reopen it to load the latest release notes."))
      else request.resolve(payload.data)
    })
    try{const off=ctx.events?.on?.("USER_LOGGED_OUT",()=>{this.ended=true;this.leave();this.cancel();this.loaded=false;this.seen=""});if(typeof off==="function")this.logout=off}catch{}
  }
  setAppearance(value:StudioAppearance){this.appearance=cloneStudioAppearance(value);if(this.dialog)applyAppearanceVariables(this.dialog,this.appearance)}
  private request(type:string):Promise<any>{
    if(this.disposed||this.ended)return Promise.reject(new Error("Studio session ended."))
    if((this.ctx.host?.capabilities?.['frontend-uuid-v1']??0)<1||typeof this.ctx.uuid?.v4!=="function")return Promise.reject(new Error("Saving announcement preferences requires the host frontend-uuid-v1 helper."))
    return new Promise((resolve,reject)=>{
      let requestId:string
      try{requestId=this.ctx.uuid.v4()}catch{reject(new Error("The host UUID helper is unavailable."));return}
      const cleanup=()=>{const row=this.pending.get(requestId);if(row)window.clearTimeout(row.timer);this.pending.delete(requestId)}
      const timer=window.setTimeout(()=>{cleanup();reject(new Error("Acknowledgement could not be confirmed. Reopen What's new to retry."))},6000)
      this.pending.set(requestId,{timer,resolve:data=>{cleanup();resolve(data)},reject:error=>{cleanup();reject(error)}})
      try{this.ctx.sendToBackend({type,requestId,revision:UPDATE_NOTICE.revision})}catch(error){this.pending.get(requestId)?.reject(new Error(String(error)))}
    })
  }
  private read():Promise<void>{
    if(this.loaded)return Promise.resolve()
    if(!this.readTask)this.readTask=this.request("get_studio_update_notice").then(data=>{if(this.disposed||this.ended)return;if(this.seen!==UPDATE_NOTICE.revision)this.seen=String(data.lastSeenUpdateNotice||"");this.loaded=true;this.sync()}).finally(()=>{this.readTask=null})
    return this.readTask
  }
  async enter(root:HTMLElement):Promise<void>{
    this.workspace=root;const epoch=++this.epoch;this.sync()
    if(!UPDATE_NOTICE.enabled||this.shown||this.disposed||this.ended)return
    try{
      await this.read()
      if(this.disposed||this.ended||epoch!==this.epoch||!root.isConnected||this.shown||this.seen===UPDATE_NOTICE.revision)return
      // Never cover a guide/editor the user opened while preferences loaded.
      if([...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].some(dialog=>!dialog.contains(root)))return
      this.open()
    }catch{ /* A failed preference read never delays or hides Studio. Manual notes remain available. */ }
  }
  open():void{
    if(this.disposed||this.ended||this.dialog||!this.workspace?.isConnected)return
    this.shown=true;this.focus=document.activeElement instanceof HTMLElement?document.activeElement:null
    const dialog=document.createElement("dialog");dialog.className="ss-update-notice-dialog";dialog.setAttribute("aria-label","What's new in Studio")
    applyAppearanceVariables(dialog,this.appearance)
    const top=element("header","ss-update-notice-top"),brand=element("span","ss-update-notice-brand","LUMISWARM STUDIO"),close=element("button","ss-update-notice-close","Close")
    close.type="button";close.setAttribute("aria-label","Close What's new for this session");close.addEventListener("click",()=>this.close())
    top.append(brand,close)
    const body=element("main","ss-update-notice-body"),heading=element("div","ss-update-notice-heading")
    const title=element("h1","","What’s new"),version=element("span","ss-update-notice-version",UPDATE_NOTICE.version)
    heading.append(title,version);body.append(heading,element("h2","ss-update-notice-title",UPDATE_NOTICE.title),element("p","ss-update-notice-intro","Here’s what we’ve been working on since your last visit."))
    const list=element("div","ss-update-notice-sections")
    UPDATE_NOTICE.sections.forEach((section,index)=>{
      const row=element("section","ss-update-notice-section"),number=element("span","ss-update-notice-number",String(index+1).padStart(2,"0")),copy=element("div")
      number.setAttribute("aria-hidden","true");copy.append(element("h3","",section.title),element("p","",section.body))
      const lesson=academyLessonId(section.lesson)?section.lesson:undefined
      if(lesson&&this.learn){const learn=element("button","ss-update-notice-learn","Learn with Gabi →");learn.type="button";learn.setAttribute("aria-label",`Learn with Gabi: ${section.title}`);learn.addEventListener("click",()=>{this.close();this.learn?.(lesson)});copy.append(learn)}
      row.append(number,copy);list.append(row)
    })
    body.append(list)
    const footer=element("footer","ss-update-notice-footer"),note=element("p","","Revisit these notes anytime in Settings or with the sparkle beside Output Library."),got=element("button","ss-update-notice-ack","Got it!")
    got.type="button";got.autofocus=true;got.addEventListener("click",()=>this.acknowledge());footer.append(note,got)
    if(this.saveError){const error=element("p","ss-update-notice-feedback",this.saveError+" You can keep working; Got it retries.");error.setAttribute("role","status");body.append(error)}
    dialog.append(top,body,footer);dialog.addEventListener("cancel",event=>{event.preventDefault();this.close()});dialog.addEventListener("close",()=>this.close())
    this.dialog=dialog;document.documentElement.append(dialog)
    try{dialog.showModal()}catch{this.close()}
    this.sync()
  }
  private acknowledge():void{
    this.close();if(this.saving)return
    this.saving=true;this.saveError="";this.sync()
    void this.request("ack_studio_update_notice").then(data=>{if(!this.disposed&&!this.ended){this.seen=data.lastSeenUpdateNotice;this.loaded=true}}).catch(error=>{if(!this.ended&&!this.disposed)this.saveError=String(error.message||error)}).finally(()=>{this.saving=false;if(!this.disposed&&!this.ended)this.sync()})
  }
  private sync():void{
    for(const button of this.workspace?.querySelectorAll<HTMLElement>('[data-action="open-update-notice"]')||[]){
      button.dataset.updateUnread=String(this.loaded&&this.seen!==UPDATE_NOTICE.revision&&!this.saving)
      button.title=this.saveError?"What's new · acknowledgement not saved; reopen to retry":`What's new · Studio ${UPDATE_NOTICE.version}`
    }
  }
  close():void{
    const dialog=this.dialog;if(!dialog)return;this.dialog=null;dialog.remove()
    const target=this.focus?.isConnected?this.focus:this.workspace?.querySelector<HTMLElement>('[data-action="open-update-notice"]');target?.focus({preventScroll:true});this.focus=null
  }
  leave():void{this.epoch++;this.close();this.workspace=null}
  private cancel(){for(const row of [...this.pending.values()])row.reject(new Error("Studio session ended."))}
  destroy():void{this.disposed=true;this.leave();this.cancel();this.off();this.logout()}
}
