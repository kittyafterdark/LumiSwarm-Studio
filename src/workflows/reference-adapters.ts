// Reference graphs use the installed Comfy schema, with explicit family/node checks.
// Upstream contracts and test fixtures are documented in docs/reference-adapters.md.
async function withReferenceAdapter(input: JsonObject, source: {id:string;url:string}, userId?:string):Promise<JsonObject> {
  const method=referenceAdapterMethod(asRecord(input.parameters).referenceAdapter)
  if(method==="anima")return withAnimaReference(input,source,userId)
  if(method==="illustrious")return withIllustriousReference(input,source,userId)
  return withModernReference(input,source,method,userId)
}
async function withIllustriousReference(input:JsonObject,source:{id:string;url:string},userId?:string):Promise<JsonObject>{
  const connection=await getConnection(asString(input.connection_id),userId)
  const reference=await resolveVisualReferenceImage(source.id,source.url,userId)
  if(!reference)throw new Error("Could not read the reference image.")
  const token=await getMetadataToken(connection.id,userId),session=await getSession(connection,token,userId)
  const metadata=await corsJson(`${normalizeBaseUrl(connection.api_url)}/API/ListT2IParams`,{session_id:session},token,"IPAdapter discovery")
  const parameter=(Array.isArray(metadata.list)?metadata.list:[]).map(asRecord).find(item=>item.id==="useipadapter")
  const adapter=(Array.isArray(parameter?.values)?parameter.values:[]).map((value:any)=>typeof value==="string"?value:asString(value?.value||value?.name)).find((name:string)=>/^PLUS \(/i.test(name))
  if(!adapter)throw new Error("Install SDXL IPAdapter PLUS and its matching CLIP Vision weights in SwarmUI, or select Prompt only.")
  const parameters=asRecord(input.parameters),raw=parameters.rawRequestOverride?asRecord(JSON.parse(asString(parameters.rawRequestOverride))):{}
  if(raw.comfyworkflowraw||raw.comfyuicustomworkflow||raw.param_map)throw new Error("Clear the selected custom workflow before using reference conditioning.")
  return {...input,parameters:{...parameters,rawRequestOverride:JSON.stringify({...raw,promptimages:`data:${reference.mimeType};base64,${reference.data}`,useipadapter:adapter,ipadapterweight:finalizeNumber(parameters.referenceStrength,.65,0,2),ipadapterend:.8,ipadapterweighttype:"prompt is more important"})}}
}
async function withModernReference(input:JsonObject,source:{id:string;url:string},method:string,userId?:string):Promise<JsonObject>{
  const connection=await getConnection(asString(input.connection_id),userId)
  const parameters=graphComponentParameters(input,connection),parsed=parameters.rawRequestOverride?asRecord(JSON.parse(asString(parameters.rawRequestOverride))):{}
  const override=parsed.param_map?asRecord(parsed.param_map):parsed
  if(parameters.workflow||Object.keys(override).some(key=>/^comfy(?:uicustomworkflow|workflowraw)$/i.test(key)&&override[key]))throw new Error("Clear the selected custom workflow before using reference conditioning.")
  if(parameters.animaRefRefine===true)throw new Error("This reference method is for text-to-image. Use the existing Anima Ref Adapter for reference-assisted refinement.")
  const effectiveModel=asString(parameters.unet??asRecord(connection.default_parameters).unet).trim()||asString(input.model)||connection.model
  const family=await resolveEffectiveCompiler("auto",effectiveModel,connection,userId)
  const expected=method==="anima-ipadapter"?"anima":"krea"
  if(!family.known||!(expected==="anima"?family.family.startsWith("anima"):family.family==="krea"))throw new Error(`Select a recognized ${expected==="anima"?"Anima":"Krea 2"} checkpoint for this reference method.`)
  const reference=await resolveVisualReferenceImage(source.id,source.url,userId)
  if(!reference)throw new Error("Choose an accessible saved reference image.")
  const infos=new Map<string,JsonObject>()
  const info=async(name:string)=>{let found=infos.get(name);if(!found){found=await boundedStudioRead(()=>postNode(connection,name,userId));if(!Object.keys(found).length)throw new Error(`Install the required reference node: ${name}.`);infos.set(name,found)}return found}
  type Link=[string,number]
  const graph:Record<string,{class_type:string;inputs:JsonObject}>={}
  const node=(class_type:string,inputs:JsonObject):Link=>{const id=String(Object.keys(graph).length+1);graph[id]={class_type,inputs};return[id,0]}
  const installed=async(name:string,inputs:JsonObject,required:string[]=[]):Promise<Link>=>{
    const schema=await info(name),fields=postFields(schema)
    if(!postHas(schema,required))throw new Error(`Update ${name}: required reference ports are missing.`)
    const values:JsonObject={}
    for(const [key,field] of Object.entries(asRecord(asRecord(schema.input).required))){
      const spec=Array.isArray(field)?field:[],options=asRecord(spec[1])
      if(Object.hasOwn(options,"default"))values[key]=options.default
      else if(Array.isArray(spec[0])&&spec[0].length)values[key]=spec[0][0]
    }
    for(const [key,value] of Object.entries(inputs)){
      if(!Object.hasOwn(fields,key))throw new Error(`Update ${name}: input ${key} is unavailable.`)
      const choices=postChoices(schema,key)
      if(choices.length&&typeof value==="string"&&!choices.includes(value)&&!value.includes("${"))throw new Error(`Choose an installed ${key} for ${name}.`)
      values[key]=value
    }
    for(const key of Object.keys(asRecord(asRecord(schema.input).required)))if(!Object.hasOwn(values,key))throw new Error(`Unsupported ${name} input: ${key}.`)
    return node(name,values)
  }
  const file=async(name:string,key:string,requested:string,match:RegExp,strict=false)=>{
    const choices=postChoices(await info(name),key)
    const explicit=choices.includes(requested)?requested:requested.trim()
    if(explicit&&explicit!=="Automatic"){if(choices.includes(explicit)){if(strict&&!match.test(explicit))throw new Error("The selected adapter weights do not match this reference method.");return explicit;}throw new Error(`The selected ${key} is not installed: ${explicit}.`)}
    const matches=choices.filter(name=>match.test(name))
    if(matches.length===1)return matches[0]
    if(!matches.length)throw new Error(`Install matching ${key} weights for ${method}.`)
    throw new Error(`Multiple ${key} files match. Select the exact installed filename in Tool settings → Reference.`)
  }
  const tag=(name:string)=>`%%_COMFYFIXME_\${${name}}_ENDFIXME_%%`
  const image=node("SwarmLoadImageB64",{image_base64:"${init_image}"})
  const vaeName=await file("VAELoader","vae_name",asString(override.vae!==undefined?override.vae:parameters.referenceVae===null?"":parameters.referenceVae||parameters.vae),/qwen.*vae/i)
  const vae=await installed("VAELoader",{vae_name:vaeName},["vae_name"])
  const krea=expected==="krea"
  const clipName=await file("CLIPLoader","clip_name",asString(override.qwenmodel!==undefined?override.qwenmodel:parameters.referenceTextEncoder===null?"":parameters.referenceTextEncoder||parameters.qwenModel),krea?/qwen3[-_]?vl/i:/qwen[_-]?3[_-]?0?6b/i)
  let clip=await installed("CLIPLoader",{clip_name:clipName,type:krea?"krea2":"stable_diffusion",device:"default"},["clip_name","type"])
  const gguf=/\.gguf$/i.test(effectiveModel),loader=gguf?"UnetLoaderGGUF":"UNETLoader"
  let model=await installed(loader,{unet_name:"${model}",...(!gguf?{weight_dtype:"default"}:{})},["unet_name"])
  const list=(value:unknown)=>Array.isArray(value)?value.map(String):asString(value).split(",").filter(Boolean)
  const loras=list(override.loras??parameters.loras),weights=list(override.loraweights??parameters.loraWeights)
  const adapterWeight=asString(parameters.referenceAdapterModel)
  const dedicated=method==="krea-identity"?/krea2_identity_edit_v2(?:_r(?:64|128))?(?:\.safetensors)?$/i:method==="krea-reid"?/krea2_reid_rank32(?:\.safetensors)?$/i:null
  for(const [index,name] of loras.entries()){
    if(!name.trim()||dedicated?.test(name.split(/[\\/]/).pop()||""))continue
    if(/^(?:krea2_(?:identity_edit|general_edit|reid)|anima_ref_adapter)/i.test(name.split(/[\\/]/).pop()||""))throw new Error("Remove other functional reference-adapter weights from the LoRA stack. Choose one reference method.")
    const strength=Number.parseFloat(weights[index]||"1")
    model=await installed("LoraLoader",{model,clip,lora_name:name.trim(),strength_model:Number.isFinite(strength)?strength:1,strength_clip:Number.isFinite(strength)?strength:1},["model","clip","lora_name"]);clip=[model[0],1]
  }
  let positive:Link,negative:Link
  const latent=node(method==="krea-identity"?"EmptySD3LatentImage":"EmptyLatentImage",{width:tag("width"),height:tag("height"),batch_size:1})
  if(method==="anima-ipadapter"){
    const name=await file("AnimaIPAdapterLoader","ip_adapter_name",adapterWeight,/\.safetensors$/i)
    const adapter=await installed("AnimaIPAdapterLoader",{ip_adapter_name:name,auto_download:false},["ip_adapter_name","auto_download"])
    model=await installed("AnimaIPAdapterApply",{model,ip_adapter:adapter,ref_image:image,strength:finalizeNumber(parameters.referenceStrength,.65,0,2)},["model","ip_adapter","ref_image","strength"])
    positive=node("CLIPTextEncode",{clip,text:"${prompt}"});negative=node("CLIPTextEncode",{clip,text:"${negative_prompt}"})
  }else if(method==="krea-identity"){
    const name=await file("LoraLoaderModelOnly","lora_name",adapterWeight,/krea2_identity_edit_v2(?:_r(?:64|128))?\.safetensors$/i,true)
    model=await installed("LoraLoaderModelOnly",{model,lora_name:name,strength_model:1},["model","lora_name","strength_model"])
    model=await installed("Krea2EditModelPatch",{model,source_latent:node("VAEEncode",{pixels:image,vae}),vae,source_image:image,target_latent:latent,ref_boost:finalizeNumber(parameters.referenceStrength,2,0,10),fit_mode:"fit",ref_position:"beside (right of target)"},["model","source_latent","target_latent","ref_position"])
    positive=await installed("Krea2EditGroundedEncode",{clip,prompt:"${prompt}",image,grounding_px:768},["clip","prompt","image"])
    negative=await installed("Krea2EditGroundedEncode",{clip,prompt:"${negative_prompt}",image,grounding_px:768},["clip","prompt","image"])
  }else if(method==="krea-reid"){
    const name=await file("LoraLoaderModelOnly","lora_name",adapterWeight,/krea2_reid_rank32\.safetensors$/i,true)
    model=await installed("LoraLoaderModelOnly",{model,lora_name:name,strength_model:1},["model","lora_name","strength_model"])
    model=await installed("Krea2OstrisEditModelPatch",{model,kv_cache:true},["model","kv_cache"])
    const scaled=await installed("ImageScaleToTotalPixels",{image,upscale_method:"area",megapixels:.140625,resolution_steps:16},["image","megapixels"])
    const encode=async(prompt:string)=>installed("TextEncodeKrea2OstrisEdit",{clip,vae,prompt,image1:scaled},["clip","prompt","vae","image1"])
    positive=await installed("FluxKontextMultiReferenceLatentMethod",{conditioning:await encode("${prompt}"),reference_latents_method:"index_timestep_zero"},["conditioning","reference_latents_method"])
    negative=await installed("FluxKontextMultiReferenceLatentMethod",{conditioning:await encode("${negative_prompt}"),reference_latents_method:"index_timestep_zero"},["conditioning","reference_latents_method"])
  }else{
    const purpose=asString(parameters.referencePurpose)||"keep the same subject"
    const card=await installed("KGKrea2ImageGuideCardV11",{"Reference image":image,"How strongly this image guides":finalizeNumber(parameters.referenceStrength,.2,0,3),"Use image for":purpose},["Reference image","How strongly this image guides","Use image for"])
    positive=await installed("KGTextEncodeKreaImageReferencesV11",{"Krea CLIP":clip,"Final image prompt":"${prompt}","Reference 1 guide card":card},["Krea CLIP","Final image prompt","Reference 1 guide card"])
    negative=await installed("KGTextEncodeKreaImageReferencesV11",{"Krea CLIP":clip,"Final image prompt":"${negative_prompt}"},["Krea CLIP","Final image prompt"])
    model=await installed("ModelSamplingAuraFlow",{model,shift:3.14},["model","shift"])
  }
  const samples=node("KSampler",{model,positive,negative,latent_image:latent,denoise:1,seed:tag("seed"),steps:tag("steps"),cfg:tag("cfg_scale"),sampler_name:krea?"${sampler:euler}":"${sampler:er_sde}",scheduler:"${scheduler:simple}",...(method==="krea-reid"?{steps:8,cfg:1,sampler_name:"euler",scheduler:"simple"}:{})})
  node("SaveImage",{images:node("VAEDecode",{samples,vae}),filename_prefix:"${prefix}"})
  delete override.initimage;delete override.initimagecreativity
  return {...input,parameters:{...parameters,...(method==="krea-reid"?{steps:8,cfgScale:1,sampler:"euler",scheduler:"simple"}:{}),referenceImages:[reference],resolvedSourceImages:undefined,rawRequestOverride:JSON.stringify({...override,comfyworkflowraw:JSON.stringify(graph)})}}
}
