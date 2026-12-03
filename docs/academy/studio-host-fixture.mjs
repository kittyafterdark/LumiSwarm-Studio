      if(message.type==='get_studio_update_notice'||message.type==='ack_studio_update_notice'){later({type:'studio_update_notice_result',requestId:message.requestId,data:{revision:UPDATE_NOTICE.revision,lastSeenUpdateNotice:UPDATE_NOTICE.revision}});return;}
      if(message.type==='load_cast_library' || message.type==='load_cast_presentation_library'){later({type:'cast_result',requestId:message.requestId,data:{...demoCast,chatId:'chat-1',backgroundJobs:[]}});return;}
      if(message.type==='load_cast_background_settings'){later({type:'cast_result',requestId:message.requestId,data:{model:'Anima Semi v1.0',connectionId:'swarm-1',connectionName:'Demo renderer',recipe:{width:1536,height:864,steps:32,cfg:4,sampler:'dpmpp_2m',scheduler:'beta57'}}});return;}
      if(message.type==='load_tool_settings'){const catalog=message.method?[{key:'referenceVae',label:'Reference VAE',choices:['qwen_image_vae.safetensors','alternate/qwen_image_vae.safetensors']},{key:'referenceTextEncoder',label:'Reference text encoder',choices:['qwen_3_06b_base.safetensors']}]:[{key:'vae',label:'VAE',choices:['qwen_image_vae','alternate/qwen_image_vae']}];later({type:'edit_result',requestId:message.requestId,data:{family:'anima',model:message.model,values:{},shared:{},catalog,diagnostic:'Simulated component inventory · practice only.'}});return;}
      if(message.type==='save_tool_settings'){later({type:'edit_result',requestId:message.requestId,data:{values:message.values}});return;}
      if(message.type==='postproduction_source'){later({type:'postproduction_result',requestId:message.requestId,data:demoRecord});return;}
      if(message.type==='postproduction_capabilities'){later({type:'postproduction_result',requestId:message.requestId,data:{samModels:['sam2.1_hiera_small.safetensors'],reference:true,referenceEnd:true,detectors:['bbox/face_yolov8m.pt'],upscalers:['Anime.pth'],background:'installed'}});return;}
      if(message.type==='finalize_recipes'){later({type:'postproduction_result',requestId:message.requestId,data:demoRecipes});return;}
      if(message.type==='load_stage_direction'){later({type:'stage_direction_result',requestId:message.requestId,data:{chatId:'chat-1',groupId:'academy-cast',groupName:'Café rehearsal',global:cleanStageDirection(null),cast:null,chat:null}});return;}
      if(message.type==='read_studio_diagnostics'){
        const lines=[{action:'provider-dispatch',atMs:1000,attemptId:'academy-attempt',stage:'general_generation'},{action:'provider-first-progress',atMs:1350,attemptId:'academy-attempt',stage:'general_generation',sinceDispatchMs:350}].map(row=>'[Swarm Studio timing] '+JSON.stringify(row));
        const reset=message.captureId!=='academy-practice'||!Number.isInteger(message.after)||message.after<0||message.after>lines.length;later({type:'studio_diagnostics_result',requestId:message.requestId,data:{available:true,captureId:'academy-practice',reset,lastSequence:lines.length,dropped:0,lines:lines.slice(reset?0:message.after)}});return;
      }
      if(message.type==='list_cast_genesis_jobs'){later({type:'cast_result',requestId:message.requestId,data:[]});return;}
      if(message.type==='load_expression_bank'){later({type:'expression_bank_result',requestId:message.requestId,data:[]});return;}
      if(message.type==='load_expression_enhance_options'){later({type:'postproduction_result',requestId:message.requestId,data:{mode:'model',factor:1,model:'Anime.pth'}});return;}
      if(message.type==='check_expression_upscale_model'){later({type:'postproduction_result',requestId:message.requestId,data:{status:'installed',mode:'model',model:'Anime.pth',available:1}});return;}
      if(message.type==='check_expression_background_model'){later({type:'postproduction_result',requestId:message.requestId,data:{status:'installed'}});return;}
      if(message.type==='load_cast_card_overrides'){later({type:'cast_card_overrides_result',requestId:message.requestId,chatId:message.chatId,data:{},preferences:{}});return;}
      // Never persist fixture changes or simulate destructive saves for README captures.
      if(/^(save|delete|bulk_delete|set|generate|optimize|commit)_/.test(message.type))return;
