// Account-scoped tutorial preferences. No live image, generation, Cast or chat operations.
const ACADEMY_PREFS_FILE="studio-academy-v1.json"
const ACADEMY_CHUNK_SIZE=96*1024
const academyPreferenceWrites=new Map<string,Promise<unknown>>()
function withAcademyPreferenceLock<T>(userId:string,work:()=>Promise<T>):Promise<T>{
  const task=(academyPreferenceWrites.get(userId)||Promise.resolve()).catch(()=>{}).then(work)
  academyPreferenceWrites.set(userId,task)
  return task.finally(()=>{if(academyPreferenceWrites.get(userId)===task)academyPreferenceWrites.delete(userId)})
}
async function academyPreferences(userId:string,patch?:{dismissed?:boolean;completedLesson?:AcademyLessonId}):Promise<AcademyPreferences>{
  return withAcademyPreferenceLock(userId,async()=>{
    const current=cleanAcademyPreferences(await spindle.userStorage.getJson(ACADEMY_PREFS_FILE,{fallback:null,userId}))
    if(!patch)return current
    const next=cleanAcademyPreferences({dismissed:patch.dismissed??current.dismissed,completed:patch.completedLesson?[...current.completed,patch.completedLesson]:current.completed})
    if(next.dismissed!==current.dismissed||next.completed.length!==current.completed.length)await spindle.userStorage.setJson(ACADEMY_PREFS_FILE,next,{userId})
    return next
  })
}
async function handleAcademyMessage(type:string,requestId:string,payload:any,userId?:string):Promise<void>{
  if(!userId||!requestId)throw new Error("Academy requires an authenticated account and request.")
  if(type==="academy_document_chunk"){
    const key:unknown=payload.document
    if(key!=="studio"&&key!=="theater")throw new Error("Unknown Academy practice document.")
    const packed=ACADEMY_PACKED_DOCUMENTS[key]
    const offset=payload.offset
    if(!Number.isSafeInteger(offset)||offset<0||offset>=packed.length||offset%ACADEMY_CHUNK_SIZE!==0)throw new Error("Invalid Academy document offset.")
    spindle.sendToFrontend({type:"academy_result",requestId,data:{document:key,offset,total:packed.length,chunk:packed.slice(offset,offset+ACADEMY_CHUNK_SIZE)}},userId)
    return
  }
  let patch:undefined|{dismissed?:boolean;completedLesson?:AcademyLessonId}
  if(type==="set_academy_preferences"){
    if(typeof payload.dismissed!=="boolean"&&!academyLessonId(payload.completedLesson))throw new Error("Invalid Academy preference change.")
    patch={}
    if(typeof payload.dismissed==="boolean")patch.dismissed=payload.dismissed
    if(academyLessonId(payload.completedLesson))patch.completedLesson=payload.completedLesson
  }
  const data=await academyPreferences(userId,patch)
  spindle.sendToFrontend({type:"academy_result",requestId,data},userId)
}
