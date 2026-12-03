// Sparse account-scoped component overrides. Missing = inherit; null = automatic.
// A reference graph's loader choices are deliberately separate from native Swarm filenames.
const TOOL_SCOPES = ["shared","generate","quick_create","inline","edit","finalize","expressions","backgrounds","genesis"] as const
type ToolScope = typeof TOOL_SCOPES[number]
const TOOL_NATIVE_COMPONENTS = {
  vae: {id:"vae",label:"VAE",subtype:"VAE"},
  clipLModel: {id:"cliplmodel",label:"CLIP-L",subtype:"Clip"},
  clipGModel: {id:"clipgmodel",label:"CLIP-G",subtype:"Clip"},
  t5XXLModel: {id:"txxlmodel",label:"T5-XXL",subtype:"Clip"},
  qwenModel: {id:"qwenmodel",label:"Qwen encoder",subtype:"Clip"},
  mistralModel: {id:"mistralmodel",label:"Mistral encoder",subtype:"Clip"},
  gemmaModel: {id:"gemmamodel",label:"Gemma encoder",subtype:"Clip"},
  llamaModel: {id:"llamamodel",label:"LLaMA encoder",subtype:"Clip"},
} as const
const TOOL_REFERENCE_COMPONENTS = {referenceVae:"Reference VAE",referenceTextEncoder:"Reference text encoder",referenceAdapterModel:"Adapter weights"} as const
const TOOL_DETAILER_COMPONENTS = {detailerVae:"Detailer VAE",detailerTextEncoder:"Detailer text encoder"} as const
type ToolComponentKey = keyof typeof TOOL_NATIVE_COMPONENTS | keyof typeof TOOL_REFERENCE_COMPONENTS | keyof typeof TOOL_DETAILER_COMPONENTS
type ToolValues = Partial<Record<ToolComponentKey,string|null>>
interface ToolSettingsEntry {connectionId:string;family:string;scope:ToolScope;method:string;values:ToolValues}
interface ToolSettingsStore {version:1;entries:ToolSettingsEntry[]}
interface ToolChoice {key:ToolComponentKey;label:string;choices:string[];error?:string}
interface ToolSettingsView {family:string;model:string;values:ToolValues;shared:ToolValues;catalog:ToolChoice[];diagnostic:string}
function toolScope(value:unknown):ToolScope {return TOOL_SCOPES.includes(value as ToolScope)?value as ToolScope:"generate"}
function toolMethod(value:unknown):string {return value==="detailer"||REFERENCE_ADAPTERS.some(adapter=>adapter.id===value)?String(value):""}
function toolKeys(method:string):ToolComponentKey[] {
  if(!method)return Object.keys(TOOL_NATIVE_COMPONENTS) as ToolComponentKey[]
  if(method==="detailer")return ["detailerVae","detailerTextEncoder"]
  if(method==="illustrious")return [] // native Swarm IPAdapter uses the native component path
  return ["referenceVae","referenceTextEncoder",...(["anima-ipadapter","krea-identity","krea-reid"].includes(method)?["referenceAdapterModel" as const]:[])]
}
function cleanToolValues(value:unknown,method:string):ToolValues {
  const raw=recipeRecord(value),result:ToolValues={}
  for(const key of toolKeys(method)){
    const field=raw[key]
    if(field===null)result[key]=null
    else if(typeof field==="string"&&field.trim()&&field.length<=1000&&!/[\u0000-\u001f]/.test(field))result[key]=field
  }
  return result
}
function cleanToolSettings(value:unknown):ToolSettingsStore {
  const raw=recipeRecord(value),entries:ToolSettingsEntry[]=[]
  if(raw.version!==1||!Array.isArray(raw.entries))return {version:1,entries}
  for(const row of raw.entries.slice(0,1000)){
    const item=recipeRecord(row),connectionId=item.connectionId,family=item.family,scope=item.scope,method=toolMethod(item.method)
    if(typeof connectionId!=="string"||!connectionId||connectionId.length>200||typeof family!=="string"||!family||family.length>600||!TOOL_SCOPES.includes(scope as ToolScope)||item.method!==method)continue
    const values=cleanToolValues(item.values,method)
    if(Object.keys(values).length)entries.push({connectionId,family,scope:scope as ToolScope,method,values})
  }
  return {version:1,entries}
}
function toolValuesFor(store:ToolSettingsStore,connectionId:string,family:string,scope:ToolScope,method=""):ToolValues {
  return store.entries.find(e=>e.connectionId===connectionId&&e.family===family&&e.scope===scope&&e.method===method)?.values||{}
}
function mergeToolSettings(store:ToolSettingsStore,connectionId:string,family:string,scope:ToolScope,method:string,changes:ToolValues):ToolSettingsStore {
  const entries=store.entries.filter(e=>!(e.connectionId===connectionId&&e.family===family&&e.scope===scope&&e.method===method))
  const values=cleanToolValues(changes,method)
  if(Object.keys(values).length)entries.push({connectionId,family,scope,method,values})
  if(entries.length>1000)throw new Error("Too many tool settings scopes. Reset unused overrides first.")
  return {version:1,entries}
}
function applyToolValues(parameters:Record<string,unknown>,explicit:Record<string,unknown>,values:ToolValues):Record<string,unknown>{
  const result={...parameters}
  for(const [key,value] of Object.entries(values)){
    // Empty legacy text inputs mean inherit, not an explicit reset. A null
    // stored in a resolved snapshot is intentional and survives retries.
    if(explicit[key]===null||(typeof explicit[key]==="string"&&String(explicit[key]).trim()))continue
    result[key]=value
  }
  return result
}
function toolFamilyKey(model:string,family:string,known:boolean):string {
  if(!known)return `checkpoint:${model}`
  if(family.startsWith("anima"))return "anima"
  if(family.startsWith("moss"))return "moss"
  return family
}
