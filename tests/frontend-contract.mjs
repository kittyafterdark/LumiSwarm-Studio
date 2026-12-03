import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { frontendSources } from "../scripts/frontend-sources.mjs"

const {
  applyPresetPrompt,
  applyPresetStackPrompts,
  applySwarmPresetTokens,
  createRequestId,
  bindRequestUuid,
  dimensionsForAspect,
  fitAspectWithin,
  inferModelFamily,
  inheritQuickGenerationParameters,
  isWorkflowCoreParameter,
  loraFolderPath,
  lorasFromSwarmPreset,
  matchesKeywordQuery,
  modelSignalsCompatible,
  normalizeRequiredImageRange,
  outputLibraryPageSize,
  setOutputLibraryView,
  quickGenerationParameters,
  reportStudioError,
  sanitizeCustomCss,
  serializeSwarmPresetList,
  swarmImageProtocolExample,
} = await import("../dist/frontend.js")

const capturedConsoleErrors = []
const originalConsoleError = console.error
console.error = (...args) => capturedConsoleErrors.push(args)
try {
  reportStudioError("Generation", new Error("complete SwarmUI parameter failure"), { operation: "generate" })
} finally {
  console.error = originalConsoleError
}
assert.equal(capturedConsoleErrors.length, 1)
assert.match(capturedConsoleErrors[0][0], /\[Swarm Studio\] Generation/)
assert.equal(capturedConsoleErrors[0][1], "complete SwarmUI parameter failure")
assert.equal(capturedConsoleErrors[0][2] instanceof Error, true)
assert.deepEqual(capturedConsoleErrors[0][3], { operation: "generate" })

const releaseUuid = bindRequestUuid({ uuid: { v4: () => "host-request-id" } })
try {
  assert.equal(createRequestId(), "host-request-id")
} finally {
  releaseUuid()
}
const oldHostId = createRequestId()
assert.match(oldHostId, /^swarm-studio-[a-z0-9]+-[a-z0-9]+-[a-z0-9]*$/)
assert.notEqual(createRequestId(), oldHostId)
const releasePartialUuid = bindRequestUuid({ uuid: {} })
assert.match(createRequestId(), /^swarm-studio-/)
releasePartialUuid()
const animaProtocolExample = swarmImageProtocolExample("anima")
const illustriousProtocolExample = swarmImageProtocolExample("illustrious")
assert.notEqual(animaProtocolExample, illustriousProtocolExample)
assert.match(animaProtocolExample, /Example Anima output/)
assert.match(animaProtocolExample, /left man \[character\]: short black hair, brown eyes, dark jacket, smiling/)
assert.match(swarmImageProtocolExample("auto"), /Auto follows the effective model/)
assert.match(swarmImageProtocolExample("auto"), /visible count: 1boy, 1girl/)
assert.doesNotMatch(swarmImageProtocolExample("anima-aesthetic"), /masterpiece|score_[0-9]/)
assert.match(animaProtocolExample, /right woman \[persona\]: long blond hair, blue eyes, red coat, amused expression\. She leans closer/)
assert.match(illustriousProtocolExample, /Example Illustrious output/)
assert.match(illustriousProtocolExample, /left boy \[character\]: short black hair, brown eyes, dark jacket/)
assert.doesNotMatch(illustriousProtocolExample, /The man on the left has/)
assert.deepEqual(dimensionsForAspect("1:1", 1024), { width: 1024, height: 1024 })
assert.deepEqual(dimensionsForAspect("4:3", 1024), { width: 1152, height: 896 })
assert.deepEqual(dimensionsForAspect("3:4", 1024), { width: 896, height: 1152 })
assert.deepEqual(dimensionsForAspect("16:9", 1024), { width: 1344, height: 768 })
assert.equal(applyPresetPrompt("portrait", "cinematic masterpiece"), "cinematic masterpiece")
assert.equal(applyPresetPrompt("", "flat lighting"), "flat lighting")
assert.deepEqual(
  applyPresetStackPrompts(
    "portrait",
    "blurry",
    ["Cinematic", "Polish"],
    [
      { title: "Cinematic", paramMap: { prompt: "cinematic portrait", negativeprompt: "flat lighting" } },
      { title: "Polish", paramMap: { prompt: "polished anime portrait", negativeprompt: "messy anatomy" } },
    ],
  ),
  { prompt: "polished anime portrait", negativePrompt: "messy anatomy" },
)
assert.equal(
  applySwarmPresetTokens("Till, teal gray hair, green eyes", ["ALNSTG", "negatives"]),
  "<preset:ALNSTG>, <preset:negatives>, Till, teal gray hair, green eyes",
)
assert.equal(
  applySwarmPresetTokens("<preset:ALNSTG>, Till, teal gray hair", ["ALNSTG"]),
  "<preset:ALNSTG>, Till, teal gray hair",
)
assert.equal(
  applySwarmPresetTokens("{{swarm_preset}}, Till, teal gray hair", ["ALNSTG"]),
  "<preset:ALNSTG>, Till, teal gray hair",
)
assert.equal(
  applySwarmPresetTokens("{{swarm_preset}}, Till, teal gray hair", []),
  "Till, teal gray hair",
)
assert.deepEqual(fitAspectWithin(2, 1000, 300), { width: 600, height: 300 })
assert.deepEqual(fitAspectWithin(0.5, 200, 1000), { width: 200, height: 400 })
assert.equal(matchesKeywordQuery("anima portrait", ["Anima model", "soft portrait"]), true)
assert.equal(matchesKeywordQuery('"soft portrait" anima', ["Anima model", "soft portrait"]), true)
assert.equal(matchesKeywordQuery("illustrious portrait", ["Anima model", "soft portrait"]), false)
assert.equal(outputLibraryPageSize(390), 15)
assert.equal(outputLibraryPageSize(720), 15)
assert.equal(outputLibraryPageSize(721), 30)
assert.equal(outputLibraryPageSize(1920, 10, 4), 40)
assert.equal(outputLibraryPageSize(390, 2, 10), 15)
const libraryStateNode = { dataset: {} }
const landingStateNode = { hidden: true }
const folderStateNode = { hidden: false }
setOutputLibraryView(libraryStateNode, landingStateNode, folderStateNode, "folders")
assert.equal(libraryStateNode.dataset.view, "folders")
assert.equal(landingStateNode.hidden, false)
assert.equal(folderStateNode.hidden, true)
setOutputLibraryView(libraryStateNode, landingStateNode, folderStateNode, "folder")
assert.equal(libraryStateNode.dataset.view, "folder")
assert.equal(landingStateNode.hidden, true)
assert.equal(folderStateNode.hidden, false)
assert.equal(loraFolderPath("Anima/Characters/hero.safetensors"), "Anima/Characters")
assert.equal(loraFolderPath("Illustrious\\Styles\\ink.safetensors"), "Illustrious/Styles")
assert.equal(loraFolderPath("root-model.safetensors"), "")
assert.deepEqual(normalizeRequiredImageRange(0, 0), { min: 0, max: 0 })
assert.deepEqual(normalizeRequiredImageRange(0, 3), { min: 1, max: 3 })
assert.deepEqual(normalizeRequiredImageRange(4, 2), { min: 2, max: 4 })
assert.deepEqual(normalizeRequiredImageRange(99, 99), { min: 6, max: 6 })
assert.deepEqual(
  quickGenerationParameters({ width: 576, height: 384, steps: 26, cfg_scale: 4, sampler: "euler", scheduler: "beta57" }),
  {
    width: 576,
    height: 384,
    steps: 26,
    cfgScale: 4,
    seed: -1,
    sampler: "euler",
    scheduler: "beta57",
    loras: [],
    loraWeights: [],
  },
)
assert.equal(quickGenerationParameters({ width: 9000 }).width, 4096)
assert.deepEqual(
  inheritQuickGenerationParameters(
    { sampler: "euler", scheduler: "normal" },
    {
      sampler: "dpmpp_2m_sde_gpu",
      scheduler: "beta57",
      rawRequestOverride: JSON.stringify({ presets: ["Cinematic", "Polish"] }),
      loras: ["styles/ink.safetensors"],
    },
  ),
  {
    sampler: "dpmpp_2m_sde_gpu",
    scheduler: "beta57",
    rawRequestOverride: JSON.stringify({ presets: ["Cinematic", "Polish"] }),
    loras: ["styles/ink.safetensors"],
  },
)
assert.equal(isWorkflowCoreParameter("negative_prompt"), true)
assert.equal(isWorkflowCoreParameter("comfyrawworkflowinputdecimaldenoiseb"), false)
assert.deepEqual(
  lorasFromSwarmPreset({
    loras: "styles/ink.safetensors, characters/hero.safetensors",
    loraweights: "0.75,1.2",
  }),
  [
    { name: "styles/ink.safetensors", weight: 0.75 },
    { name: "characters/hero.safetensors", weight: 1.2 },
  ],
)
assert.deepEqual(
  lorasFromSwarmPreset({
    loras: '[\"styles/legacy ink.safetensors\",\"characters/legacy hero.safetensors\"]',
    loraweights: "[0.5,1.1]",
  }),
  [
    { name: "styles/legacy ink.safetensors", weight: 0.5 },
    { name: "characters/legacy hero.safetensors", weight: 1.1 },
  ],
)
assert.equal(
  serializeSwarmPresetList(["styles/ink.safetensors", "characters/hero.safetensors"]),
  "styles/ink.safetensors,characters/hero.safetensors",
)
assert.equal(serializeSwarmPresetList([0.75, 1.2]), "0.75,1.2")
assert.doesNotMatch(sanitizeCustomCss('@import "https://example.com/x.css"; .ss-shell { color: red; }'), /@import\s+"/)
assert.match(sanitizeCustomCss('@import "https://example.com/x.css"; .ss-shell { color: red; }'), /\.ss-shell/)

assert.equal(inferModelFamily("BSSANIRLANIMASemi_v10"), "anima")
assert.equal(inferModelFamily("Illustrious XL v1.5"), "illustrious")
assert.equal(inferModelFamily("stable-diffusion-v1"), "sd15")
assert.equal(inferModelFamily("Flux.1 Dev"), "flux")

assert.equal(
  modelSignalsCompatible("anima-v1", "anima-v1", [], []),
  true,
  "exact SwarmUI compatibility classes should match",
)
assert.equal(
  modelSignalsCompatible("anima-v1", "illustrious-v1", [], []),
  false,
  "Anima checkpoints must exclude Illustrious LoRAs",
)
assert.equal(
  modelSignalsCompatible("", "", ["Anima Semi"], ["Illustrious style"]),
  false,
  "fallback family inference must exclude explicit cross-family models",
)
assert.equal(
  modelSignalsCompatible("", "", ["Anima Semi"], ["unclassified utility"]),
  true,
  "unknown LoRAs stay visible so incomplete metadata is not destructive",
)
assert.equal(
  modelSignalsCompatible("chroma-v1", "flux-1", [], []),
  true,
  "SwarmUI's Chroma/Flux LoRA compatibility exception should be preserved",
)

const source = (await Promise.all(
  frontendSources.map((sourcePath) => readFile(new URL(`../${sourcePath}`, import.meta.url), "utf8")),
)).join("\n")
assert.match(source, /useTrigger:\s*false/)
assert.match(source, /data-tab="create"/)
assert.match(source, /data-tab="loras"/)
assert.match(source, /data-tab="history"/)
assert.doesNotMatch(source, /data-tab="prompt"/)
assert.match(source, /data-action="toggle-fullscreen"/)
assert.match(source, /data-action="change-orientation"/)
assert.match(source, /data-action="toggle-seed-mode"/)
assert.match(source, /ss-top-actions[\s\S]*?data-action="open-output-library"[\s\S]*?data-action="toggle-config"/)
assert.match(source, /ss-mobile-prompt-tools[\s\S]*?data-action="use-current-init"[\s\S]*?data-action="toggle-seed-mode"[\s\S]*?data-action="append-to-chat"/)
assert.match(source, /data-role="workflow-select"/)
assert.match(source, /data-role="workflow-fields"/)
assert.match(source, /load_swarm_workflow/)
assert.match(source, /comfyuicustomworkflow/)
assert.match(source, /createWorkflowField/)
assert.match(source, /createFloatWidget/)
assert.doesNotMatch(source, /ctx\.ui\.mountApp/)
assert.match(source, /ss-miniplayer-app-surface/)
assert.match(source, /document\.documentElement\.appendChild\(surface\)/)
assert.doesNotMatch(source, /document\.body\.appendChild\(surface\)/)
assert.match(source, /\.ss-miniplayer-app-surface\s*\{[\s\S]*?z-index:\s*9978/)
assert.match(source, /class MiniPlayerController/)
assert.doesNotMatch(source, /data-action="mini-interrupt"/)
assert.doesNotMatch(source, /data-action="mini-expand"/)
assert.match(source, /data-action="mini-menu-library"/)
assert.match(source, /data-action="mini-menu-library"[^>]*>\$\{LIBRARY_ICON\}/)
assert.match(source, /ss-header-library[^>]*>\$\{LIBRARY_ICON\}/)
assert.match(source, /const LIBRARY_ICON = `[\s\S]*?ss-library-symbol/)
assert.match(source, /data-role="mini-context-menu"/)
assert.match(source, /data-action="mini-menu-toggle"/)
assert.match(source, /Minimize Quick Create/)
assert.match(source, /data-action="mini-menu-studio"/)
assert.match(source, /data-action="mini-menu-library"/)
assert.match(source, /data-action="mini-menu-hide"/)
assert.match(source, /scheduleLongPress/)
assert.match(source, /Math\.hypot[\s\S]*?this\.suppressNextClick = true[\s\S]*?450/)
assert.match(source, /data-action="mini-generate"/)
assert.match(source, /else if \(this\.quickConfirm\) this\.confirmTaggedPromptEdit\(\)/)
assert.match(source, /openTaggedPromptEditor/)
assert.match(source, /this\.quickConfirm \? "Confirm" : "Generate image"/)
assert.match(source, /Stop generation/)
assert.match(source, /data-action="mini-edit-prompt"/)
assert.match(source, /Quick Create/)
assert.match(source, /activitySnapshot\?\.latestImage/)
assert.match(source, /activitySnapshot\?\.draft/)
assert.match(source, /exportDraft\(\)/)
assert.match(source, /pendingDraftRestore/)
assert.match(source, /captureDraft\(activeStudio\?\.exportDraft\(\)/)
assert.match(source, /draft\?\.details\.presets/)
assert.match(source, /ss-miniplayer/)
assert.match(source, /data-role="workflow-modal"/)
assert.match(source, /data-action="open-workflow-setup"/)
assert.match(source, /data-action="use-standard-workflow"/)
assert.match(source, /EXPAND_ICON/)
assert.doesNotMatch(source, /data-action="open-workflow-setup"[^>]*>Setup</)
assert.match(source, /ss-mobile-prompt-tools/)
assert.match(source, /data-mobile-pane="create"[\s\S]*?ss-negative-v3[\s\S]*?data-action="toggle-seed-mode"/)
assert.match(source, /"interrupt-generation"/)
assert.match(source, /data-action="add-swarm-preset"/)
assert.match(source, /data-action="open-preset-manager"/)
assert.match(source, /\.ss-preset-manage svg\s*\{[\s\S]*?fill:\s*none;[\s\S]*?stroke:\s*currentColor;/)
assert.match(source, /dataset\.action = "delete-swarm-preset"/)
assert.match(source, /delete_swarm_preset/)
assert.match(source, /data-role="preset-manager-modal"/)
assert.match(source, /data-action="save-stack"/)
assert.match(source, /data-action="export-stack"/)
assert.match(source, /data-action="apply-lumi-stack"/)
assert.match(source, /data-action="toggle-lora-download"/)
assert.match(source, /data-action="start-lora-download"/)
assert.match(source, /data-action="download-missing-loras"/)
assert.match(source, /data-action="toggle-lora-folders"/)
assert.match(source, /data-role="lora-folder-tree"/)
assert.match(source, /button\.dataset\.action = "select-lora-folder"/)
assert.match(source, /data-action="toggle-lora-sort-menu"/)
assert.match(source, /data-action="select-lora-sort"/)
assert.match(source, /private renderLoraFolders\(\)/)
assert.match(source, /folder\.startsWith\(`\$\{this\.selectedLoraFolder\}\/`\)/)
assert.match(source, /this\.send\("start_lora_download"/)
assert.match(source, /this\.send\("get_lora_download_status"\)/)
assert.match(source, /this\.send\("cancel_lora_download"/)
assert.doesNotMatch(source, /new WebSocket/)
assert.doesNotMatch(source, /browserReachableWebSocketUrl/)
assert.doesNotMatch(source, /compactLoraDownloadMetadata/)
assert.match(source, /WORKSPACE_STORAGE_KEY/)
assert.match(source, /private restoreWorkspaceState\(\)/)
assert.match(source, /private persistWorkspaceState\(\)/)
assert.doesNotMatch(source, /Add filename/)
assert.match(source, /\/api\/v1\/image-gen\/import/)
assert.doesNotMatch(source, /data-action="extract-preset-loras"/)
assert.match(source, /data-role="save-preset-modal"/)
assert.match(source, /dataset\.action = "preset-apply"/)
assert.match(source, /data-role="missing-lora-modal"/)
assert.match(source, /data-action="reuse-parameters"/)
assert.match(source, /data-action="use-as-init"/)
assert.match(source, /data-action="append-to-chat"/)
assert.match(source, /append_output_to_chat/)
assert.match(source, /data-action="delete-output"/)
assert.doesNotMatch(source, /data-action="open-swarm-folder"/)
assert.match(source, /data-action="open-output-library"/)
assert.match(source, /data-role="library-search"/)
assert.match(source, /Search prompts, model, LoRAs, presets/)
assert.match(source, /data-action="toggle-library-search"/)
assert.match(source, /data-action="toggle-library-selection"/)
assert.match(source, /data-action="select-library-page"/)
assert.match(source, /data-role="library-select-page"/)
assert.match(source, /private setLibrarySelection\(imageId: string, selected: boolean, extendRange: boolean\)/)
assert.match(source, /event\.shiftKey/)
assert.match(source, /Select non-starred/)
assert.match(source, /data-role="library-select-nonstarred"/)
assert.match(source, /librarySelectablePageOutputs/)
assert.match(source, /data-action="bulk-favorite-outputs"/)
assert.match(source, /data-action="toggle-current-favorite"/)
assert.match(source, /private syncFavoriteControls\(\)/)
assert.match(source, /FAVORITES_FOLDER_ID/)
assert.match(source, /data-action="bulk-move-outputs"/)
assert.match(source, /data-role="move-folder-modal"/)
assert.doesNotMatch(source, /move\.dataset\.action = "move-library-output"/)
assert.doesNotMatch(source, /data-role="bulk-folder"/)
assert.match(source, /data-action="bulk-delete-outputs"/)
assert.match(source, /data-role="library-output-check"/)
assert.match(source, /data-role="new-folder-modal"/)
assert.match(source, /data-role="new-folder-type" value="character"/)
assert.match(source, /Character folder/)
assert.match(source, /folder\.binding\?\.type === "character" && folder\.binding\.characterId === characterId/)
assert.match(source, /ss-library-folder-delete/)
assert.match(source, /element\("button", "ss-library-new-folder-card"\)/)
assert.match(source, /class="ss-library-folder-grid" data-role="library-folder-grid"/)
assert.doesNotMatch(source, /ss-library-folder-scroll|ss-library-folder-cards|class="ss-library-folder ss-library-folder-card"/)
assert.match(source, /class="ss-library-folder-header"[\s\S]*?data-action="open-visual-profile"[\s\S]*?data-role="library-grid"/)
assert.doesNotMatch(source, /ss-library-currentbar/)
assert.match(source, /data-role="library-visual-profile"/)
assert.match(source, /<\/main>\s*<[^>]+data-deferred-surface="library-visual-profile"/)
assert.doesNotMatch(source, /<details class="ss-library-visual-profile|data-modal-open|ss-library-visual-caret/)
assert.doesNotMatch(source, /ss-library-visual-modal|\.ss-library-modal-layer[^\{]*::before/)
assert.match(source, /data-role="visual-positive"/)
assert.match(source, /data-role="visual-negative"/)
assert.match(source, /data-role="visual-checkpoint"/)
assert.match(source, /data-role="visual-stack"/)
assert.match(source, /data-role="library-look-list"/)
assert.match(source, /card\.dataset\.action = "library-edit-look"/)
assert.match(source, /data-action="library-new-look"/)
assert.match(source, /data-role="library-look-editor" hidden/)
assert.match(source, /data-action="library-save-look"/)
assert.match(source, /data-action="library-set-active-look"/)
assert.match(source, /data-action="library-delete-look"/)
assert.match(source, /private libraryLookPayload\(\): CharacterVisualLook \| null/)
assert.match(source, /this\.send\("save_character_look", \{ characterId: folder\.binding\.characterId, look, activate: true \}\)/)
assert.match(source, /data-action="save-visual-profile"/)
assert.match(source, /data-role="character-look"/)
assert.match(source, /data-action="save-character-look"/)
assert.match(source, /registerCharacterEditorTab/)
assert.doesNotMatch(source, /world_book_entry_table/)
assert.doesNotMatch(source, /data-role="visual-lore-recipe"/)
assert.match(source, /data-action="save-visual-lore"/)
assert.match(source, /data-visual-tab="character"/)
assert.match(source, /data-visual-tab="persona"/)
assert.doesNotMatch(source, /data-visual-tab="lore"/)
assert.match(source, /data-studio-page="lore"/)
assert.match(source, /data-studio-page="visuals"/)
assert.match(source, /this\.chatVisualsWorkspace\?\.onMessage\(payload\)/)
assert.doesNotMatch(source, /data-action="visuals-open-lore"/)
assert.match(source, /data-role="visual-lore-root"/)
assert.match(source, /this\.visualLore\.activate\(\)/)
assert.match(source, /this\.visualLore\?\.onMessage\(payload\)/)
assert.doesNotMatch(source, /id: "visual-lorebook"/)
assert.match(source, /constructor\(private readonly ctx: FrontendContext, private readonly root: HTMLElement, private readonly pickImage:/)
assert.match(source, /this\.renderState\("Loading your native lorebooks…"\)/)
assert.match(source, /payload\?\.requestId !== this\.pending\.id/)
assert.match(source, /Activated now/)
assert.match(source, /For inline scenes, requested as whole-image reference conditioning at 0\.60 creativity/)
assert.match(source, /data-action="lore-provenance"/)
assert.match(source, /data-action="lore-toggle-manual"/)
assert.match(source, /data-role="lore-manual-count"/)
assert.doesNotMatch(source, /title="Manage native lore visual identities">Lore/)
assert.match(source, /\.ss-visual-lorebook-host svg[\s\S]*?stroke: currentColor/)
assert.match(source, /data-view="folders"|dataset\.view = landing \? "folders"/)
assert.match(source, /setOutputLibraryView\(library, landingSurface, folderSurface, landing \? "folders" : "folder"\)/)
assert.match(source, /\.ss-library-landing\[hidden\],[\s\S]*?\.ss-library-folder-view\[hidden\][\s\S]*?display:\s*none !important/)
// The rebuilt library grid keeps covers bounded; the v4 auto-fit/fixed-width
// contract was replaced by a responsive auto-fill grid with explicit frames.
assert.match(source, /\.ss-library-folder-grid \{[\s\S]*?grid-template-columns:repeat\(auto-fill,minmax\(min\(212px,100%\),1fr\)\)/)
assert.match(source, /\.ss-library-folder-preview img \{[\s\S]*?object-fit:cover/)
assert.match(source, /\.ss-library-output-button \{[\s\S]*?aspect-ratio:var\(--ss-library-preview-ratio,1\)/)
assert.match(source, /@media \(max-width: 720px\)[\s\S]*?\.ss-library-folder-grid \{ grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
assert.match(source, /\.ss-library-visual-prompts,\.ss-library-visual-options,\.ss-library-look-editor-grid \{ display:grid; grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
assert.match(source, /data-action="open-visual-profile"/)
assert.match(source, /case "output_metadata_result"/)
assert.match(source, /resolve_output_metadata/)
assert.match(source, /data-role="active-visual-pill"/)
assert.match(source, /data-action="toggle-active-visual"/)
assert.match(source, /private effectiveStack\(\)/)
assert.match(source, /private hydrateActiveVisualStack\(force = false\)/)
assert.match(source, /private setStackPresetSelection\(presetId: string\)/)
assert.match(source, /this\.hydrateActiveVisualStack\(\)/)
assert.match(source, /const items = preset\?\.items\?\.length \? preset\.items : binding\.stackSnapshot \|\| \[\]/)
assert.match(source, /binding\.checkpoint \? `checkpoint “\$\{binding\.checkpoint\}”`/)
assert.match(source, /modelSelect\.value = matchingOption\.value/)
assert.match(source, /binding\.checkpoint/)
assert.match(source, /private finalNegativePrompt\(\)/)
assert.match(source, /update_output_folder_profile/)
assert.match(source, /ss-history-menu-toggle/)
assert.match(source, /data-role="preset-stack"/)
assert.match(source, /dataset\.action = "preset-up"/)
assert.match(source, /dataset\.action = "preset-down"/)
assert.match(source, /data-role="inspector-path"/)
assert.match(source, /swarmPathVerified/)
assert.match(source, /currentLibraryPageSize/)
assert.match(source, /createOutputFolder/)
assert.match(source, /data-role="aspect"/)
assert.match(source, /data-role="size-slider"/)
assert.match(source, /data-role="link-size"/)
assert.match(source, /data-role="size-link"/)
assert.match(source, /data-role="generation-progress"/)
assert.match(source, /data-role="denoise"/)
assert.match(source, /\.ss-creativity-row\s*\{\s*grid-column:\s*1\s*\/\s*-1/)
assert.match(source, /const width = compact[\s\S]*?\? 64/)
assert.match(source, /document\.documentElement\.appendChild\(surface\)/)
assert.match(source, /destroy\(\)\s*\{[\s\S]*?surface\.remove\(\)/)
assert.match(source, /const compact = this\.collapsed/)
assert.match(source, /this\.root\.ownerDocument\.documentElement\.clientWidth/)
assert.match(source, /return this\.isMobileViewport\(\) && this\.collapsed/)
assert.doesNotMatch(source, /this\.collapsed \|\| !this\.behavior\.mobileQuickCreate/)
assert.match(source, /this\.isMobileViewport\(\)[\s\S]*?\? true[\s\S]*?: stored\.collapsed !== false/)
assert.match(source, /private activateWidget\(\): void \{[\s\S]*?this\.setCollapsed\(false\)/)
assert.match(source, /target\.style\.setProperty\("width"/)
assert.match(source, /new ResizeObserver/)
assert.match(source, /typeof ctx\.ui\.createFloatWidget === "function"[\s\S]*?\|\| createOverlayMiniplayerWidget\(\)/)
assert.match(source, /class="ss-mini-preview" data-action="mini-open" role="button"/)
assert.match(source, /this\.root\.ownerDocument\.documentElement\.appendChild\(this\.contextMenu\)/)
assert.match(source, /!this\.collapsed && !preview && target\.closest/)
assert.match(source, /mini\.dataset\.action = "mini-open"/)
assert.match(source, /private widgetSizeTargets\(\)/)
assert.match(source, /data-mobile-orb="true"[\s\S]*?this\.render\(\)/)
assert.match(source, /window\.addEventListener\("resize", this\.onWindowResize\)/)
assert.match(source, /window\.removeEventListener\("resize", this\.onWindowResize\)/)
assert.match(source, /setStudioOpen\(open: boolean\)/)
assert.match(source, /this\.behavior\.widgetEnabled && !this\.studioOpen/)
assert.match(source, /miniplayer\?\.setStudioOpen\(true\)[\s\S]*?ctx\.ui\.showModal/)
assert.match(source, /activeModal = null[\s\S]*?miniplayer\?\.setStudioOpen\(false\)/)
assert.match(source, /completionToast: false/)
assert.match(source, /tagAutoGenerate: false/)
assert.match(source, /tagPromptInjection: false/)
assert.match(source, /stripUserOnlyLoraStack: false/)
assert.match(source, /autoPrintCharacterPositive: false/)
assert.match(source, /inlineImageScale: 100/)
assert.match(source, /requiredImageMin: 0/)
assert.match(source, /requiredImageMax: 0/)
assert.match(source, /tagPromptMode: "multi"/)
assert.match(source, /tagPromptFamily: "anima"/)
assert.match(source, /data-role="tag-auto-generate"/)
assert.match(source, /data-role="tag-prompt-injection"/)
assert.match(source, /data-role="tag-prompt-mode"/)
assert.match(source, /data-role="prompt-family"/)
assert.match(source, /id:"anima", label:"Anima"/)
assert.match(source, /id:"illustrious", label:"Illustrious"/)
assert.match(source, /data-role="required-image-min"/)
assert.match(source, /data-role="required-image-max"/)
assert.match(source, /0–0 lets the model decide/)
assert.match(source, /data-action="copy-tag-protocol"/)
assert.match(source, /data-role="character-base-tags"/)
assert.match(source, /data-action="save-character-base-tags"/)
assert.match(source, /data-action="clear-character-base-tags"/)
assert.match(source, /case "character_base_tags_result"/)
assert.match(source, /request="generate"/)
assert.match(source, /aspect="4:3"/)
assert.match(source, /character="active"/)
assert.match(source, /persona="active"/)
assert.match(source, /character="none" means the active chat character must not be visible/)
assert.match(source, /persona="none" means the active persona is not visibly rendered or identity-conditioned/)
assert.match(source, /character="active" selects the active character card as an available visual identity source/)
assert.match(source, /Visible-subject count equals the number of resolved people/)
assert.match(source, /visible count: 1boy, 1girl/)
assert.match(source, /left boy \[character\]: short black hair/)
assert.match(source, /shared interaction: sharing food/)
assert.match(source, /Copy \$\{promptFamilyLabel\(this\.behavior\.tagPromptFamily\)\} example/)
assert.match(source, /may compile eligible multi-subject scene plans into native SwarmUI <region:x,y,width,height,strength>/)
assert.match(source, /Do not invent coordinates or write <region:\.\.\.> directives yourself/)
assert.match(source, /Macro reference/)
assert.match(source, /ss-macro-guide-grid/)
assert.match(source, /\{\{char_base\}\}/)
assert.match(source, /class ChatVisualsController/)
assert.match(source, /ss-launcher-visuals-button/)
assert.match(source, /data-role="persona-visual-preset"/)
assert.match(source, /data-role="lumiverse-persona-preset"/)
assert.match(source, /data-role="lumiverse-character-preset"/)
assert.match(source, /\/api\/v1\/image-gen\/export/)
assert.match(source, /readPresets\("persona"\)/)
assert.match(source, /readPresets\("character"\)/)
assert.match(source, /\/api\/v1\/image-gen\/preset-bindings\/\$\{kind\}\//)
assert.match(source, /importCharacterPrompt/)
assert.match(source, /sourcePresetId: this\.importedCharacterSourcePresetId/)
assert.match(source, /data-role="persona-binding-state"/)
assert.match(source, /data-role="character-binding-state"/)
assert.match(source, /private refreshBindingIndicators\(\): void/)
assert.match(source, /Unsaved changes/)
assert.match(source, /Bound to active persona/)
assert.match(source, /Character visuals bound/)
assert.match(source, /academyWorkspaceHeading\("visuals","Visuals","Character identities, looks and persona profiles",CHAT_VISUALS_ICON\)/)
assert.doesNotMatch(source, /Bind image identity without crowding the generation modal/)
assert.doesNotMatch(source, /Chat visual bindings are synchronized\./)
assert.match(source, /data-role="character-stack"/)
assert.match(source, /data-role="character-checkpoint"/)
assert.match(source, /Current Studio · Custom/)
assert.match(source, /this\.send\("save_chat_visuals"/)
assert.match(source, /data-role="active-persona-visual-pill"/)
assert.match(source, /stack: this\.stackExportItems\(\)/)
assert.match(source, /class TaggedImageController/)
assert.match(source, /tagFingerprints/)
assert.match(source, /this\.tagFingerprints\.get\(receipt\) === fingerprint/)
assert.match(source, /figure\[data-swarm-studio-image="true"\]/)
assert.match(source, /data-swarm-studio-inline-action/)
assert.match(source, /private eventClosest<T extends HTMLElement>\([\s\S]*?event\.composedPath\(\)[\s\S]*?node\.matches\(selector\)[\s\S]*?node\.closest<T>\(selector\)/)
assert.match(source, /handleInlineClick[\s\S]*?this\.eventClosest<HTMLElement>\([\s\S]*?\[data-swarm-studio-inline-action\][\s\S]*?stopImmediatePropagation\(\)/)
assert.match(source, /handleInlineContextMenu[\s\S]*?this\.eventClosest<HTMLElement>\([\s\S]*?figure\[data-swarm-studio-image="true"\]\[data-swarm-studio-job-id\][\s\S]*?stopImmediatePropagation\(\)/)
assert.match(source, /handleInlineKeyDown[\s\S]*?this\.eventClosest<HTMLElement>\([\s\S]*?\[data-swarm-studio-inline-action\][\s\S]*?stopImmediatePropagation\(\)/)
assert.match(source, /window\.addEventListener\("click", this\.handleInlineClick, true\)/)
assert.match(source, /window\.addEventListener\("contextmenu", this\.handleInlineContextMenu, true\)/)
assert.match(source, /window\.addEventListener\("keydown", this\.handleInlineKeyDown, true\)/)
assert.match(source, /window\.removeEventListener\("click", this\.handleInlineClick, true\)/)
assert.match(source, /window\.removeEventListener\("contextmenu", this\.handleInlineContextMenu, true\)/)
assert.match(source, /window\.removeEventListener\("keydown", this\.handleInlineKeyDown, true\)/)
assert.doesNotMatch(source, /document\.(?:add|remove)EventListener\("(?:click|contextmenu|keydown)", this\.handleInline/)
assert.match(source, /Regenerate with Studio settings/)
assert.match(source, /Edit prompt in Quick Create/)
assert.match(source, /label: "Remove from chat", danger: true/)
assert.match(source, /type: "remove_tagged_image_from_chat"/)
assert.match(source, /promptOverride: overrides\.prompt/)
assert.match(source, /negativePromptOverride: overrides\.negativePrompt/)
assert.match(source, /type: "retry_tagged_job"/)
assert.match(source, /type: "retry_tagged_attachment"/)
assert.match(source, /type: "list_tagged_jobs"/)
assert.match(source, /case "tagged_image_jobs_result"|payload\?\.type === "tagged_image_jobs_result"/)
assert.match(source, /payload\?\.type === "tagged_message_reconciled"/)
assert.match(source, /payload\?\.type === "tagged_image_removed"/)
assert.match(source, /this\.reconcileMessage\(\{ \.\.\.payload\.data, removed: true \}\)/)
assert.doesNotMatch(source, /this\.ctx\.chats\.updateMessage\(/)
assert.match(source, /native[\s\S]*?MESSAGE_EDITED/)
assert.match(source, /job\.status === "ready" && !job\.inserted/)
assert.match(source, /class="primary" data-action="attach">Attach image/)
assert.match(source, /grid-template-columns: auto minmax\(0, 1fr\) auto/)
assert.match(source, /registerTagInterceptor\.call\(/)
assert.match(source, /const registerTagInterceptor = ctx\.messages\?\.registerTagInterceptor/)
assert.match(source, /typeof registerTagInterceptor === "function"/)
assert.match(source, /Inline image tags require a newer Lumiverse build; Studio UI remains available/)
assert.doesNotMatch(source, /ctx\.messages\.registerTagInterceptor\(/)
assert.ok(
  source.indexOf("ctx.ui.registerDrawerTab") < source.indexOf("ctx.messages?.registerTagInterceptor"),
  "the core drawer must register before optional tag interception",
)
assert.match(source, /tagName: "swarm-image", attrs: \{ request: "generate" \}, removeFromMessage: true/)
assert.match(source, /function createRequestId\(/)
assert.doesNotMatch(source, /crypto\.randomUUID\(\)/)
assert.match(source, /function reportStudioError\(/)
assert.match(source, /reportStudioError\(`Backend \$\{String\(payload\?\.type \|\| "message"\)\}`/)
assert.match(source, /reportStudioError\(\s*"Image generation event"/)
assert.match(source, /add\("loras", serializeSwarmPresetList\(/)
assert.match(source, /add\(\s*"loraweights",\s*serializeSwarmPresetList\(/)
assert.doesNotMatch(source, /add\("loras", JSON\.stringify\(/)
assert.match(source, /img\[data-swarm-studio-slot\][\s\S]*?object-fit: cover !important/)
assert.match(source, /messages\.renderWidget\(/)
assert.match(source, /type: "tag_generate"/)
assert.match(source, /Retry with current Studio settings/)
assert.doesNotMatch(source, /class="spinner" aria-label="Generating"/)
assert.match(source, /shouldRenderPlaceholder/)
assert.match(source, /settledTagLookups/)
assert.match(source, /settledMessageTargets/)
assert.match(source, /payload\.isStreaming !== true/)
assert.match(source, /job\.tagFingerprint === fingerprint \|\|/ )
assert.match(source, /retrySettledAttachment/)
assert.match(source, /messageId: this\.settledMessageTargets\.get\(job\.id\)|const messageId = this\.settledMessageTargets\.get\(job\.id\)/)
assert.match(source, /type: "retry_tagged_attachment"/)
assert.match(source, /Message illustration complete · synced to Studio/)
assert.match(source, /if \(!this\.snapshotValue\.active \|\| !this\.snapshotValue\.jobId\) return/)
assert.match(source, /payload\?\.data\?\.tagAutomation/)
assert.match(source, /case "tagged_generation_result"/)
assert.match(source, /Output synced to Studio/)
assert.match(source, /swarm-studio-image-/)
assert.match(source, /widgetEnabled: true/)
assert.match(source, /mobileQuickCreate: false/)
assert.match(source, /data-role="widget-enabled"/)
assert.match(source, /data-role="mobile-quick-create"/)
assert.match(source, /data-action="edit-prompt"/)
assert.match(source, /open_text_editor/)
assert.match(source, /text_editor_result/)
assert.match(source, /window\.requestAnimationFrame/)
assert.match(source, /typeof this\.widget\.setVisible === "function"[\s\S]*?this\.root\.hidden = !visible/)
assert.doesNotMatch(source, /ss-mini-reopen/)
assert.match(source, /Lumi's float widget makes its entire chrome draggable[\s\S]*event\.stopPropagation\(\)/)
assert.match(source, /target\.closest\("button, input, textarea, select, a, \[data-action\]"\)/)
assert.match(source, /<select class="ss-select" data-role="sampler"/)
assert.match(source, /<select class="ss-select" data-role="scheduler"/)
assert.match(source, /data-role="presets"/)
assert.match(source, /return applySwarmPresetTokens\(composed, presets\)/)
assert.match(source, /=== "presets"\) delete parsed\[key\]/)
assert.doesNotMatch(source, /parsed\.presets\s*=\s*presets/)
assert.match(source, /data-role="history-page"/)
assert.match(source, /data-role="output-library"/)
assert.match(source, /ss-library-close[\s\S]*?data-role="library-close"/)
assert.doesNotMatch(source, /ss-library-mobile-close/)
assert.match(source, /safe-area-inset-top/)
assert.match(source, /safe-area-inset-right/)
assert.match(source, /safe-area-inset-bottom/)
assert.match(source, /--app-interactive-safe-top/)
assert.match(source, /html\[data-ios-pwa\] \.ss-output-library \{[\s\S]*?position: absolute/)
assert.match(source, /\.ss-library-head-copy \.ss-muted \{[\s\S]*?min-width: 0;[\s\S]*?text-overflow: ellipsis/)
assert.match(source, /querySelector<HTMLButtonElement>\('\[data-role="library-close"\]'\)\?\.focus\(\{ preventScroll: true \}\)/)
assert.match(source, /private syncVisibleLibrarySelection\(\): void/)
assert.match(source, /this\.setLibrarySelection\([\s\S]*?this\.syncVisibleLibrarySelection\(\)/)
assert.match(source, /private toggleLibraryPageSelection\(\): void[\s\S]*?this\.syncVisibleLibrarySelection\(\)/)
assert.match(source, /data-role="mobile-stack-preset"/)
assert.match(source, /data-mobile-pane="create"/)
assert.match(source, /data-mobile-pane="create"/)
assert.match(source, /data-resize="generation"/)
assert.match(source, /data-resize="history"/)
assert.doesNotMatch(source, /data-resize="dock"/)
assert.doesNotMatch(source, /data-resize="lora-split"/)
assert.match(source, /data-resize="prompt"/)
assert.doesNotMatch(source, /fitPreviewToAspect|outputResizeObserver/)
assert.match(source, /fitInspectorToSpace/)
assert.match(source, /data-role="inspector-positive"/)
assert.match(source, /data-role="inspector-presets"/)
assert.match(source, /ss-stack-preview/)
assert.match(source, /data-action="toggle-config"/)
assert.match(source, /class="ss-settings-layer"/)
assert.match(source, /class="ss-settings-tabs"/)
assert.match(source, /data-settings-tab="general"/)
assert.match(source, /data-settings-tab="theme"/)
assert.match(source, /data-settings-tab="metadata"/)
assert.match(source, /data-role="tag-protocol-prompt"/)
assert.match(source, /data-action="reset-tag-protocol"/)
assert.match(source, /data-action="save-tag-protocol"/)
assert.match(source, /data-role="strip-user-only-lora-stack"/)
assert.match(source, /if \(action === "clear-stack"\) \{[\s\S]*?this\.scheduleStudioProfileSync\(\)/)
assert.match(source, /private loadStackPreset\([\s\S]*?this\.renderStack\(\)[\s\S]*?this\.scheduleStudioProfileSync\(\)/)
assert.match(source, /private hydrateActiveVisualStack\([\s\S]*?profileChanged[\s\S]*?this\.scheduleStudioProfileSync\(\)/)
assert.match(source, /data-role="auto-print-character-positive"/)
assert.match(source, /data-action="set-inline-image-scale"/)
assert.match(source, /data-swarm-studio-inline-scale/)
assert.match(source, /tagged_image_jobs_result[\s\S]*?!this\.settledTaggedJobIds\.has/)
assert.match(source, /case "tagged_image_job"[\s\S]*?this\.adoptTaggedJob\(data\)/)
assert.match(source, /data\.status === "ready"[\s\S]*?this\.settleTaggedJob\(jobId, taggedJobId\)/)
assert.match(source, /case "tagged_generation_result"[\s\S]*?this\.settleTaggedJob\(taggedJobId, String\(data\?\.taggedJob\?\.id \|\| ""\)\)/)
assert.match(source, /private currentJobSource: "manual" \| "tagged" \| ""/)
assert.match(source, /payload\?\.imageUrl[\s\S]*?\/api\/v1\/image-gen\/results\//)
assert.match(source, /onImageGenerationEvent[\s\S]*?type === "complete"[\s\S]*?this\.complete\(jobId/)
assert.match(source, /completedSource === "tagged"[\s\S]*?this\.settleTaggedJob\(completedJobId\)/)
assert.match(source, /Generation complete\. Final output saved by Lumiverse\./)
assert.match(source, /private readonly settledGenerationJobIds = new Set<string>\(\)/)
assert.match(source, /generation_started[\s\S]*?settledGenerationJobIds\.has\(jobId\)/)
assert.match(source, /generation_progress[\s\S]*?settledGenerationJobIds\.has/)
assert.match(source, /generation_result"?:?[\s\S]*?rememberSettledGenerationJob/)
assert.match(source, /activeTaggedAttempts = new Map<string, string>\(\)/)
assert.match(source, /currentActivitySource: "manual" \| "tagged" \| ""/)
assert.match(source, /settleTaggedJob\(taggedJobId, String\(data\?\.taggedJob\?\.id \|\| ""\)\)/)
assert.match(source, /this\.currentJobSource === "tagged"[\s\S]*?this\.activeTaggedJobs\.has\(jobId\)[\s\S]*?\? "tagged" : "manual"/)
assert.match(source, /activeTaggedAttempts\.get\(taggedJobId\)/)
assert.match(source, /data-action="set-theme"/)
assert.match(source, /type StudioTheme = "lumiverse" \| "custom"/)
assert.match(source, /studioAppearanceIsCustom/)
assert.match(source, /FRAME_WALL_ICON/)
assert.doesNotMatch(source, /STUDIO_ICON/)
assert.match(source, /SPARKLE_ICON/)
assert.match(source, /ss-launcher-corner/)
assert.match(source, /ss-launcher-emblem/)
assert.match(source, /ss-launcher-wordmark/)
assert.match(source, /"Open Studio"/)
assert.match(source, /LIBRARY_ICON\}<span>Open Library<\/span>/)
assert.doesNotMatch(source, /Moonbloom|Sakura|Verdant/)
assert.match(source, /data-role="appearance-color"/)
assert.match(source, /data-role="appearance-radius"/)
assert.match(source, /data-color-key="\$\{color.key\}"/)
assert.doesNotMatch(source, /data-role="appearance-opacity"/)
assert.doesNotMatch(source, /data-role="appearance-surface"/)
assert.match(source, /data-role="appearance-blur"/)
assert.match(source, /data-role="custom-css"/)
assert.match(source, /data-action="apply-custom-css"/)
assert.match(source, /data-action="reset-appearance"/)
assert.match(source, /data-settings-tab="generation"/)
assert.match(source, /data-settings-panel="generation"/)
assert.match(source, /data-action="set-request-mode"/)
assert.match(source, /data-role="parser-connection"/)
assert.match(source, /data-role="parser-model"/)
assert.match(source, /data-role="parser-model-options"/)
assert.match(source, /list_parser_models/)
assert.match(source, /case "parser_models_result"/)
assert.match(source, /parserConnections/)
assert.match(source, /requestMode: "inline" \| "parser"/)
assert.match(source, /parserConnectionId: behavior\.parserConnectionId/)
assert.match(source, /parserModel: behavior\.parserModel/)
assert.match(source, /--lumiverse-primary/)
assert.match(source, /\.ss-topbar\s*\{[\s\S]*?z-index:\s*60/)
assert.match(source, /\.ss-workflow-modal:is\(\[data-role="move-folder-modal"\],\s*\[data-role="new-folder-modal"\]\)\s*\{\s*z-index:\s*2147483200/)
assert.match(source, /loraMatchScore/)
assert.match(source, /@media \(max-width: 720px\)/)
assert.doesNotMatch(source, /\.ss-inspector-actions \[data-action="open-output-library"\]/)

console.log("frontend behavior contract: ok")
