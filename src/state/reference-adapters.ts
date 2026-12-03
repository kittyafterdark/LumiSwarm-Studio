// Explicit adapter choices. Existing saved Anima selections retain their meaning.
const REFERENCE_ADAPTERS = [
  {id:"anima",family:"anima",label:"Anima Ref Adapter",strength:4.5},
  {id:"anima-ipadapter",family:"anima",label:"Anima IP-Adapter · SigLIP2",strength:.65},
  {id:"illustrious",family:"illustrious",label:"Illustrious · IPAdapter PLUS",strength:.65},
  {id:"krea-identity",family:"krea",label:"Krea 2 · Identity Edit V2",strength:2},
  {id:"krea-reid",family:"krea",label:"Krea 2 · ReID",strength:1},
  {id:"krea-reference",family:"krea",label:"Krea 2 · Reference V11",strength:.2},
] as const
function referenceAdapterOptions(family: string) { return REFERENCE_ADAPTERS.filter(adapter=>adapter.family===family) }
function referenceAdapterMethod(value: unknown): string {
  return REFERENCE_ADAPTERS.some(adapter=>adapter.id===value) ? String(value) : "anima"
}

function cleanReferenceSettings(value:unknown):Record<string,any>{
  const raw=recipeRecord(value),result:Record<string,any>={}
  for(const key of ["referenceAdapterModel","referenceTextEncoder","referenceVae"] as const)if(typeof raw[key]==="string")result[key]=raw[key].trim().slice(0,500)
  if(typeof raw.referenceStrength==="number"&&Number.isFinite(raw.referenceStrength))result.referenceStrength=Math.max(0,Math.min(10,raw.referenceStrength))
  if(["keep the same subject","suggest the visual style","copy pose and layout","balanced"].includes(raw.referencePurpose))result.referencePurpose=raw.referencePurpose
  return result
}
