const TOOL_SETTINGS_FILE = "studio-tool-settings-v1.json"
async function readToolSettings(userId?:string):Promise<ToolSettingsStore>{
  return cleanToolSettings(await spindle.userStorage.getJson(TOOL_SETTINGS_FILE,{fallback:null,userId}))
}
async function toolIdentity(connection:SwarmConnection,model:string,userId?:string){
  const checkpoint=model||connection.model
  if(!checkpoint)throw new Error("Choose a checkpoint for tool settings.")
  const result=await resolveEffectiveCompiler("auto",checkpoint,connection,userId)
  return {model:checkpoint,family:toolFamilyKey(checkpoint,result.family,result.known),diagnostic:result.diagnostic}
}
function toolRawOverride(parameters:JsonObject):JsonObject {
  try{const raw=asRecord(JSON.parse(asString(parameters.rawRequestOverride)||"{}"));return raw.param_map?asRecord(raw.param_map):raw}catch{return {}}
}
async function resolveStudioToolInput(input:JsonObject,scope:ToolScope,userId?:string,explicit=asRecord(input.parameters),method="",snapshot?:ToolSettingsStore):Promise<JsonObject>{
  const store=snapshot||await readToolSettings(userId)
  const connectionId=asString(input.connection_id)
  if(!store.entries.some(e=>e.connectionId===connectionId&&(e.scope==="shared"||e.scope===scope)))return input
  const parameters=asRecord(input.parameters),raw=toolRawOverride(parameters)
  // Explicit custom workflows own their loader graph. Do not inject settings.
  if(parameters.workflow||Object.keys(raw).some(key=>/^comfy(?:uicustomworkflow|workflowraw)$/i.test(key)&&raw[key]))return input
  const connection=await getConnection(connectionId,userId)
  const model=asString(parameters.unet??asRecord(connection.default_parameters).unet).trim()||asString(input.model)||connection.model
  const identity=await toolIdentity(connection,model,userId)
  const native=method&&method!=="illustrious"?{}:{...toolValuesFor(store,connectionId,identity.family,"shared"),...toolValuesFor(store,connectionId,identity.family,scope)}
  const reference=method?{...toolValuesFor(store,connectionId,identity.family,"shared",method),...toolValuesFor(store,connectionId,identity.family,scope,method)}:{}
  return {...input,parameters:applyToolValues(parameters,explicit,{...native,...reference})}
}
// Native connection defaults are merged by Lumiverse *after* Studio builds
// custom graphs. Recover only the legacy native component fallbacks here;
// reference-specific choices, including explicit Automatic, remain authoritative.
function graphComponentParameters(input:JsonObject,connection:SwarmConnection):JsonObject {
  const parameters={...asRecord(input.parameters)},defaults=asRecord(connection.default_parameters)
  for(const key of ["vae","qwenModel"])if((parameters[key]===undefined||parameters[key]==="")&&defaults[key]!==undefined)parameters[key]=defaults[key]
  return parameters
}
// Native Swarm AutomaticVAE is a separate boolean, not a model filename.
// Keep existing raw overrides authoritative and never rewrite custom graphs.
function applyNativeAutomaticVae(parameters:JsonObject,defaults:JsonObject={}):void {
  if(parameters.vae!==null||parameters.workflow||defaults.workflow)return
  let raw:JsonObject
  try{raw=asRecord(JSON.parse(asString(parameters.rawRequestOverride??defaults.rawRequestOverride)||"{}"))}catch{return}
  const mapped=raw.param_map?asRecord(raw.param_map):raw
  if(Object.keys(mapped).some(key=>/^comfy(?:uicustomworkflow|workflowraw)$/i.test(key)&&mapped[key]))return
  if(Object.keys(mapped).some(key=>/^(?:vae|automaticvae)$/i.test(key)))return
  parameters.rawRequestOverride=JSON.stringify(raw.param_map?{...raw,param_map:{...mapped,automaticvae:true}}:{...raw,automaticvae:true})
}
function exactToolChoices(values:unknown):string[]{
  // Preserve full paths, case and spelling; basenames can be ambiguous.
  return Array.isArray(values)?[...new Set(values.filter((v):v is string=>typeof v==="string"&&v.length>0&&v.length<=1000))]:[]
}
async function nativeToolCatalog(connection:SwarmConnection,userId?:string):Promise<ToolChoice[]>{
  const fields=Object.entries(TOOL_NATIVE_COMPONENTS) as [keyof typeof TOOL_NATIVE_COMPONENTS,typeof TOOL_NATIVE_COMPONENTS[keyof typeof TOOL_NATIVE_COMPONENTS]][]
  try{
    if(!spindle.permissions.has("cors_proxy"))throw new Error("Grant CORS Proxy permission to discover Swarm components.")
    const token=await getMetadataToken(connection.id,userId),session=await getSession(connection,token,userId)
    const data=await boundedStudioRead(()=>corsJson(`${normalizeBaseUrl(connection.api_url)}/API/ListT2IParams`,{session_id:session},token,"component discovery"))
    const params=Array.isArray(data.list)?data.list.map(asRecord):[],models=asRecord(data.models)
    return fields.map(([key,field])=>{
      const param=params.find(p=>p.id===field.id)
      if(!param)return {key,label:field.label,choices:[],error:"Parameter not advertised by this Swarm account."}
      const files=models[asString(param.subtype)||field.subtype]
      const choices=exactToolChoices(Array.isArray(param.values)?param.values:Array.isArray(files)?files.map(row=>Array.isArray(row)?row[0]:row):[]).filter(name=>name!=="None")
      return {key,label:field.label,choices,...(!choices.length?{error:"No installed files advertised."}:{})}
    })
  }catch(error){return fields.map(([key,field])=>({key,label:field.label,choices:[],error:error instanceof Error?error.message:String(error)}))}
}
async function referenceToolCatalog(connection:SwarmConnection,method:string,userId?:string,family=""):Promise<ToolChoice[]>{
  const fields:{key:ToolComponentKey;node:string;port:string;filter?:RegExp}[]=[]
  if(method==="detailer"){if(family==="anima"||family==="illustrious")fields.push({key:"detailerVae",node:"VAELoader",port:"vae_name"});if(family==="anima")fields.push({key:"detailerTextEncoder",node:"CLIPLoader",port:"clip_name"})}
  else if(method&&method!=="illustrious")fields.push({key:"referenceVae",node:"VAELoader",port:"vae_name"},{key:"referenceTextEncoder",node:"CLIPLoader",port:"clip_name"})
  if(method==="anima-ipadapter")fields.push({key:"referenceAdapterModel",node:"AnimaIPAdapterLoader",port:"ip_adapter_name"})
  if(method==="krea-identity")fields.push({key:"referenceAdapterModel",node:"LoraLoaderModelOnly",port:"lora_name",filter:/krea2_identity_edit_v2(?:_r(?:64|128))?\.safetensors$/i})
  if(method==="krea-reid")fields.push({key:"referenceAdapterModel",node:"LoraLoaderModelOnly",port:"lora_name",filter:/krea2_reid_rank32\.safetensors$/i})
  return Promise.all(fields.map(async({key,node,port,filter})=>{
    const labels={...TOOL_REFERENCE_COMPONENTS,...TOOL_DETAILER_COMPONENTS};const label=labels[key as keyof typeof labels]
    try{const info=await boundedStudioRead(()=>postNode(connection,node,userId)),field=postFields(info)[port];let choices=exactToolChoices(Array.isArray(field)?Array.isArray(field[0])?field[0]:asRecord(field[1]).options:[]);if(filter)choices=choices.filter(v=>filter.test(v));return {key,label,choices,...(!choices.length?{error:`No choices reported by ${node}.${port}.`}:{})}}
    catch(error){return {key,label,choices:[],error:error instanceof Error?error.message:String(error)}}
  }))
}
async function loadStudioToolView(payload:JsonObject,userId?:string):Promise<ToolSettingsView>{
  const connection=await getConnection(asString(payload.connectionId),userId),identity=await toolIdentity(connection,asString(payload.model),userId),scope=toolScope(payload.scope),method=toolMethod(payload.method)
  const [store,catalog]=await Promise.all([readToolSettings(userId),method?referenceToolCatalog(connection,method,userId,identity.family):nativeToolCatalog(connection,userId)])
  return {...identity,values:toolValuesFor(store,connection.id,identity.family,scope,method),shared:toolValuesFor(store,connection.id,identity.family,"shared",method),catalog}
}
async function saveStudioToolView(payload:JsonObject,userId?:string):Promise<{values:ToolValues}>{
  const connection=await getConnection(asString(payload.connectionId),userId),identity=await toolIdentity(connection,asString(payload.model),userId),scope=toolScope(payload.scope),method=toolMethod(payload.method)
  if(identity.family!==payload.family)throw new Error("Checkpoint architecture changed. Reload settings before saving.")
  if(payload.scope!==scope||payload.method!==method)throw new Error("Invalid tool settings scope or reference method.")
  const values=cleanToolValues(payload.values,method),baseline=cleanToolValues(payload.baseline,method)
  const changed=toolKeys(method).filter(key=>typeof values[key]==="string"&&values[key]!==baseline[key])
  if(changed.length){const catalog=method?await referenceToolCatalog(connection,method,userId,identity.family):await nativeToolCatalog(connection,userId);for(const key of changed){if(!catalog.find(field=>field.key===key)?.choices.includes(values[key]!))throw new Error(`Selected ${key} is no longer an advertised installed filename. Refresh components.`)}}
  return withTaggedMessageFinalizeLock(`studio-tool-settings:${userId||"default"}`,async()=>{
    const store=await readToolSettings(userId),current=toolValuesFor(store,connection.id,identity.family,scope,method)
    // Optimistic check avoids stomping another tab's edit of the same scope.
    if(toolKeys(method).some(key=>current[key]!==baseline[key]))throw new Error("Tool settings changed in another window. Reload before saving.")
    await spindle.userStorage.setJson(TOOL_SETTINGS_FILE,mergeToolSettings(store,connection.id,identity.family,scope,method,values),{userId})
    return {values}
  })
}

async function chooseGraphComponent(connection:SwarmConnection,node:string,port:string,value:unknown,pattern:RegExp,userId?:string,destination="Reference"):Promise<string>{
  const choices=postChoices(await boundedStudioRead(()=>postNode(connection,node,userId)),port)
  if(typeof value==="string"&&value){if(choices.includes(value))return value;throw new Error(`The selected ${port} is not installed: ${value}. Choose a file in Tool settings → ${destination}.`)}
  const matches=choices.filter(name=>pattern.test(name));if(matches.length===1)return matches[0]
  throw new Error(matches.length?`Multiple ${port} files match. Choose an exact installed filename in Tool settings → ${destination}.`:`Install matching ${port} weights, then refresh Tool settings → ${destination}.`)
}
