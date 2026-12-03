// The production Studio is running against the same isolated fixture used by the
// README captures. Steps demonstrate real controls; provider work is never run.
// This is a guided presentation, not an exercise that requires live generation.
const academyBridge=window.spindleSandbox;
const $=(s,root=document)=>root.shadowRoot?.querySelector(s)||root.querySelector(s);
const visible=el=>!!(el&&el.isConnected&&el.getClientRects().length&&el.getBoundingClientRect().width>0&&getComputedStyle(el).visibility!=='hidden');
async function waitFor(selector,root=document){
  for(let i=0;i<160;i++){const matches=[...root.querySelectorAll(selector)];const target=matches.find(visible);if(target)return target;await new Promise(r=>setTimeout(r,25));}
  throw new Error('The demo control is not available: '+selector);
}
const click=async(s,root=document)=>{const el=await waitFor(s,root);if(el.disabled)throw new Error('The demo control is disabled: '+s);el.click();return el;};
const settle=()=>new Promise(r=>setTimeout(r,80));
const motion=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause=ms=>new Promise(r=>setTimeout(r,motion()?ms:0));
let lessonId='',index=0,steps=[],overlay=null,mount=null,observer=null,currentTarget=null,raf=0,busy=false,initialOpen=true,closed=false;
let restoreInert=[],targetSelector='',structureObserver=null;
const focusRow=target=>target.closest('.ss-settings-toggle,.ss-stage-toggle,.ss-config-field,.ss-parser-field,.ss-field')||target;
function setPracticeWorkspaceVisible(shown){
  const host=$('.host-modal');if(host)host.hidden=!shown;
  // Production mobile Studio portals this root out of the host modal.
  const fullscreen=$('.ss-fullscreen-root');if(fullscreen)fullscreen.hidden=!shown;
  window.academyPracticePlayer?.setStudioOpen(shown);
}
const controlRoot=()=>[...document.querySelectorAll('dialog[open]')].at(-1)||document.body;
function cleanOverlay(){cancelAnimationFrame(raf);structureObserver?.disconnect();structureObserver=null;targetSelector='';observer?.disconnect();observer=null;currentTarget=null;overlay?.remove();overlay=null;for(const item of restoreInert)item.inert=false;restoreInert=[];}
async function closeNested(){
  const tools=$('.ss-tool-settings[open]');if(tools)tools.close();
  const expression=$('.ss-expression-dialog[open]');if(expression)expression.close();
  const cast=$('#ss-cast-dialog[open]');if(cast){const b=$('[data-cast-action=close-dialog]',cast);if(b)b.click();else cast.close();}
  const library=$('[data-role=output-library]');if(visible(library))demoStudio.closeOutputLibrary();
  const inspector=$('[data-role=inspector]');if(visible(inspector))demoStudio.closeInspector?.();
  demoStudio.closeConfigPopover?.();
  demoStudio.closeNewFolderModal?.();demoStudio.closeVisualProfile?.();
  await settle();
}
async function view(name){setPracticeWorkspaceVisible(true);await closeNested();await click(`[data-action=studio-view][data-view=${name}]`);await settle();}
async function cast(){await view('cast');if(!visible($('.workspace-head')))await click('.cast-card[data-id=academy-cast]');await waitFor('.member-profile');}
async function backgrounds(){await cast();await click('[data-cast-action=backgrounds]');await waitFor('.cast-background-tile');}
async function variants(){await backgrounds();await click('[data-cast-action=background-variants]');await waitFor('.cast-location-variant');}
async function expression(stage){
  await cast();demoStudio.openFolderExpressions({member:demoCast.members.find(m=>m.id==='mina'),save:async()=>{},publish:async()=>{}});
  const dialog=await waitFor('.ss-expression-dialog[open]');
  if(stage)await click(`.ss-expression-step[aria-label="${stage}"]`,dialog);
  await settle();
}
async function edit(tool){
  await view('edit');
  demoSelect('katsuki-neutral');demoStudio.openArtworkEditor(demoStudio.state.currentImage);
  await waitFor('.ss-edit-surface:not([hidden])');
  for(let i=0;i<160&&$('.ss-edit-workspace')?.dataset.editBusy==='true';i++)await settle();
  if(tool==='layers'){
    if($('[data-drawer=layers]').getAttribute('aria-expanded')!=='true')await click('[data-drawer=layers]');
  }else if(tool)await click(`[data-tool=${tool}]`);
  await settle();
}
async function finalize(){
  // Reuse the already-open workspace across adjacent steps. Saved option values
  // are indexes (saved:N), not recipe names. Do not burn the polling deadline.
  if(visible($('[data-finalize=recipe]')))return;
  await closeNested();demoSelect('mina');demoStudio.openFinalize(demoStudio.state.currentImage);await waitFor('[data-finalize=recipe]');
  let select,opt;for(let i=0;i<160;i++){select=$('[data-finalize=recipe]');opt=[...select.options].find(o=>o.textContent==='Portrait finishing');if(opt&&!select.disabled)break;await new Promise(r=>setTimeout(r,20));}
  if(!opt||select.disabled)throw new Error('The demo finishing recipe did not load.');select.value=opt.value;select.dispatchEvent(new Event('change',{bubbles:true}));await settle();
}
async function library(folder){
  await closeNested();demoStudio.openLibrary();await waitFor('[data-folder-id="__studio_expression_folders__"]');
  if(folder){await click('[data-folder-id="__studio_expression_folders__"]');await click('[data-folder-id="cast:academy-mina"]');await waitFor('[data-role=library-usage]');}
}
async function lore(detail){
  await view('lore');if(visible($('[data-action=lore-back]')))await click('[data-action=lore-back]');await waitFor('[data-role=visual-lore-directory]');
  if(detail){const row=await waitFor('[data-action=lore-select-entry], [data-action=select-visual-lore-entry], [data-role=visual-lore-directory] button');row.click();await waitFor('[data-role=visual-lore-positive]');}
}
async function stylePane(pane){await view('styles');const mobile=$(`[data-action=mobile-tab][data-tab=${pane}]`);if(visible(mobile))await click(`[data-action=mobile-tab][data-tab=${pane}]`);await settle();}
async function loraFolders(){await stylePane('loras');if(!visible($('[data-role=lora-folder-sidebar]')))await click('[data-action=toggle-lora-folders]');}
async function nativeVisuals(){await visuals(false);$('[data-role=lumiverse-character-preset]').closest('details').open=true;for(let i=0;i<160&&!$('[data-role=lumiverse-character-preset] option[value=academy-character-preset]');i++)await new Promise(r=>setTimeout(r,20));if(!$('[data-role=lumiverse-character-preset] option[value=academy-character-preset]'))throw new Error('Demo preset did not load.');await settle();}
async function folderCreate(){await library(false);await click('[data-action=create-output-folder]');}
async function folderStyle(){await library(false);await click('[data-folder-id="character:char-1"]');await click('[data-action=open-visual-profile]');$('[data-role=base-recipe-style]').closest('details').open=true;await settle();}
async function genesis(){if(visible($('.cast-genesis-form')))return;await cast();await click('[data-cast-action=genesis]');await waitFor('.cast-genesis-form');}
async function visuals(persona){await view('visuals');await click(`[data-visual-tab=${persona?'persona':'character'}]`);await waitFor(`[data-role=${persona?'persona-positive':'character-positive'}]`);}
async function settings(tab){const tools=$('.ss-tool-settings[open]');if(tools)tools.close();if(!visible($('[data-role=config-popover]'))){await view('generate');demoStudio.openConfigPopover?.();if(!visible($('[data-role=config-popover]'))){const b=$('[data-action=toggle-config]')||$('[data-action=toggle-settings]');if(b)b.click();}}const button=$(`[data-action=settings-tab][data-settings-tab=${tab}]`);if(button?.dataset.active!=='true')await click(`[data-action=settings-tab][data-settings-tab=${tab}]`);await settle();}
const step=(title,text,target,prepare,mood='investigate')=>({title,text,target,prepare,mood});
const lessons={
  styles:[
    step('A Style is reusable art direction','Choose or create a named Style. It adds a consistent aesthetic without rewriting each scene prompt.','[data-role=render-style]',()=>stylePane('style')),
    step('Build the look','Combine positive and negative prompt additions with a LoRA stack. Checkpoint and rendering overrides are optional.','[data-role=style-positive]',async()=>{await stylePane('style');$('[data-role=style-name]').value='CafÃ© warmth';$('[data-role=style-positive]').value='warm sunlight, expressive anime linework';}),
    step('Browse the LoRA folders','Use the folder toggle to browse the rendererâ€™s LoRA directory tree. Search and sorting help find models; mobile has a separate LoRAs tab.','[data-role=lora-folder-sidebar]',loraFolders),
    step('Share or transfer a stack','Save named stacks for reuse. Import or Export shares the stack JSON; Apply to Lumi merges the current stack into native Lumiverse Image Gen and activates it. It does not transfer the model files.','.ss-stack-share-tools',()=>stylePane('stack')),
    step('Bind a Style to a character','In Library, open a Character folder and its Prompts & visuals. Advanced settings assigns a Render Style to the base profile or a named Look; an outfit-specific Style takes precedence over the base.','[data-role=base-recipe-style]',folderStyle),
    step('Apply it to the workspace','Save a Style for later, then Apply Style to use its additions in Generate and compatible inline requests. Clear the active Style to stop applying it.','[data-action=style-apply]',()=>stylePane('style'),'thumbs-up')],
  visuals:[
    step('Identity, not just a picture','Visuals connects the current character to reusable prompts, LoRAs and references. These describe appearance rather than story action.','[data-role=character-positive]',()=>visuals(false)),
    step('Looks and personas','The Character and Persona tabs let you define their visual identities separately. Looks can describe outfit changes without replacing the underlying identity.','[data-visual-tab=persona]',()=>visuals(true)),
    step('Reuse the prompts you already made','Expand Import a Lumiverse preset. Select an existing character or main Image Gen preset and choose Use preset; Persona has its own import. Studio can also hydrate an empty identity from its native bound preset. Review the imported prompts before saving.','[data-role=lumiverse-character-preset]',nativeVisuals),
    step('Let the conversation request artwork','Under Studio settings, enable the image protocol and automatic image tags when you want the active text model to request illustrations. Check your renderer first.','[data-role=tag-prompt-injection]',()=>settings('general'),'thumbs-up')],
  cast:[
    step('A home for your ensemble','A Cast collects characters for a story. Its shared identity library lets familiar faces appear across different albums.','.workspace-head',cast),
    step('One character, several outfits','Wardrobes group expressions for different looks. The default expression is the fallback for that wardrobe.','.cast-wardrobe',cast),
    step('Let the Cast grow','Open Genesis to let the configured parser design new members and build their expressions. The Let the Cast grow workshop covers approval and production settings.','[data-cast-action=genesis]',cast),
    step('Give the text model its stage directions','Use the expression packet to request a particular pose and dialogue. Cast presentation rules can be enabled for the active chat.','.use-tag',cast,'thumbs-up')],
  expressions:[
    step('Build a consistent roster','Generate or select the expressions your character needs. A stable identity prompt and optional reference help keep the set coherent.','.ss-expression-steps',()=>expression('Generate')),
    step('Finish with a shared recipe','Choose a saved Finalize recipe under Enhance. It can refine, upscale, remove backgrounds, despill and optimize final delivery.','[data-expression-focus="finishing-recipe"]',()=>expression('Enhance')),
    step('Review and publish','Review the finished set, then publish the selected expressions. The wardrobe holds the artwork references. Manual processing remains available.','.ss-expression-footer',()=>expression('Save to cast member'),'thumbs-up')],
  backgrounds:[
    step('Locations belong to the Cast','Add reusable scenery in Backgrounds. One scene key can be used across dialogue beats and members.','.cast-background-tile',backgrounds),
    step('The same place, different conditions','Location variants use the canonical image as their source. Existing lighting and weather cues can choose a saved variant without changing the location.','.cast-location-variant',variants),
    step('Generate, review, then approve','Background Workshop provides a prompt and inherited or manual rendering settings. Only approved candidates are registered as the location.','[name=prompt]',async()=>{await backgrounds();await click('[data-cast-action=background-generate]');} ,'thumbs-up')],
  lore:[
    step('Build on native lore','Lore attaches visual identities to entries already in your Lumiverse lorebooks. It does not create a second lorebook system.','[data-role=visual-lore-directory]',()=>lore(false)),
    step('Describe a recurring thing','Choose an entry and describe its appearance, visual aliases, preferred model or reference. Native keys still determine automatic eligibility.','[data-role=visual-lore-positive]',()=>lore(true)),
    step('Bring lore into a manual generation','Use the manual lore selection tray to include chosen visual identities in Generate. Review their prompt and LoRA provenance before rendering.','.ss-lore-manual-tray',()=>lore(false),'thumbs-up')],
  edit:[
    step('Local repairs, no GPU','Open existing art or upload a picture. The canvas supports selections, brushes, pen, gradients, smudge and clone stamp.','.ss-edit-rail',()=>edit('brush')),
    step('Give cutouts more room','Crop & transform includes Canvas size. Change width or height with an anchor to add transparent space without stretching the source.','[data-setting=canvas-height]',()=>edit('crop')),
    step('Work on a repair layer','Use the Layers drawer to add a layer above or below the original. Visibility, opacity and locks keep repairs independent.','[data-op=layer-add]',()=>edit('layers')),
    step('Return to your collection','Save a visible composite or replace the expression when editing from Cast. Working layers are session-local, so export before leaving.','.ss-edit-footer-actions',()=>edit('brush'),'thumbs-up')],
  finalize:[
    step('Start with artwork','Select an existing image. Finalize retains the original and lets you compare the current result with it.','.ss-finalize-canvas',finalize),
    step('Make a reusable chain','Enable and order refinement, detailer, model upscale, background removal and despill as needed. Saved recipes can also finish inline illustrations and expression sets.','.ss-finalize-chain',finalize),
    step('Save a finishing recipe','Reuse a saved chain instead of repeating manual setup. WebP optimization belongs at the end, not between processing stages.','[data-finalize=recipe]',finalize,'thumbs-up')],
  library:[
    step('Your collection of artwork','The Library organizes outputs, favorites, backgrounds and expression folders. Open a folder to browse its contents.','[data-folder-id="__studio_expression_folders__"]',()=>library(false)),
    step('Create the right kind of folder','A virtual Unbound folder groups outputs. A Character folder follows the current Lumiverse character and can carry reusable prompts, LoRA stacks, Styles and Looks.','[data-role=new-folder-modal] .ss-new-folder-types',folderCreate),
    step('Character folders remember the recipe','Open Prompts & visuals inside a Character folder. Use the base profile for identity and advanced settings for rendering and Styles. Named Looks add outfit-specific overrides.','[data-role=base-recipe-style]',folderStyle),
    step('Clean up expression folders carefully','Filter Cast assets, retained Originals, Unused or Unchecked images. Unused refers to Cast usage, not a host-wide reference audit.','[data-role=library-usage]',()=>library(true)),
    step('Keep the right files','Select matching can operate across pages. Before deleting originals, remember that future refinements may need them. Cast references are checked again at deletion.','[data-role=library-usage-wrap]',()=>library(true),'thumbs-up')],
};
lessons.genesis=[
  step('Meet someone new','Cast Genesis uses the configured parser to design a character, then builds expression artwork. Enable it only for the album where you want automatic creation.','.cast-genesis-hero',genesis),
  step('Choose the production scope','Basics and Full spread select the expression roster. Use Review design first to approve the identity before spending renderer work; choose Prompt only or Anima Ref when supported.','.cast-genesis-settings',genesis),
  step('Control storage and production','Choose retention and a maximum of new members per reply. Registered final expressions are retained in either mode; the Cast Recipe supplies the shared render direction.','[name=retention]',genesis),
  step('Manage production activity','The Genesis activity area shows jobs and review, stop or resume actions as appropriate. This empty fixture does not launch a parser or GPU job.','.cast-genesis-activity',genesis),
  step('Give an existing character a new outfit','New outfit creates an independent wardrobe. Use its own outfit prompt and reference, then Open expressions for that wardrobeâ€™s roster and finishing; the identity stays shared.','.cast-wardrobe',cast,'thumbs-up'),
];
lessons.settings=[
  step('General: set up your workspace','General contains completion notifications, floating widget visibility, mobile Quick Create and Academy access. The renderer connection is selected in the main Studio header.','[data-role=widget-enabled]',()=>settings('general')),
  step('General: choose where artwork lives','Output storage can request Lumi-only saves instead of extra Swarm copies. Auto optimize creates WebP delivery copies; original assets may still be needed for refinement.','[data-role=skip-swarm-save]',()=>settings('general')),
  step('Choose who writes image requests','Inline protocol lets the chat model write full prompts. Parser model mode uses a separate Lumiverse text connection to complete shorter requests. Choose the parser connection and optional model override.','.ss-request-mode-grid',()=>settings('generation')),
  step('Make the chat request artwork','Enable automatic tags and protocol injection only when wanted. History markers, composition options and the required image range govern how the model requests and remembers artwork.','[data-role=tag-auto-generate]',()=>settings('general')),
  step('Preview and finish inline art','Live inline previews can show generation progress before permanent attachment. Auto-finalize applies a saved processing recipe. Draft retention is a separate storage choice.','[data-role=auto-finalize-inline]',()=>settings('general')),
  step('Customize the protocol carefully','Choose the modelâ€™s prompt family and edit the system instruction. Keep the dynamic guidance macro unless you intend to replace the injected identities, model guidance and image-count rules.','[data-role=prompt-family]',()=>settings('generation')),
  step('Choose exact installed renderer components','Tool Settings opens from General or the workspace gears. Shared defaults follow the connection and model family; workspace overrides stay local. The Reference tab uses exact Comfy loader filenames, including different directories with the same basename. You do not need to delete either VAE.','[data-tool-key="referenceVae"]',async()=>{await settings('general');await click('[data-settings-panel=general] [data-action=open-tool-settings]');await click('[data-tool-tab=reference]');await waitFor('[data-tool-key="referenceVae"]');}),
  step('Stage Direction: choose a scope' ,'Global, Cast and chat scopes determine inherited direction settings. Enable scenery, lighting, atmosphere and FX independently. Generating missing backgrounds can spend image generations.','.ss-stage-scope-tabs',()=>settings('stage-direction')),
  step('Stage Direction: inject the instructions','Automatic mode injects the enabled cues; Macro mode lets you place the instruction yourself. Position, depth and role matter when composing the prompt. Save the scope you actually mean to change.','[data-stage-field=mode][value=auto]',()=>settings('stage-direction')),
  step('Theme: make it yours','Choose a profile or custom component swatches, shapes and glass. Inline image size adjusts the chat presentation independently. Advanced users can customize CSS. Academyâ€™s surrounding UI follows the theme.','.ss-config-theme-grid',()=>settings('theme')),
  step('Metadata: know your models','Manage Studio references and exports, rescan the selected SwarmUI connection, and supply a metadata token only when anonymous access is blocked. Refreshing metadata does not install models.','[data-action=refresh-metadata]',()=>settings('metadata')),
  step('Diagnostics: investigate the pipeline','Inspect native provider timings and export a trace when generation or delivery seems slow. These are simulated timing events; capture actual evidence before restarting your live host.','.ss-diagnostic-tools',()=>settings('diagnostics'),'thumbs-up'),
];
lessons.settings.splice(1,0,
  step("Notifications without interruption","Enable the finished-generation toast if you want a notification after a saved generation. It is independent of whether the floating widget is visible.","[data-role=completion-toast]",()=>settings('general')),
  step("Quick Create on a small screen","This permits the floating widget to expand on mobile. Keep the widget enabled too; disabling mobile expansion does not disable Studio itself.","[data-role=mobile-quick-create]",()=>settings('general')),
  step("Keep delivery copies compact","Auto optimize creates a WebP delivery copy when smaller. Original files remain available for further processing; this differs from deleting intermediate drafts.","[data-role=auto-optimize]",()=>settings('general')),
  step("Protocol and automatic generation are separate","Protocol injection teaches the model the request syntax. Automatic generation decides whether a completed request starts immediately or waits as a Generate placeholder.","[data-role=tag-prompt-injection]",()=>settings('general')),
  step("Preserve captions in model history","Keep captions leaves image descriptions in outgoing context. Strip removes them for cache stability. This affects text sent to the model, not images displayed in your conversation.","[data-role=history-image-markers]",()=>settings('generation')),
  step("Watch the illustration arrive","Live inline previews use the host display-slot feature to show sampling progress in place. Unsupported hosts keep automatic generation silent.","[data-role=live-inline-previews]",()=>settings('general')),
  step("Choose a finishing pipeline","Select a saved Finalize recipe for automatic inline finishing. Enable auto-finalize separately; the draft remains until the recipe succeeds.","[data-role=inline-finalize-recipe]",()=>settings('generation')),
  step("Retain the drafts you still need","Draft cleanup removes superseded assets after successful delivery. Leave it off when you want intermediate artwork for later editing.","[data-role=delete-expression-drafts]",()=>settings('general')),
  step("How many illustrations per reply?","A range of 0 to 0 lets the model decide. Another range asks for that number of complete image requests. Raising it can increase rendering work.","[data-role=required-image-min]",()=>settings('generation')));
lessons.menus=[
  step('Look for the ellipsis','The Cast album menu offers Rename, Duplicate, Optimize cast and Delete. Optimize cast handles every available wardrobe, with per-member results.','.popover',async()=>{await cast();if(!visible($('.popover')))await click('[data-cast-action=cast-menu]');}),
  step('The toolkit ellipsis','Open the floating toolkit and choose its ellipsis. This is the production menu, including pin, reset and collapse actions.','[data-role=mini-strip-menu]',()=>shortcuts('menu')),
  step('Quick Create has its own recipe','Use the settings button beside Quick Create to adjust its generation recipe. These controls belong to the floating editor, separate from Studio settings.','.ss-mini-quick',()=>shortcuts('recipe')),
  step('Expression artwork actions','The expression workspace offers actions on the actual artwork tiles. Review the set before publishing; publishing updates the selected wardrobe.','.ss-expression-footer',()=>expression('Save to cast member')),
  step('More layer actions','The ellipsis in Editâ€™s Layers drawer contains rename, duplicate, merge down, flatten and delete. Keep originals on separate layers and use Undo after a destructive edit.','.ss-edit-layer-actions',async()=>{await edit('layers');if(!visible($('.ss-edit-layer-actions')))await click('[data-op=layer-menu]');}),
  step('Inspect a saved output','Library artwork can be inspected, reused, sent to Edit or Finalize. Use the inspectorâ€™s actions to send the selected image to other surfaces.','[data-role=inspector-send-menu]',async()=>{await closeNested();demoSelect('mina');demoStudio.openInspector?.();await waitFor('[data-action=inspector-send-toggle]');await click('[data-action=inspector-send-toggle]');},'thumbs-up'),
];
function arrangePracticeTools(mode){
  const scale=parseFloat(getComputedStyle(document.documentElement).zoom)||1;
  const mobile=innerWidth<=720,widget=$('.host-widget');
  if(widget){const r=widget.getBoundingClientRect();Object.assign(widget.style,{right:'auto',bottom:'auto',left:`${(mobile?(innerWidth-r.width)/2:innerWidth*.7)/scale}px`,top:`${(mobile?innerHeight-r.height-20:(innerHeight-r.height)/2)/scale}px`});}
  const quick=$('.ss-mini-quick');
  if(quick&&visible(quick)){const r=quick.getBoundingClientRect();Object.assign(quick.style,{left:`${Math.max(12,mobile?(innerWidth-r.width)/2:innerWidth*.4-r.width/2)/scale}px`,top:`${Math.max(12,mobile?innerHeight-r.height-86:(innerHeight-r.height)/2)/scale}px`});}
  const menu=$('[data-role=mini-strip-menu]');
  if(mode==='menu'&&visible(menu)){const r=menu.getBoundingClientRect(),rail=widget.getBoundingClientRect();Object.assign(menu.style,{left:`${Math.max(12,mobile?(innerWidth>=540?innerWidth-r.width-16:(innerWidth-r.width)/2):rail.left-r.width-22)/scale}px`,top:`${Math.max(12,mobile?rail.top-r.height-18:(innerHeight-r.height)/2)/scale}px`});}
}
async function shortcuts(mode){
  await closeNested();
  setPracticeWorkspaceVisible(false);
  window.academyPracticePlayer?.setBehavior({...storedStudioBehavior(),widgetEnabled:true,mobileQuickCreate:true});
  const player=await waitFor('[data-role=miniplayer]');
  if(visible($('[data-role=mini-strip-menu]')))await click('[data-action=mini-show-menu]');
  if(player.dataset.collapsed!=='true')await click('[data-action=mini-open]');
  await click('[data-action=mini-open]');
  arrangePracticeTools('rail');
  if(mode==='quick'||mode==='recipe'){
    if(mode==='quick'&&visible($('[data-role=mini-settings-screen]')))await click('[data-action=mini-settings]');
    if(!visible($('[data-role=mini-prompt]')))await click('[data-action=mini-compose]');
    if(mode==='recipe'&&!visible($('[data-role=mini-settings-screen]')))await click('[data-action=mini-settings]');
  }else if(mode==='menu')await click('[data-action=mini-show-menu]');
  await settle();arrangePracticeTools(mode);
}
lessons.widgets=[
  step('Your Studio entry point','The Swarm drawer holds the real Studio launcher. Open Studio enters the full workspace; Library opens your saved artwork directly. The floating widget is a separate shortcut over the chat.','.ss-launcher',async()=>{await closeNested();setPracticeWorkspaceVisible(false);}),
  step('The floating toolkit','Click the orb to reveal this compact toolbar. Quick Create opens a prompt editor; the eye toggles the artwork preview, and Gallery opens recent images.','.ss-mini-actions',()=>shortcuts('rail')),
  step('Write a quick illustration','Quick Create uses the Studio recipe unless you override it here. Enter a positive prompt and use the negative prompt for things to exclude. Opening the panel preserves your draft.','[data-role=mini-prompt]',()=>shortcuts('quick')),
  step('A recipe within reach','Generation settings controls the Quick Create recipe. Review model, dimensions and sampling before generating; the practice workspace never sends a real image request.','.ss-mini-quick',()=>shortcuts('recipe')),
  step('More tools, in their real menu','The ellipsis offers AI Upscale latest, Recent images, Story Theater, pinning and reset actions. Actions requiring artwork remain disabled until an image is available.','[data-role=mini-strip-menu]',()=>shortcuts('menu')),
  step('Restore a hidden widget','General settings restores the floating widget and separately enables Quick Create on mobile. Reset floating panels in the toolkit if a panel has moved out of reach.','[data-role=widget-enabled]',()=>settings('general'),'thumbs-up'),
];
lessons.overview=[
  step('Welcome to Studio','Generate is your familiar Swarm workspace. The other pages build a whole production pipeline around it. These are sample settings and saved artwork, not live renders.','[data-role=preview-image]',async()=>{await view('generate');demoSelect('cafe');demoStudio.loadTaggedPrompt('scenery, no humans, cozy cafe interior, warm sunlight','people, blurry');},'thumbs-up'),
  step('Create a visual identity','Styles provide reusable art direction; Visuals adds character and persona identities and looks. Take their individual guides to explore the details.','[data-role=render-style]',()=>view('styles')),
  step('Make stories illustrate themselves','Visuals and the image protocol connect the active chat to your renderer. Inline illustrations can arrive while the response streams.','[data-role=character-positive]',()=>visuals(false)),
  step('Meet your cast','Build expression sets and wardrobes, then use Cast packets to create visual novel dialogue. Story Theater has a separate cafÃ© rehearsal that shows an actual expression change.','.workspace-head',cast),
  step('Set the scene','Locations and atmosphere variants give recurring places a consistent identity. Weather and lighting cues can select saved variants.','.cast-location-variant',variants),
  step('Connect your world','Visual Lore attaches prompts, references and compatible render settings to native lore entries.','[data-role=visual-lore-directory]',()=>lore(false)),
  step('Finish the artwork','Finalize recipes can enhance and prepare portraits, inline CGs and other artwork. Reuse the same recipe in Expression Studio.','.ss-finalize-chain',finalize),
  step('Repair it locally','Use layers, brushes, selections and canvas extension for imperfect cutouts. Outpaint can return a repair patch to a separate layer.','.ss-edit-rail',()=>edit('brush')),
  step('Organize and optimize','Library manages your saved images. Expression folders, usage labels and WebP optimization keep the collection easier to work with.','[data-folder-id="__studio_expression_folders__"]',()=>library(false)),
  step('There is more in context menus','The floating toolkit offers recent artwork, Story Theater and panel recovery. Hidden in plain sight tours these real menus.','[data-role=mini-strip-menu]',()=>shortcuts('menu'),'thumbs-up'),
];
lessons.visuals.splice(2,0,
  step('Keep unwanted traits separate','Negative identity prompts describe persistent traits to avoid. Keep scene-specific exclusions in the generation prompt so this identity stays reusable.','[data-role=character-negative]',()=>visuals(false)),
  step('Save and bind the identity','Save & bind connects this profile to the active Lumiverse character and its Library folder. Review the character name before saving a real profile.','[data-role=save-character-visuals]',()=>visuals(false)));
lessons.cast.splice(2,0,
  step('Expressions have a fallback','The selected wardrobe uses its default expression when the requested expression is unavailable. Check the wardrobe before opening expressions to avoid editing another outfit.','.cast-wardrobe',cast),
  step('A shared setting for the story','Backgrounds stores reusable places for this Cast. Approve a canonical location first, then build weather and lighting variants from it.','[data-cast-action=backgrounds]',cast));
lessons.expressions.splice(1,0,
  step('Generate belongs to this wardrobe','The active expression roster belongs to the selected member and outfit. Identity and wardrobe prompts guide the artwork together; review both before producing a full set.','.ss-expression-steps',()=>expression('Generate')));
lessons.expressions.splice(3,0,
  step('Use a recipe for consistency','A shared finishing recipe applies the same processing choices to the set. Save recipes in Finalize first; select the intended recipe here before processing expressions.','[data-expression-focus="finishing-recipe"]',()=>expression('Enhance')),
  step('Check the finished artwork','Look for consistent framing, clean transparency and recognizable expressions. Returning to an earlier stage is different from publishing; the live wardrobe changes when you send the set.','.ss-expression-steps',()=>expression('Save to cast member')));
lessons.backgrounds.splice(1,0,
  step('One key, one recurring place','The canonical location represents the place itself. Reuse its scene key in dialogue so the same cafÃ© does not become a different location every time it appears.','.cast-background-tile',backgrounds));
lessons.backgrounds.splice(3,0,
  step('Keep variants attached to their source','A rainy or evening image is a variant of the same location. Use the canonical image to preserve composition; review each variant before registering it.','.cast-location-variant',variants));
lessons.lore.splice(2,0,
  step('Appearance belongs in the visual prompt','Describe recognizable materials, shapes and colors in the positive prompt. Narrative history stays in the native lore entry; visual identity should remain reusable across scenes.','[data-role=visual-lore-positive]',()=>lore(true)),
  step('Automatic matching still uses native lore','A visual profile supplements the native entry. Existing lorebook eligibility and keys decide automatic activation; manual selection lets you deliberately include an entry for a particular image.','[data-role=visual-lore-directory]',()=>lore(false)));
lessons.finalize.splice(2,0,
  step('Compare before committing','Move the Before / After divider to inspect the result against the source. Finalize preserves the source, so a finishing experiment does not overwrite the original.','[data-finalize=split]',finalize),
  step('A recipe is a reusable choice','Use Save recipe to keep the processing chain for another image, inline illustration or expression set. Saving a recipe does not run it; processing still needs a supported renderer for GPU stages.','[data-finalize=save-recipe]',finalize));
function place(){
  if(!overlay||!currentTarget||!mount)return;
  if(targetSelector){const raw=[...document.querySelectorAll(targetSelector)].find(visible);if(!raw){$('.academy-spotlight',overlay).hidden=true;return;}const next=focusRow(raw);if(next&&next!==currentTarget){observer?.unobserve(currentTarget);currentTarget=next;observer?.observe(next);}}
  const target=currentTarget.getBoundingClientRect(), bounds=mount===document.body?{left:0,top:0,right:innerWidth,bottom:innerHeight}:mount.getBoundingClientRect();
  const viewport={left:Math.max(0,bounds.left),top:Math.max(0,bounds.top),right:Math.min(innerWidth,bounds.right),bottom:Math.min(innerHeight,bounds.bottom)};
  const box=overlay.getBoundingClientRect(), guide=$('.academy-guide',overlay),spot=$('.academy-spotlight',overlay);
  const scale=box.width/overlay.clientWidth||1;
  const pad=4,left=Math.max(viewport.left+3,target.left-pad),top=Math.max(viewport.top+3,target.top-pad),right=Math.min(viewport.right-3,target.right+pad),bottom=Math.min(viewport.bottom-3,target.bottom+pad);
  const clamp=(x,a,b)=>Math.max(a,Math.min(x,Math.max(a,b)));
  if(right>left&&bottom>top){spot.hidden=false;Object.assign(spot.style,{left:`${(left-box.left)/scale}px`,top:`${(top-box.top)/scale}px`,width:`${(right-left)/scale}px`,height:`${(bottom-top)/scale}px`});}else spot.hidden=true;
  const w=guide.getBoundingClientRect().width,h=guide.getBoundingClientRect().height,margin=8,gap=10;
  const options=[[right+gap,(top+bottom-h)/2],[left-w-gap,(top+bottom-h)/2],[(left+right-w)/2,bottom+gap],[(left+right-w)/2,top-h-gap],[viewport.left+margin,viewport.top+margin],[viewport.right-w-margin,viewport.bottom-h-margin]];
  const protectedRects=[{left,top,right,bottom},...[...document.querySelectorAll('[data-action=mini-show-menu]')].filter(visible).map(e=>e.getBoundingClientRect())];
  const overlap=(x,y)=>protectedRects.reduce((sum,r)=>sum+Math.max(0,Math.min(x+w,r.right)-Math.max(x,r.left))*Math.max(0,Math.min(y+h,r.bottom)-Math.max(y,r.top)),0);
  const choices=options.map(([x,y],i)=>{const a=clamp(x,viewport.left+margin,viewport.right-w-margin),b=clamp(y,viewport.top+margin,viewport.bottom-h-margin);return {x:a,y:b,score:overlap(a,b)*10+Math.hypot(a-x,b-y)+i};}).sort((a,b)=>a.score-b.score);
  Object.assign(guide.style,{left:`${(choices[0].x-box.left)/scale}px`,top:`${(choices[0].y-box.top)/scale}px`});
}
const queuePlace=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(place);};
function mountGuide(target,item,error=''){
  mount=controlRoot();if(!mount)throw new Error('Studio fixture is not mounted.');
  overlay=document.createElement('div');overlay.className='academy-tour academy-studio-tour';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-label','Gabi guided lesson');
  const guideRoot=overlay.attachShadow({mode:'open'});guideRoot.innerHTML='<style>'+ACADEMY_GUIDE_CSS+'</style><div class="academy-spotlight" aria-hidden="true"></div><div class="academy-guide"><img alt="Gabi, your guide"><section class="academy-bubble"><div class="academy-meta"><span>Gabi Â· Studio Academy</span><span class="academy-step"></span></div><h2></h2><p aria-live="polite"></p><div class="academy-controls"><button data-tour-action="skip">Skip</button><button data-tour-action="back">Back</button><button data-tour-action="next">Next</button></div></section></div>';
  for(const child of [...mount.children])if(child instanceof HTMLElement&&!child.inert){child.inert=true;restoreInert.push(child);}
  mount.append(overlay);currentTarget=target||mount;targetSelector=target?item.target:'';
  const img=$('img',overlay);img.src=ACADEMY_ART['chibi-gabi-'+(error?'surprise':item.mood)];
  $('.academy-step',overlay).textContent=`${index+1} / ${steps.length}`;$('.academy-bubble h2',overlay).textContent=error?'The practice step could not open':item.title;$('.academy-bubble p',overlay).textContent=error||item.text;
  $('[data-tour-action=back]',overlay).disabled=index===0;
  $('[data-tour-action=next]',overlay).textContent=error?'Retry':index===steps.length-1?'Finish':'Next';
  guideRoot.addEventListener('click',e=>{e.stopPropagation();const action=e.target.closest('button')?.dataset.tourAction;if(!action)return;if(action==='skip'){finish(false);return;}if(busy)return;if(action==='back')void showStep(index-1);else if(error)void showStep(index);else if(index===steps.length-1)finish(true);else void showStep(index+1);});
  observer=new ResizeObserver(queuePlace);observer.observe(currentTarget);observer.observe($('.academy-guide',overlay));observer.observe(mount);structureObserver=new MutationObserver(rows=>{if(rows.some(row=>!overlay?.contains(row.target)))queuePlace();});structureObserver.observe(document.documentElement,{childList:true,subtree:true});place();$('[data-tour-action=next]',overlay).focus({preventScroll:true});
}
async function showStep(next){
  if(busy||closed||next<0||next>=steps.length)return;busy=true;
  if(overlay){overlay.dataset.leaving='true';overlay.shadowRoot.querySelectorAll('button').forEach(b=>b.disabled=true);await pause(100);}
  const change=async()=>{
    cleanOverlay();index=next;const item=steps[index];
    try{
      await item.prepare();if(closed)return;
      const target=await waitFor(item.target);
      const focus=focusRow(target);
      focus.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});await settle();
      if(!closed)mountGuide(focus,item);
    }catch(error){if(!closed)mountGuide(null,item,String(error.message||error));}
    if(overlay)for(const button of overlay.shadowRoot.querySelectorAll('[data-tour-action=next],[data-tour-action=back]'))button.disabled=true;
  };
  try{
    // Freeze the outgoing workspace until the next real surface is ready,
    // then crossfade it as one scene rather than flashing intermediate tabs.
    if(motion()&&document.startViewTransition){const transition=document.startViewTransition(change);await transition.finished.catch(()=>{});}
    else await change();
  }finally{busy=false;if(overlay&&!closed){place();$('[data-tour-action=next]',overlay).disabled=false;$('[data-tour-action=back]',overlay).disabled=index===0;$('[data-tour-action=next]',overlay).focus({preventScroll:true});}}
}

function finish(done){if(closed)return;closed=true;cleanOverlay();if(done)academyBridge?.postMessage({type:'academy-completed',lesson:lessonId});else academyBridge?.postMessage({type:'academy-exit'});}
function academyKeys(e){if(!lessonId||closed)return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();finish(false);return;}if(busy||['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();return;}if(e.key==='Tab'&&overlay){const buttons=[...overlay.shadowRoot.querySelectorAll('button:not(:disabled)')],i=buttons.indexOf(overlay.shadowRoot.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();buttons.at(-1)?.focus();}else if(!e.shiftKey&&i===buttons.length-1){e.preventDefault();buttons[0]?.focus();}}}
window.addEventListener('keydown',academyKeys,true);window.addEventListener('resize',queuePlace);document.addEventListener('scroll',queuePlace,true);
async function startAcademy(id){if(lessonId||!Object.hasOwn(lessons,id))return;lessonId=id;steps=lessons[id];await waitFor('.ss-shell');for(let i=0;i<160&&!demoStudio.connectionHydrated;i++)await settle();await showStep(0);}
academyBridge?.onMessage(message=>{if(message?.type==='academy-start')void startAcademy(message.lesson);});academyBridge?.postMessage({type:'academy-ready'});
