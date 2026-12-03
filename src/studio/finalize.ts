interface FinalizeCapabilities {samModels:string[];reference:boolean;referenceEnd:boolean;detectors:string[];detailFields?:string[];upscalers:string[];background:string}
interface FinalizeConfig {model:string;prompt:string;negativePrompt:string;parameters:Record<string,unknown>}
interface FinalizeServices {
  toolSettings?:(model:string)=>void
  protect:(ids:string[],release?:boolean)=>void
  connection:()=>string
  current:()=>CurrentImage|null
  draft:()=>GenerationDetails|null
  pick:(choose:(image:StudioExpressionImage)=>void)=>void
  source:(id:string)=>Promise<GenerationDetails|null>
  capabilities:(connectionId:string)=>Promise<FinalizeCapabilities>
  recipes:()=>Promise<FinalizeRecipe[]>
  saveRecipe:(recipe:FinalizeRecipe)=>Promise<FinalizeRecipe[]>
  removeRecipe:(name:string)=>Promise<FinalizeRecipe[]>
  run:(image:CurrentImage,stage:FinalizeStage,config:FinalizeConfig,connectionId:string,signal:AbortSignal,progress:(message:string,preview?:string)=>void)=>Promise<CurrentImage>
  despill:(image:CurrentImage,stage:FinalizeStage,signal:AbortSignal,progress:(message:string)=>void)=>Promise<CurrentImage>
  optimize?:(image:CurrentImage,force:boolean,signal:AbortSignal)=>Promise<{image:CurrentImage;optimized:boolean;reason?:string;originalBytes?:number;encodedBytes?:number}>
  edit:(image:CurrentImage)=>void
}
type FinalizeProcessingServices = Pick<FinalizeServices,"protect"|"source"|"capabilities"|"recipes"|"run"|"despill"|"optimize">
// The manual and batch surfaces use the same availability rules. The provider
// still validates the actual model, graph, dimensions and ownership on execution.
function finalizeStageAvailability(stage:FinalizeStage,config:FinalizeConfig|null,caps:FinalizeCapabilities|null):string {
  if(!stage.enabled)return "Disabled"
  if(stage.kind==="despill")return "Local pixel operation"
  if(stage.kind==="refine"){
    if(config&&(!config.model||!config.prompt.trim()))return "Choose model and prompt"
    if(stage.reference&&!caps?.reference)return "Anima adapter not confirmed"
    if(stage.reference&&stage.end!==1&&!caps?.referenceEnd)return "Adapter duration not supported"
    return ""
  }
  if(stage.kind==="cutout")return caps?.background==="installed"?"":"BiRefNet not confirmed"
  if(stage.kind==="upscale")return caps?.upscalers.includes(stage.model)&&[1,2,3,4].includes(stage.scale)?"":"Choose an installed upscaler and integer 1–4× factor"
  if(config&&(!config.model||!config.prompt.trim()))return "Choose model and prompt"
  if(stage.detailGuide>stage.detailMax)return "Detailer guide size cannot exceed maximum crop size"
  return caps?.detectors.includes(stage.detector)?"":"Choose an installed detector"
}
function finalizeRecipeStagesForWorkspace(recipe:FinalizeRecipe):FinalizeStage[]{
  const stages=finalizeRecipe(recipe).stages.filter(stage=>stage.enabled)
  if(!stages.length)throw new Error("The recipe has no enabled stages.")
  return stages
}
const FINALIZE_STARTERS:FinalizeRecipe[]=[
  {name:"Illustration polish",stages:[finalizeStage({kind:"refine"}),finalizeStage({kind:"upscale"}),finalizeStage({kind:"detail",enabled:false,creativity:.22})]},
  {name:"Expression finishing",stages:[finalizeStage({kind:"refine",reference:true}),finalizeStage({kind:"upscale"}),finalizeStage({kind:"cutout"}),finalizeStage({kind:"despill"})]},
  {name:"Environment polish",stages:[finalizeStage({kind:"refine"}),finalizeStage({kind:"upscale"})]},
  {name:"Surgical correction",stages:[finalizeStage({kind:"detail",creativity:.22})]},
]
const FINALIZE_ICONS:Record<FinalizeKind,string>={refine:"wand",upscale:"upscale",detail:"rectangle",cutout:"background",despill:"despill"}
function finalizeEscape(value:unknown):string{return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!))}
function finalizeImageUrl(image:CurrentImage):string{return image.id?`/api/v1/images/${encodeURIComponent(image.id)}`:""}
function finalizeConfig(details:GenerationDetails|null):FinalizeConfig{
  const parameters:Record<string,unknown>={}
  for(const key of ["sampler","scheduler",...Object.keys(TOOL_NATIVE_COMPONENTS),...Object.keys(TOOL_REFERENCE_COMPONENTS),...Object.keys(TOOL_DETAILER_COMPONENTS)])if(details?.parameters&&Object.hasOwn(details.parameters,key))parameters[key]=details.parameters[key]
  if(details?.loras?.length){parameters.loras=details.loras.map(v=>v.name);parameters.loraWeights=details.loras.map(v=>v.weight)}
  return {model:details?.model||"",prompt:details?.resolvedPrompt||details?.prompt||"",negativePrompt:details?.resolvedNegativePrompt||details?.negativePrompt||"",parameters}
}
async function finalizeDespillPixels(image:CurrentImage,stage:FinalizeStage,signal:AbortSignal):Promise<string>{
  const response=await fetch(finalizeImageUrl(image),{credentials:"same-origin",redirect:"error",signal});if(!response.ok)throw new Error("Could not read the source for despill.")
  const blob=await response.blob();if(blob.size>50*1024*1024)throw new Error("Source exceeds the local editor limit.")
  const url=URL.createObjectURL(blob),bitmap=new Image();bitmap.src=url
  try{await bitmap.decode();signal.throwIfAborted();const w=bitmap.naturalWidth,h=bitmap.naturalHeight;if(!w||!h||w*h>EDIT_MAX_PIXELS||Math.max(w,h)>EDIT_MAX_SIDE)throw new Error("Despill supports up to 16MP / 8192px.")
    const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d")!;ctx.drawImage(bitmap,0,0);const data=ctx.getImageData(0,0,w,h);editDespill(data.data,w,h,new Uint8Array(w*h),stage.channel,stage.strength);ctx.putImageData(data,0,0);const png=await encodeLocalPNG(canvas).finally(()=>{canvas.width=canvas.height=1});signal.throwIfAborted();return png
  }finally{URL.revokeObjectURL(url)}
}
async function combineAnimaReferences(refs:StudioExpressionImage[]):Promise<string>{
  if(refs.length!==2)throw new Error("Choose exactly two saved references.");const bitmaps:ImageBitmap[]=[]
  try{for(const ref of refs){const response=await fetch(`/api/v1/images/${encodeURIComponent(ref.id)}`,{credentials:"same-origin",redirect:"error"});if(!response.ok)throw new Error("Could not read the selected reference.");const blob=await response.blob();if(blob.size>50*1024*1024)throw new Error("Reference exceeds the local image limit.");bitmaps.push(await createImageBitmap(blob))}
    const canvas=document.createElement("canvas"),height=Math.max(1,Math.round(Math.min(768,Math.max(...bitmaps.map(b=>Math.min(b.height,768*b.height/b.width))))));const widths=bitmaps.map(b=>Math.max(1,Math.round(b.width*Math.min(height/b.height,768/b.width))));canvas.width=widths.reduce((a,b)=>a+b,0);canvas.height=height;const ctx=canvas.getContext("2d")!;ctx.fillStyle="#808080";ctx.fillRect(0,0,canvas.width,height);let x=0;bitmaps.forEach((b,i)=>{const h=b.height*widths[i]/b.width;ctx.drawImage(b,x,(height-h)/2,widths[i],h);x+=widths[i]});return canvas.toDataURL("image/jpeg",.92)
  }finally{bitmaps.forEach(b=>b.close())}
}
class StudioFinalizeWorkspace {
  private source:CurrentImage|null=null
  private working:CurrentImage|null=null
  private config:FinalizeConfig=finalizeConfig(null)
  private recipe=finalizeRecipe(FINALIZE_STARTERS[0])
  private saved:FinalizeRecipe[]=[]
  private delivery:CurrentImage|null=null
  private caps:FinalizeCapabilities|null=null
  private capabilityConnection=""
  private capabilityEpoch=0
  private sourceEpoch=0
  private cursor=0
  private selected=0
  private outputs:{index:number;image:CurrentImage}[]=[]
  private candidates:{image:CurrentImage;value:number}[]=[]
  private comparisonField:"creativity"|"guidance"|"end"|"steps"|"cfg"="creativity"
  private comparisonValues="0.15, 0.25, 0.4"
  private lab=false
  private abort:AbortController|null=null
  private disposed=false
  private loadingSource=false
  private loadingCaps=false
  private recipeBusy=false
  private runConnection=""
  private split=50
  private leaseTimer=0
  private focusPreview=false
  private liveStage:{label:string;input:CurrentImage;frame:string}|null=null
  private compareObserver:ResizeObserver|null=null
  private message="Choose a source image to begin."
  private error=false
  constructor(private root:HTMLElement,private services:FinalizeServices){
    root.classList.add("ss-finalize-workspace");root.addEventListener("click",this.click);root.addEventListener("change",this.change);root.addEventListener("input",this.input);this.render();void this.loadRecipes();this.leaseTimer=window.setInterval(()=>this.protect(),120_000)
  }
  private protect(release=false){try{this.services.protect([this.source?.id||"",this.delivery?.id||"",...this.outputs.map(v=>v.image.id||""),...this.candidates.map(v=>v.image.id||"")].filter(Boolean),release)}catch{}}
  private get<T extends HTMLElement>(key:string):T{return this.root.querySelector<T>(`[data-finalize="${key}"]`)!}
  private status(message:string,error=false){this.message=message;this.error=error;const target=this.root.querySelector<HTMLElement>('[data-finalize="status"]');if(target){target.textContent=message;target.dataset.error=String(error)}}
  private report=(e:unknown)=>{if(!this.disposed)this.status(e instanceof Error?e.message:String(e),true)}
  private async loadRecipes(){try{const recipes=await this.services.recipes();if(this.disposed)return;this.saved=recipes;this.render()}catch(e){this.report(e)}}
  activate(autoSource=true){const connection=this.services.connection();if(connection!==this.capabilityConnection)void this.refreshCapabilities();if(autoSource&&!this.source&&!this.loadingSource&&this.services.current()?.id)void this.open(this.services.current()!)}
  async open(image:CurrentImage){if(this.abort||!image.id)return;const epoch=++this.sourceEpoch;this.loadingSource=true;this.source=image;this.working=image;this.delivery=null;this.focusPreview=false;this.cursor=0;this.outputs=[];this.candidates=[];this.runConnection="";this.config=finalizeConfig(image.details||this.services.draft());this.status("Reading source recipe…");this.protect();this.render()
    try{const record=await this.services.source(image.id);if(this.disposed||epoch!==this.sourceEpoch)return;if(record)this.config=finalizeConfig(record);this.status(record?"Source ready · using recorded model and prompt":"Source ready · using current Generate settings")}
    catch(e){if(epoch===this.sourceEpoch)this.report(e)}finally{if(epoch===this.sourceEpoch&&!this.disposed){this.loadingSource=false;this.render()}}
  }
  private async refreshCapabilities(){const connection=this.services.connection(),epoch=++this.capabilityEpoch;this.capabilityConnection=connection;this.caps=null;this.loadingCaps=Boolean(connection);this.render();if(!connection){this.status("Choose a SwarmUI connection in Generate.",true);return}try{const caps=await this.services.capabilities(connection);if(this.disposed||epoch!==this.capabilityEpoch)return;this.caps=caps;if(!this.cursor&&!this.abort)this.applyModelDefaults()}catch(e){if(epoch===this.capabilityEpoch)this.report(e)}finally{if(epoch===this.capabilityEpoch&&!this.disposed){this.loadingCaps=false;this.render()}}}
  private applyModelDefaults(){if(!this.caps)return;for(const s of this.recipe.stages){if(s.kind==="upscale"&&!s.model)s.model=this.caps.upscalers[0]||"";if(s.kind==="detail"&&!s.detector)s.detector=this.caps.detectors.find(v=>/face/i.test(v))||this.caps.detectors[0]||""}}
  private next(){let i=this.cursor;while(i<this.recipe.stages.length&&!this.recipe.stages[i].enabled)i++;return i}
  private locked(){return Boolean(this.abort)||this.cursor>0||this.candidates.length>0||this.outputs.length>0}
  private unavailable(stage:FinalizeStage):string{return finalizeStageAvailability(stage,this.config,this.caps)}
  private issue(stage:FinalizeStage):string{const msg=this.unavailable(stage);return msg==="Disabled"||msg==="Local pixel operation"?"":msg}
  private options(values:string[],selected:string,placeholder:string):string{return `<option value="">${finalizeEscape(placeholder)}</option>${selected&&!values.includes(selected)?`<option value="${finalizeEscape(selected)}" selected>${finalizeEscape(selected)} · unavailable</option>`:""}${values.map(v=>`<option value="${finalizeEscape(v)}" ${v===selected?"selected":""}>${finalizeEscape(v)}</option>`).join("")}`}
  private num(key:keyof FinalizeStage,label:string,min:number,max:number,step:number,value:number){return `<label class="ss-finalize-field"><span>${label}</span><input class="ss-input" type="number" data-stage-field="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`}
  private detailFields(s:FinalizeStage){const supported=this.caps?.detailFields||[],values:[string,keyof FinalizeStage,string,number,number,number][]=[["guide_size","detailGuide","Guide size",128,1024,64],["max_size","detailMax","Max crop size",256,2048,64],["bbox_threshold","detailThreshold","Detection threshold",.05,1,.05],["bbox_dilation","detailDilation","Dilation (px)",-32,64,1],["bbox_crop_factor","detailCrop","Crop factor",1,5,.25],["feather","detailFeather","Feather (px)",0,64,1],["cycle","detailCycles","Passes",1,3,1]];return `<div class="ss-finalize-field-grid">${values.filter(([field])=>supported.includes(field)).map(([,key,label,min,max,step])=>this.num(key,label,min,max,step,Number(s[key]))).join("")}</div><label class="ss-finalize-field"><span>Detail prompt · optional</span><textarea class="ss-textarea" rows="2" data-stage-field="detailPrompt" placeholder="Inherit render context">${finalizeEscape(s.detailPrompt)}</textarea></label><label class="ss-finalize-field"><span>Detail negative · optional</span><textarea class="ss-textarea" rows="2" data-stage-field="detailNegative" placeholder="Inherit render context">${finalizeEscape(s.detailNegative)}</textarea></label>`}
  private fields(s:FinalizeStage){if(s.kind==="refine"||s.kind==="detail")return `<div class="ss-finalize-field-grid">${this.num("creativity","Creativity",.05,1,.05,s.creativity)}${this.num("steps","Steps",1,150,1,s.steps)}${this.num("cfg","Text CFG",1,30,.5,s.cfg)}${this.num("seed","Seed",0,4294967295,1,s.seed)}${s.kind==="refine"?this.num("scale","Target scale",1,4,.25,s.scale):""}</div>${s.kind==="refine"?`<label class="ss-finalize-check"><input type="checkbox" data-stage-field="reference" ${s.reference?"checked":""}> Anima reference · use stage input</label>${s.reference?`<div class="ss-finalize-field-grid">${this.num("guidance","Reference guidance",1,12,.25,s.guidance)}${this.num("end","Guidance end",0,1,.05,s.end)}</div><small>One image supplies both init pixels and reference conditioning. Requires Anima and a compatible adapter.</small>`:""}`:`<label class="ss-finalize-field"><span>Detector</span><select class="ss-select" data-stage-field="detector">${this.options(this.caps?.detectors||[],s.detector,"No detector selected")}</select></label><small>Impact Pack / Subpack. Face, eye or hand detection depends on the installed model. Anima / Illustrious only.</small>${this.detailFields(s)}`}`
    if(s.kind==="upscale")return `<label class="ss-finalize-field"><span>Installed upscaler</span><select class="ss-select" data-stage-field="model">${this.options(this.caps?.upscalers||[],s.model,"No model selected")}</select></label><label class="ss-finalize-field"><span>Output scale</span><select class="ss-select" data-stage-field="scale">${[1,2,3,4].map(n=>`<option value="${n}" ${n===s.scale?"selected":""}>${n}×${n===1?" · Same size":""}</option>`).join("")}</select></label>`
    if(s.kind==="cutout")return `<p>Existing BiRefNet workflow. Preserves the transparent final as a new output.</p>`
    return `<label class="ss-finalize-field"><span>Spill color</span><select class="ss-select" data-stage-field="channel"><option value="green" ${s.channel==="green"?"selected":""}>Green</option><option value="blue" ${s.channel==="blue"?"selected":""}>Blue</option></select></label>${this.num("strength","Strength",0,1,.05,s.strength)}<small>Local alpha-edge repair. No GPU generation.</small>`
  }
  // Only the active stage owns a transient frame. Never use a preview as a saved asset.
  private beginLiveStage(label:string,input:CurrentImage,controller:AbortController){
    const active={label,input,frame:""};this.liveStage=active;this.render()
    return (message:string,preview?:string)=>{
      if(this.disposed||controller.signal.aborted||this.abort!==controller||this.liveStage!==active)return
      this.status(`${label} · ${message}`)
      if(typeof preview!=="string"||preview.length>3_000_000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(preview)||preview===active.frame)return
      active.frame=preview
      const image=this.root.querySelector<HTMLImageElement>('[data-finalize="live-image"]')
      if(image)image.src=preview
      const caption=this.root.querySelector<HTMLElement>('[data-finalize="live-caption"]')
      if(caption)caption.textContent="Live preview · unsaved"
    }
  }
  private fitCompare(){const canvas=this.root.querySelector<HTMLElement>(".ss-finalize-canvas"),compare=canvas?.querySelector<HTMLElement>(".ss-finalize-compare"),image=compare?.querySelector<HTMLImageElement>(".ss-finalize-before");if(!canvas||!compare||!image?.naturalWidth||!image.naturalHeight)return;const ratio=image.naturalWidth/image.naturalHeight,w=Math.min(canvas.clientWidth,canvas.clientHeight*ratio),h=w/ratio;if(w>0&&h>0){compare.style.width=`${w}px`;compare.style.height=`${h}px`}}
  private render(){if(this.disposed)return;this.compareObserver?.disconnect();this.root.dataset.focusPreview=String(this.focusPreview);const configOpen=this.root.querySelector<HTMLDetailsElement>(".ss-finalize-config")?.open;const busy=Boolean(this.abort),locked=this.locked(),source=this.source,working=this.working,next=this.next(),stage=this.recipe.stages[this.selected],esc=finalizeEscape,canCompare=next<this.recipe.stages.length&&this.recipe.stages[next].kind==="refine"
    this.root.innerHTML=`<header class="ss-finalize-header"><span class="ss-edit-mark">${editIcon("wand")}</span><div class="ss-finalize-heading"><div class="ss-academy-title-row"><strong>Finalize</strong>${academyGuideMarkup("finalize")}</div><small>Postproduction · originals preserved</small></div><button class="ss-button" data-finalize="current" ${busy?"disabled":""}>${editIcon("rectangle")}<span>Current</span></button><button class="ss-button" data-finalize="pick" ${busy?"disabled":""}>${LIBRARY_ICON}<span>Library</span></button><button class="ss-icon-button ss-finalize-focus" data-finalize="focus" aria-label="Toggle artwork focus" title="Toggle artwork focus" aria-pressed="${this.focusPreview}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/></svg></button><button class="ss-icon-button" data-finalize="refresh" title="Refresh provider capabilities" aria-label="Refresh provider capabilities" ${busy||this.loadingCaps?"disabled":""}>${editIcon("rotate")}</button></header>
    <div class="ss-finalize-body"><section class="ss-finalize-visual"><div class="ss-finalize-arthead"><div><small>ARTWORK</small><strong>${esc(source?.label||"No source selected")}</strong></div><button class="ss-icon-button" data-finalize="edit" title="Open result in Edit" aria-label="Open result in Edit" ${!working||busy?"disabled":""}>${editIcon("crop")}</button></div>
    <div class="ss-finalize-canvas">${busy&&this.liveStage?`<div class="ss-finalize-live"><img data-finalize="live-image" src="${esc(this.liveStage.frame||finalizeImageUrl(this.liveStage.input))}" alt="Current processing stage artwork"><div class="ss-finalize-live-label"><strong>${esc(this.liveStage.label)}</strong><small data-finalize="live-caption">${this.liveStage.frame?"Live preview · unsaved":"Stage input · awaiting result"}</small></div></div>`:source&&working?`<div class="ss-finalize-compare" style="--ss-split:${this.split}%"><img class="ss-finalize-before" src="${esc(finalizeImageUrl(source))}" alt="Original artwork"><img class="ss-finalize-after" src="${esc(finalizeImageUrl(working))}" alt="Working result"><span class="ss-finalize-divider"></span></div>`:`<div class="ss-finalize-empty"><span>${editIcon("wand")}</span><h3>Make a good image better.</h3><p>Choose a saved illustration, expression or environment.</p><button class="ss-button ss-button-primary" data-finalize="pick">${LIBRARY_ICON} Open library</button></div>`}</div>
    ${source&&working&&!busy?`<div class="ss-finalize-split"><small>Before</small><input type="range" min="0" max="100" value="${this.split}" data-finalize="split" aria-label="Before and after comparison"><small>After</small></div>`:""}
    ${this.outputs.length?`<div class="ss-finalize-strip" aria-label="Completed stages">${this.outputs.map(o=>`<button class="ss-finalize-thumb" data-finalize="preview" data-index="${o.index}" ${busy?"disabled":""}><img alt="" src="${esc(finalizeImageUrl(o.image))}"><small>${esc(FINALIZE_LABELS[this.recipe.stages[o.index].kind])}</small></button>`).join("")}<button class="ss-button" data-finalize="latest" ${busy?"disabled":""}>Latest</button></div>`:""}
    ${this.candidates.length?`<section class="ss-finalize-candidates"><strong>Render Lab · choose a winner</strong><div class="ss-finalize-strip">${this.candidates.map((c,i)=>`<button class="ss-finalize-thumb" data-finalize="candidate" data-index="${i}" ${busy?"disabled":""}><img src="${esc(finalizeImageUrl(c.image))}" alt="Candidate ${i+1}"><small>${esc(this.comparisonField)} ${c.value}</small><span>Use candidate</span></button>`).join("")}</div><button class="ss-button" data-finalize="discard-lab" ${busy?"disabled":""}>Discard comparison selection</button></section>`:""}</section>
    <aside class="ss-finalize-panel"><div class="ss-finalize-section"><div class="ss-finalize-section-title"><strong>Processing chain</strong>${this.services.toolSettings?`<button type="button" class="ss-icon-button" data-finalize="tool-settings" title="Finalize tool settings" aria-label="Finalize tool settings">${SETTINGS_ICON}</button>`:""}<button class="ss-icon-button" data-finalize="lab" title="Render Lab" aria-label="Render Lab" aria-pressed="${this.lab}" ${busy?"disabled":""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 3h6M10 3v7l-6 10h16l-6-10V3M8 15h8"/></svg></button></div><div class="ss-finalize-preset-row"><select class="ss-select" data-finalize="recipe" aria-label="Load processing recipe" ${locked?"disabled":""}><option value="">Load recipe…</option><optgroup label="Starting points">${FINALIZE_STARTERS.map((r,i)=>`<option value="builtin:${i}">${esc(r.name)}</option>`).join("")}</optgroup><optgroup label="Saved recipes">${this.saved.map((r,i)=>`<option value="saved:${i}">${esc(r.name)}</option>`).join("")}</optgroup></select><button class="ss-icon-button" data-finalize="save-recipe" title="Save recipe" aria-label="Save recipe" ${busy||this.recipeBusy?"disabled":""}>${DOWNLOAD_ICON}</button><button class="ss-icon-button" data-finalize="delete-recipe" title="Delete saved recipe" aria-label="Delete saved recipe" ${busy||this.recipeBusy||!this.saved.some(r=>r.name===this.recipe.name)?"disabled":""}>${editIcon("erase")}</button></div><small>${esc(this.recipe.name)} · ${this.recipe.stages.filter(s=>s.enabled).length} enabled stages</small>
    <div class="ss-finalize-chain">${this.recipe.stages.map((s,i)=>`<div class="ss-finalize-stage" data-selected="${i===this.selected}"><input type="checkbox" data-stage-enabled="${i}" aria-label="Enable ${esc(FINALIZE_LABELS[s.kind])}" ${s.enabled?"checked":""} ${busy||i<this.cursor||this.candidates.length?"disabled":""}><button class="ss-finalize-stage-label" data-finalize="select-stage" data-index="${i}">${editIcon(FINALIZE_ICONS[s.kind])}<span><strong>${esc(FINALIZE_LABELS[s.kind])}</strong><small>${i<next&&s.enabled?"Completed":esc(this.unavailable(s)||`${s.kind==="refine"||s.kind==="detail"?`${s.steps} steps · ${s.creativity} creativity`:s.kind==="upscale"?`${s.scale}×` : "Ready"}`)}</small></span></button><div class="ss-finalize-stage-actions"><button class="ss-icon-button" data-finalize="up" data-index="${i}" aria-label="Move stage up" ${locked||i===0?"disabled":""}>↑</button><button class="ss-icon-button" data-finalize="down" data-index="${i}" aria-label="Move stage down" ${locked||i===this.recipe.stages.length-1?"disabled":""}>↓</button><button class="ss-icon-button" data-finalize="remove" data-index="${i}" aria-label="Remove stage" ${locked||this.recipe.stages.length===1?"disabled":""}>×</button></div></div>`).join("")}</div><select class="ss-select" data-finalize="add-stage" aria-label="Add processing stage" ${locked||this.recipe.stages.length>=8?"disabled":""}><option value="">+ Add processing stage</option>${Object.entries(FINALIZE_LABELS).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join("")}</select>${this.services.optimize?`<label class="ss-field"><span><input type="checkbox" data-finalize="optimize" ${this.recipe.optimizeWebp?"checked":""} ${locked?"disabled":""}> Optimize final output (WebP)</span></label><button class="ss-button" data-finalize="optimize-now" ${busy||!working||this.candidates.length?"disabled":""}>Optimize current image</button>`:""}</div>
    ${stage?`<section class="ss-finalize-section"><div class="ss-finalize-section-title"><strong>${esc(FINALIZE_LABELS[stage.kind])}</strong><small>Stage ${this.selected+1}</small></div><fieldset class="ss-finalize-fields" ${busy||this.candidates.length||this.selected<this.cursor?"disabled":""}>${this.fields(stage)}</fieldset></section>`:""}
    ${this.lab?`<section class="ss-finalize-section"><div class="ss-finalize-section-title"><strong>Render Lab</strong><small>Same source · same seed</small></div><p>Compare the next refinement stage, then continue with your chosen result.</p><label class="ss-finalize-field"><span>Parameter</span><select data-finalize="lab-field" class="ss-select" ${busy||this.candidates.length?"disabled":""}>${[["creativity","Creativity"],["guidance","Reference guidance"],["end","Guidance end"],["steps","Steps"],["cfg","Text CFG"]].map(([k,v])=>`<option value="${k}" ${this.comparisonField===k?"selected":""}>${v}</option>`).join("")}</select></label><label class="ss-finalize-field"><span>2–4 comma-separated values</span><input class="ss-input" data-finalize="lab-values" value="${esc(this.comparisonValues)}" ${busy||this.candidates.length?"disabled":""}></label><button class="ss-button ss-button-primary" data-finalize="compare" ${!source||!canCompare||busy||this.candidates.length||this.loadingSource?"disabled":""}>Compare candidates</button></section>`:""}
    <details class="ss-finalize-section ss-finalize-config" ${configOpen??!this.config.prompt?"open":""}><summary>Render context ${editIcon("rectangle")}</summary><fieldset class="ss-finalize-fields" ${busy||this.candidates.length||this.loadingSource?"disabled":""}><button class="ss-button" data-finalize="draft">Use Generate settings</button><label class="ss-finalize-field"><span>Checkpoint</span><input class="ss-input" data-config="model" value="${esc(this.config.model)}"></label><label class="ss-finalize-field"><span>Positive prompt</span><textarea class="ss-textarea" rows="3" data-config="prompt">${esc(this.config.prompt)}</textarea></label><label class="ss-finalize-field"><span>Negative prompt</span><textarea class="ss-textarea" rows="2" data-config="negativePrompt">${esc(this.config.negativePrompt)}</textarea></label><small>${Array.isArray(this.config.parameters.loras)?this.config.parameters.loras.length:0} inherited LoRAs. Raw workflows and presets are not copied.</small></fieldset></details>
    <div class="ss-finalize-capability"><small>${this.loadingCaps?"Discovering Comfy capabilities…":this.caps?`${this.caps.upscalers.length} upscalers · ${this.caps.detectors.length} detectors · Anima Ref ${this.caps.reference?"available":"unconfirmed"} · BiRefNet ${esc(this.caps.background)}`:"Provider capabilities not loaded"}</small></div></aside></div>
    <footer class="ss-finalize-footer"><div class="ss-finalize-status"><strong data-finalize="status" data-error="${this.error}" role="status">${esc(this.message)}</strong><small>${next>=this.recipe.stages.length?"Chain complete":`${this.outputs.length} completed · ${this.recipe.stages.slice(next).filter(s=>s.enabled).length} remaining`} · every accepted stage saved separately</small></div><button class="ss-button" data-finalize="reset" ${busy||!source?"disabled":""}>Reset chain</button>${busy?`<button class="ss-button ss-button-danger" data-finalize="stop">Stop</button>`:`<button class="ss-button ss-button-primary" data-finalize="run" ${!source||this.loadingSource||this.loadingCaps||this.candidates.length||next>=this.recipe.stages.length?"disabled":""}>${next>=this.recipe.stages.length?"Chain complete":this.cursor?"Continue chain":"Finalize artwork"}</button>`}</footer>`
    const canvas=this.root.querySelector<HTMLElement>(".ss-finalize-canvas");if(canvas){this.compareObserver=new ResizeObserver(()=>this.fitCompare());this.compareObserver.observe(canvas);canvas.querySelector<HTMLImageElement>(".ss-finalize-before")?.addEventListener("load",()=>this.fitCompare(),{once:true});this.fitCompare()}
  }
  private input=(e:Event)=>{const t=e.target as HTMLInputElement;if(t.dataset.finalize==="split"){this.split=Number(t.value);this.root.querySelector<HTMLElement>(".ss-finalize-compare")?.style.setProperty("--ss-split",`${this.split}%`)}else if(t.dataset.finalize==="lab-values")this.comparisonValues=t.value;else if(t.dataset.config&&["model","prompt","negativePrompt"].includes(t.dataset.config))this.config[t.dataset.config as "model"|"prompt"|"negativePrompt"]=t.value}
  private change=(e:Event)=>{const t=e.target as HTMLInputElement;if(this.abort)return;try{
    if(t.dataset.stageEnabled!==undefined&&Number(t.dataset.stageEnabled)>=this.cursor&&!this.candidates.length){this.recipe.stages[Number(t.dataset.stageEnabled)].enabled=t.checked;this.render()}
    else if(t.dataset.stageField&&this.selected>=this.cursor&&!this.candidates.length){const key=t.dataset.stageField;this.recipe.stages[this.selected]=finalizeStage({...this.recipe.stages[this.selected],[key]:t.type==="checkbox"?t.checked:t.type==="number"?Number(t.value):t.value});if(t.type==="number")t.value=String(this.recipe.stages[this.selected][key as keyof FinalizeStage]);else if(t.tagName!=="TEXTAREA")this.render()}
    else if(t.dataset.finalize==="add-stage"&&t.value&&!this.locked()){this.recipe.stages.push(finalizeStage({kind:t.value}));this.selected=this.recipe.stages.length-1;this.applyModelDefaults();this.render()}
    else if(t.dataset.finalize==="optimize"&&!this.locked()){this.recipe.optimizeWebp=t.checked;this.render()}
    else if(t.dataset.finalize==="recipe"&&t.value&&!this.locked()){const [kind,i]=t.value.split(":");this.recipe=finalizeRecipe((kind==="builtin"?FINALIZE_STARTERS:this.saved)[Number(i)]);this.selected=0;this.applyModelDefaults();this.render()}
    else if(t.dataset.finalize==="lab-field"){this.comparisonField=t.value as typeof this.comparisonField;this.comparisonValues=({creativity:"0.15, 0.25, 0.4",guidance:"2, 3.5, 4.5",end:"0.5, 0.75, 1",steps:"25, 40, 60",cfg:"3, 4.5, 6"})[this.comparisonField];this.render()}
  }catch(error){this.report(error)}}
  private click=(e:Event)=>{const b=(e.target as HTMLElement).closest<HTMLButtonElement>("button[data-finalize]");if(!b||b.disabled)return;const action=b.dataset.finalize,i=Number(b.dataset.index);if(action==="stop"){this.abort?.abort();this.status("Stopping… completed stages remain saved.");return}if(action==="focus"){this.focusPreview=!this.focusPreview;this.render();return}if(this.abort&&action!=="select-stage")return;try{
    if(action==="tool-settings")this.services.toolSettings?.(this.config.model)
    else if(action==="pick")this.services.pick(image=>void this.open({id:image.id,src:image.url,url:image.url,label:"Library artwork"}))
    else if(action==="current"){const image=this.services.current();if(image?.id)void this.open(image);else this.status("No current saved output.",true)}
    else if(action==="refresh")void this.refreshCapabilities()
    else if(action==="select-stage"){this.selected=i;this.render()}
    else if((action==="up"||action==="down"||action==="remove")&&!this.locked()){if(action==="remove")this.recipe.stages.splice(i,1);else{const to=i+(action==="up"?-1:1);[this.recipe.stages[i],this.recipe.stages[to]]=[this.recipe.stages[to],this.recipe.stages[i]];this.selected=to}this.selected=Math.min(this.selected,this.recipe.stages.length-1);this.render()}
    else if(action==="run")void this.execute(false)
    else if(action==="optimize-now")void this.optimizeNow()
    else if(action==="compare")void this.execute(true)
    else if(action==="lab"){this.lab=!this.lab;this.render()}
    else if(action==="draft"&&!this.candidates.length){this.config=finalizeConfig(this.services.draft());this.render()}
    else if(action==="edit"&&this.working)this.services.edit(this.working)
    else if(action==="reset"&&this.source){this.working=this.source;this.delivery=null;this.cursor=0;this.outputs=[];this.candidates=[];this.runConnection="";this.focusPreview=false;this.status("Chain reset · existing copies remain in Library");this.render()}
    else if(action==="preview"){this.working=this.outputs.find(o=>o.index===i)?.image||this.working;this.render()}
    else if(action==="latest"){this.working=this.delivery||this.outputs.at(-1)?.image||this.source;this.render()}
    else if(action==="candidate"){const candidate=this.candidates[i];if(!candidate)return;const index=this.next();this.recipe.stages[index]=finalizeStage({...this.recipe.stages[index],[this.comparisonField]:candidate.value});this.delivery=null;this.outputs.push({index,image:candidate.image});this.working=candidate.image;this.cursor=index+1;this.candidates=[];this.focusPreview=false;this.status("Candidate selected · continue the remaining chain");this.render();if(this.next()>=this.recipe.stages.length)void this.optimizeNow(this.recipe.optimizeWebp===true)}
    else if(action==="discard-lab"){this.candidates=[];this.focusPreview=false;this.status("Comparison cleared · candidate copies remain in Library");this.render()}
    else if(action==="save-recipe")void this.saveRecipe(false)
    else if(action==="delete-recipe")void this.saveRecipe(true)
  }catch(error){this.report(error)}}
  private async saveRecipe(remove:boolean){if(this.recipeBusy)return;const name=remove?this.recipe.name:window.prompt("Recipe name",this.recipe.name)?.trim();if(!name)return;if(remove&&!window.confirm(`Delete saved recipe ${name}?`))return;this.recipeBusy=true;this.render();try{this.saved=remove?await this.services.removeRecipe(name):await this.services.saveRecipe(finalizeRecipe({...this.recipe,name}));if(!remove)this.recipe.name=name;this.status(remove?"Saved recipe removed":"Recipe saved to your account")}catch(e){this.report(e)}finally{this.recipeBusy=false;this.render()}}
  private async optimizeNow(force=true){if(!this.working?.id||!this.services.optimize||this.abort)return;const controller=this.abort=new AbortController();this.status("Optimizing WebP…");this.render();try{if(!await this.finishDelivery(this.working,force,controller.signal)&&!force)this.status("Final artwork ready · original preserved")}catch(error){this.report(error)}finally{this.abort=null;this.render()}}
  private async finishDelivery(image:CurrentImage,force:boolean,signal:AbortSignal){
    if(!this.services.optimize)return false
    const result=await this.services.optimize(image,force,signal);signal.throwIfAborted()
    if(result.optimized){this.delivery=result.image;this.working=result.image;this.protect();this.status(`WebP ready${result.originalBytes&&result.encodedBytes?` · ${(result.originalBytes/1024).toFixed(0)} → ${(result.encodedBytes/1024).toFixed(0)} KiB`:""} · original preserved`);return true}
    if(force)this.status(result.reason==="not-smaller"?"Original is already smaller · retained":result.reason==="already-webp"?"Already WebP · retained":"No smaller WebP produced · original retained")
    return false
  }
  private async execute(compare:boolean){if(this.abort||!this.source||this.loadingSource||this.candidates.length)return;const index=this.next();if(index>=this.recipe.stages.length)return;const connection=this.services.connection();if(this.runConnection&&this.runConnection!==connection){this.status("Switch back to the original connection or reset the chain.",true);return}if(!connection||connection!==this.capabilityConnection){this.status("Refresh capabilities for the selected connection.",true);return}const source=this.outputs.at(-1)?.image||this.source;this.working=source;this.runConnection=connection;const controller=this.abort=new AbortController();this.render();try{
      if(compare){const stage=this.recipe.stages[index],issue=this.issue(stage);if(issue)throw new Error(issue);const values=this.comparisonValues.split(",").map(v=>v.trim()?Number(v):NaN),variants=finalizeComparison(stage,this.comparisonField,values);for(const [i,variant] of variants.entries()){controller.signal.throwIfAborted();this.status(`Render Lab · candidate ${i+1}/${variants.length}`);const progress=this.beginLiveStage(`Candidate ${i+1}/${variants.length} · ${FINALIZE_LABELS[variant.kind]}`,source,controller);const result=await this.services.run(source,variant,this.config,connection,controller.signal,progress);this.liveStage=null;controller.signal.throwIfAborted();this.candidates.push({image:result,value:variant[this.comparisonField]});this.working=result;this.protect();this.render()}this.focusPreview=true;this.status("Choose a candidate to continue")}
      else{this.delivery=null;let input=source;for(let i=index;i<this.recipe.stages.length;i++){const stage=this.recipe.stages[i];if(!stage.enabled){this.cursor=i+1;continue}controller.signal.throwIfAborted();this.selected=i;const issue=this.issue(stage);if(issue)throw new Error(`${FINALIZE_LABELS[stage.kind]}: ${issue}`);this.status(`Stage ${i+1} · ${FINALIZE_LABELS[stage.kind]}`);const progress=this.beginLiveStage(`Stage ${i+1} · ${FINALIZE_LABELS[stage.kind]}`,input,controller);const result=stage.kind==="despill"?await this.services.despill(input,stage,controller.signal,progress):await this.services.run(input,stage,this.config,connection,controller.signal,progress);this.liveStage=null;if(stage.kind!=="despill"||this.disposed)controller.signal.throwIfAborted();this.outputs.push({index:i,image:result});this.cursor=i+1;this.working=input=result;this.protect();this.render();controller.signal.throwIfAborted()}this.focusPreview=true;this.status("Final artwork ready · original preserved");await this.finishDelivery(input,this.recipe.optimizeWebp===true,controller.signal)}
    }catch(error){this.report(controller.signal.aborted?"Stopped · completed outputs remain saved":error)}finally{this.liveStage=null;this.abort=null;this.render()}}
  dispose(){this.liveStage=null;this.disposed=true;this.compareObserver?.disconnect();window.clearInterval(this.leaseTimer);this.protect(true);this.abort?.abort();this.sourceEpoch++;this.capabilityEpoch++;this.root.removeEventListener("click",this.click);this.root.removeEventListener("input",this.input);this.root.removeEventListener("change",this.change);this.root.replaceChildren()}
}
