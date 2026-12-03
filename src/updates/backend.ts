// Studio-only account preferences; deliberately independent of Workshop and package versions.
const UPDATE_NOTICE_PREFS_FILE="studio-update-notice-v1.json"
const updateNoticeWrites=new Map<string,Promise<unknown>>()
async function handleStudioUpdateNotice(type:string,requestId:string,payload:any,userId?:string):Promise<void>{
  if(!userId||!requestId)throw new Error("Studio announcements require an authenticated account and request.")
  if(type==="ack_studio_update_notice"&&payload.revision!==UPDATE_NOTICE.revision)throw new Error("Studio was updated. Reopen it before acknowledging these release notes.")
  const task=(updateNoticeWrites.get(userId)||Promise.resolve()).catch(()=>{}).then(async()=>{
    const stored=await spindle.userStorage.getJson(UPDATE_NOTICE_PREFS_FILE,{fallback:null,userId})
    if(stored!=null&&(!stored||typeof stored!=="object"||Array.isArray(stored)||(stored.lastSeenUpdateNotice!==undefined&&typeof stored.lastSeenUpdateNotice!=="string")))throw new Error("Studio announcement preferences could not be read.")
    let lastSeenUpdateNotice=stored?.lastSeenUpdateNotice||""
    if(type==="ack_studio_update_notice"&&lastSeenUpdateNotice!==UPDATE_NOTICE.revision){
      lastSeenUpdateNotice=UPDATE_NOTICE.revision
      await spindle.userStorage.setJson(UPDATE_NOTICE_PREFS_FILE,{...stored,lastSeenUpdateNotice},{userId})
    }
    spindle.sendToFrontend({type:"studio_update_notice_result",requestId,data:{revision:UPDATE_NOTICE.revision,lastSeenUpdateNotice}},userId)
  })
  updateNoticeWrites.set(userId,task)
  try{await task}finally{if(updateNoticeWrites.get(userId)===task)updateNoticeWrites.delete(userId)}
}
