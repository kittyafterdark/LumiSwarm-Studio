const TOOL_TABS = [["components","Components"],["reference","Reference"],["img2img","Img2img"],["finalize","Finalize"],["expressions","Expressions"],["backgrounds","Backgrounds"]] as const
type ToolTab=typeof TOOL_TABS[number][0]
const TOOL_SCOPE_LABELS:Record<ToolScope,string>={shared:"Shared defaults",generate:"Generate",quick_create:"Quick Create",inline:"Inline Art",edit:"Edit / img2img",finalize:"Finalize / Render Lab",expressions:"Expressions",backgrounds:"Backgrounds",genesis:"Genesis"}
interface ToolSettingsOpen {tab:ToolTab;scope:ToolScope;connectionId?:string;model?:string;method?:string;focusField?:ToolComponentKey;focusRaw?:boolean;preferJob?:boolean}
interface ToolSettingsContext {connectionId:string;connectionName:string;model:string;method:string;currentJob:boolean}
function toolSettingsMarkup(nativeFields:string,referenceFields:string):string{return `<dialog class="ss-tool-settings" data-role="tool-settings-dialog" aria-label="Tool settings"><header class="ss-tool-header"><div><strong>Tool settings</strong><small data-tool-context></small></div><button type="button" class="ss-icon-button" data-tool-action="close" aria-label="Close tool settings">×</button></header><nav class="ss-tool-tabs" aria-label="Tool categories">${TOOL_TABS.map(([key,label])=>`<button type="button" class="ss-button" data-tool-tab="${key}">${label}</button>`).join("")}</nav><div class="ss-tool-body"><div class="ss-tool-selectors"><label class="ss-field">Editing scope<select class="ss-select" data-tool-scope>${TOOL_SCOPES.map(scope=>`<option value="${scope}">${TOOL_SCOPE_LABELS[scope]}</option>`).join("")}<option value="job">Current Generate job</option></select></label><label class="ss-field" data-tool-method-field hidden>Reference method<select class="ss-select" data-tool-method>${REFERENCE_ADAPTERS.map(adapter=>`<option value="${adapter.id}">${adapter.label}</option>`).join("")}</select></label><label class="ss-field" data-tool-finalize-field hidden>Processing stage<select class="ss-select" data-tool-finalize-kind><option value="">Native refinement</option><option value="anima">Reference-assisted refinement</option><option value="detailer">Detailer</option></select></label></div><p class="ss-muted ss-tiny" data-tool-diagnostic></p><p class="ss-muted ss-tiny" data-tool-description></p><div data-tool-fields></div><section data-tool-job hidden><div class="ss-tool-job-note">Explicit Generate values take precedence over these defaults, and are saved with the live profile. Blank fields inherit. Existing raw overrides and custom workflows remain authoritative.</div><div data-tool-job-native>${nativeFields}</div><div data-tool-job-reference>${referenceFields}</div></section><p class="ss-muted ss-tiny" role="status" data-tool-status></p></div><footer class="ss-tool-footer"><button type="button" class="ss-button" data-tool-action="refresh">Refresh installed files</button><button type="button" class="ss-button" data-tool-action="reset">Reset overrides</button><button type="button" class="ss-button" data-tool-action="discard">Discard changes</button><button type="button" class="ss-button ss-button-primary" data-tool-action="apply">Apply</button></footer></dialog>`}
class StudioToolSettings {
  private epoch=0
  private view:ToolSettingsView|null=null
  private draft:ToolValues={}
  private tab:ToolTab="components"
  private scope:ToolScope|"job"="shared"
  private method="anima"
  private finalizeKind=""
  private activeMethod(){return this.tab==="reference"?this.method:this.tab==="finalize"?this.finalizeKind:""}
  private context:ToolSettingsContext|null=null
  private busy=false
  private saving=false
  private opener:HTMLElement|null=null
  private focusField:ToolComponentKey|undefined
  private focusRaw=false
  constructor(private dialog:HTMLDialogElement,private request:(type:string,payload:Record<string,unknown>)=>Promise<any>){
    dialog.addEventListener("click",this.click)
    dialog.addEventListener("change",this.change)
    dialog.addEventListener("close",()=>{++this.epoch;this.busy=false;this.saving=false;this.view=null;this.draft={};this.opener?.isConnected&&this.opener.focus();this.opener=null})
    dialog.addEventListener("cancel",e=>{if(this.saving)e.preventDefault()})
  }
  get open(){return this.dialog.open}
  close(){if(this.dialog.open)this.dialog.close()}
  private get<T extends HTMLElement>(selector:string):T{return this.dialog.querySelector<T>(selector)!}
  private status(message:string){this.get<HTMLElement>("[data-tool-status]").textContent=message}
  private dirty(){return !!this.view&&Object.keys({...this.view.values,...this.draft}).some(key=>this.view!.values[key as ToolComponentKey]!==this.draft[key as ToolComponentKey])}
  show(entry:ToolSettingsOpen,context:ToolSettingsContext){
    if(this.saving)return
    this.context=context;this.tab=entry.tab;this.scope=entry.preferJob&&context.currentJob?"job":entry.scope;this.method=toolMethod(entry.method||context.method)||"anima";this.focusField=entry.focusField;this.focusRaw=entry.focusRaw===true
    this.finalizeKind="";this.view=null;this.draft={};this.get<HTMLOptionElement>('[data-tool-scope] option[value="job"]').disabled=!context.currentJob
    this.get<HTMLElement>("[data-tool-context]").textContent=[context.connectionName||"No connection",context.model||"No checkpoint"].join(" · ")
    if(!this.dialog.open){let active=document.activeElement;while(active?.shadowRoot?.activeElement)active=active.shadowRoot.activeElement;this.opener=active instanceof HTMLElement?active:null;this.dialog.showModal()}
    void this.load()
  }
  private sync(){
    const isJob=this.scope==="job",reference=this.tab==="reference",graph=!!this.activeMethod()
    this.get<HTMLSelectElement>("[data-tool-scope]").value=this.scope
    this.get<HTMLSelectElement>("[data-tool-scope]").disabled=this.saving
    for(const select of this.dialog.querySelectorAll<HTMLSelectElement>("[data-tool-key]"))select.disabled=this.saving
    this.get<HTMLSelectElement>("[data-tool-method]").value=this.method
    this.get<HTMLSelectElement>("[data-tool-method]").disabled=this.saving||isJob
    this.get<HTMLElement>("[data-tool-method-field]").hidden=!reference
    this.get<HTMLElement>("[data-tool-finalize-field]").hidden=this.tab!=="finalize"||isJob
    this.get<HTMLSelectElement>("[data-tool-finalize-kind]").value=this.finalizeKind
    this.get<HTMLSelectElement>("[data-tool-finalize-kind]").disabled=this.saving
    for(const tab of this.dialog.querySelectorAll<HTMLButtonElement>("[data-tool-tab]")){tab.dataset.active=String(tab.dataset.toolTab===this.tab);tab.setAttribute("aria-pressed",String(tab.dataset.toolTab===this.tab));tab.disabled=this.saving}
    this.get<HTMLElement>("[data-tool-job]").hidden=!isJob
    this.get<HTMLElement>("[data-tool-job-native]").hidden=reference
    this.get<HTMLElement>("[data-tool-job-reference]").hidden=!reference
    this.get<HTMLElement>("[data-tool-fields]").hidden=isJob
    this.get<HTMLElement>("[data-tool-description]").textContent=isJob?"Current Generate parameters · changes are saved as you edit.":graph?"Exact filenames accepted by the installed Comfy loaders. Adapter settings are independent of native Swarm components.":"Native Swarm renderer components. Sampling, creativity and recipe stages remain in their own workspaces."
    for(const action of ["apply","reset","discard","refresh","close"]){const b=this.get<HTMLButtonElement>(`[data-tool-action="${action}"]`);b.hidden=isJob&&["apply","reset","discard"].includes(action);b.disabled=this.saving||(action==="apply"&&(!this.dirty()||this.busy||!this.view))||(action==="reset"&&(!this.view||this.busy||!Object.keys(this.draft).length))||(action==="discard"&&!this.dirty())||(action==="refresh"&&this.busy)}
  }
  private async load(){
    const epoch=++this.epoch,context=this.context;this.view=null;this.draft={};this.busy=true
    this.get<HTMLElement>("[data-tool-fields]").replaceChildren();this.get<HTMLElement>("[data-tool-diagnostic]").textContent="";this.status("Discovering installed components…");this.sync()
    if(!context?.connectionId||!context.model){this.busy=false;this.status("Select a SwarmUI connection and checkpoint in Generate, then reopen Tool settings.");this.sync();return}
    try{
      const method=this.scope==="job"?(this.tab==="reference"?this.method:""):this.activeMethod()
      const view=await this.request("load_tool_settings",{connectionId:context.connectionId,model:context.model,scope:this.scope==="job"?"generate":this.scope,method}) as ToolSettingsView
      if(epoch!==this.epoch||!this.open)return
      this.view=view;this.draft={...view.values};this.get<HTMLElement>("[data-tool-diagnostic]").textContent=`Scope family: ${view.family}. ${view.diagnostic||""}`
      this.status(view.catalog.some(field=>field.error)?"Some component inventories are unavailable. Existing selections are retained; refresh after correcting Swarm access.":"Installed choices loaded. Explicit recipes, source settings and raw overrides still win.")
      this.renderFields();this.fillJobChoices(view.catalog)
      if(this.focusRaw&&this.scope==="job"){this.get<HTMLElement>('[data-role="raw-override"]').focus();this.status("The raw request contains a component override. It takes precedence over Tool settings; review it or remove that specific key to inherit.")}
      else if(this.focusField){const roles:Partial<Record<ToolComponentKey,string>>={referenceVae:"reference-vae",referenceTextEncoder:"reference-text-encoder",referenceAdapterModel:"reference-adapter-model",vae:"vae",qwenModel:"qwen-model"};const selector=this.scope==="job"?`[data-role="${roles[this.focusField]}"]`:`[data-tool-key="${this.focusField}"]`;this.dialog.querySelector<HTMLElement>(selector)?.focus();if(this.scope==="job")this.status("An explicit current-job value takes precedence over Tool defaults. Choose an installed file or clear the field to inherit.")}
      this.focusField=undefined;this.focusRaw=false
    }catch(error){if(epoch===this.epoch&&this.open)this.status(error instanceof Error?error.message:String(error))}
    finally{if(epoch===this.epoch){this.busy=false;this.sync()}}
  }
  private renderFields(){
    const container=this.get<HTMLElement>("[data-tool-fields]");container.replaceChildren();if(!this.view)return
    if(!this.view.catalog.length){container.append(element("p","ss-muted","This method uses native Swarm components. Open Components to choose them."));return}
    for(const field of this.view.catalog){
      const row=element("label","ss-tool-field"),name=element("strong","",field.label),select=element("select","ss-select"),hint=element("small","ss-muted")
      select.dataset.toolKey=field.key;select.setAttribute("aria-label",field.label)
      const option=(value:string,label:string)=>{const o=element("option","",label);o.value=value;select.append(o)}
      const inherited=this.scope==="shared"?undefined:this.view.shared[field.key]
      option("",`Inherit · ${inherited===null?"automatic":inherited||"provider / graph default"}`)
      option("auto","Automatic · no explicit filename")
      const current=this.draft[field.key]
      if(typeof current==="string"&&!field.choices.includes(current))option("file:"+current,current+" · unavailable / not verified")
      for(const value of field.choices)option("file:"+value,value)
      select.value=current===null?"auto":typeof current==="string"?"file:"+current:""
      hint.textContent=field.error||`${field.choices.length} installed choices · exact path`
      row.append(name,select,hint);container.append(row)
    }
  }
  private fillJobChoices(catalog:ToolChoice[]){
    if(!this.context?.currentJob)return
    const roles:Partial<Record<ToolComponentKey,string>>={vae:"vae",clipLModel:"clip-l",clipGModel:"clip-g",t5XXLModel:"t5",qwenModel:"qwen-model",referenceVae:"reference-vae",referenceTextEncoder:"reference-text-encoder",referenceAdapterModel:"reference-adapter-model"}
    for(const field of catalog){const role=roles[field.key];if(!role)continue;const input=this.dialog.querySelector<HTMLInputElement>(`[data-role="${role}"]`);if(!input)continue
      const id=`ss-tool-list-${role}`;let list=this.dialog.querySelector<HTMLDataListElement>(`#${id}`);if(!list){list=element("datalist");list.id=id;this.dialog.append(list);input.setAttribute("list",id)}
      list.replaceChildren(...field.choices.map(value=>{const o=element("option");o.value=value;return o}))
    }
  }
  private change=(event:Event)=>{
    const select=event.target as HTMLSelectElement
    if(select.matches("[data-tool-scope],[data-tool-method],[data-tool-finalize-kind]")){
      if(this.dirty()){this.status("Apply or discard changes before switching scope or method.");this.sync();return}
      if(select.matches("[data-tool-scope]")){this.scope=select.value==="job"?"job":toolScope(select.value);if(this.scope==="job")this.method=toolMethod(this.context?.method)||"anima"}
      else if(select.matches("[data-tool-finalize-kind]"))this.finalizeKind=toolMethod(select.value)
      else this.method=toolMethod(select.value)||"anima"
      void this.load();return
    }
    if(select.dataset.toolKey&&this.view){const key=select.dataset.toolKey as ToolComponentKey;if(select.value==="")delete this.draft[key];else this.draft[key]=select.value==="auto"?null:select.value.slice(5);this.sync()}
  }
  private click=(event:Event)=>{
    const button=(event.target as HTMLElement).closest<HTMLButtonElement>("button");if(!button||button.disabled)return
    if(button.dataset.toolTab){if(this.dirty()){this.status("Apply or discard changes before switching tabs.");return}this.tab=button.dataset.toolTab as ToolTab;void this.load();return}
    switch(button.dataset.toolAction){
      case "close":this.close();break
      case "refresh":if(this.dirty())this.status("Apply or discard changes before refreshing.");else void this.load();break
      case "reset":this.draft={};this.renderFields();this.sync();break
      case "discard":this.draft={...this.view?.values};this.renderFields();this.sync();break
      case "apply":void this.apply();break
    }
  }
  private async apply(){
    if(!this.context||!this.view||!this.dirty()||this.scope==="job"||this.saving)return
    const epoch=this.epoch;this.saving=true;this.status("Saving component overrides…");this.sync()
    try{await this.request("save_tool_settings",{connectionId:this.context.connectionId,model:this.context.model,family:this.view.family,scope:this.scope,method:this.activeMethod(),values:this.draft,baseline:this.view.values});if(epoch!==this.epoch||!this.open)return;this.view.values={...this.draft};this.status("Saved. Future jobs use this scope; already running jobs keep their settings.")}
    catch(error){if(epoch===this.epoch&&this.open)this.status(error instanceof Error?error.message:String(error))}
    finally{if(epoch===this.epoch){this.saving=false;this.sync()}}
  }
}
