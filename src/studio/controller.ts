const LIBRARY_PREVIEW_SHAPES = [
  { name: "square", label: "Square 1:1", ratio: 1, icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>' },
  { name: "landscape", label: "Landscape 4:3", ratio: 4 / 3, icon: LANDSCAPE_ICON },
  { name: "portrait", label: "Portrait 3:4", ratio: 3 / 4, icon: PORTRAIT_ICON },
] as const

const PROTOCOL_FAMILY_DESCRIPTIONS: Record<ScenePromptFamily, string> = {
  auto: "Uses provider architecture, then checkpoint-name hints. MOSS defaults to Caption; layout is opt-in.",
  anima: "Hybrid tags and prose, with native spatial language.",
  "anima-aesthetic": "Hybrid tags and prose without standalone score metadata.",
  "anima-regional": "Opt-in Swarm regional conditioning for subject placement.",
  illustrious: "Booru tags with regional subject conditioning.",
  moss: "Natural-language captions without imposed layout.",
  "moss-bbox": "Swarm converts object boxes and supports native presets.",
  "moss-layout": "Native JSON supports positioned text and objects. Clear Swarm presets and custom prompt/workflow overrides first.",
  krea: "Natural-language scene descriptions and quoted visible text.",
}

// View-only parent for managed expression folders. Never persist or send as a folder ID.
const LIBRARY_EXPRESSIONS_GROUP = "__studio_expression_folders__"
const LIBRARY_CAST_USAGE = {
  cast: { label: "Cast asset", hint: "Referenced by a saved Cast, wardrobe or detached character." },
  original: { label: "Original", hint: "Known retained source or ancestor of a current Cast asset. Deleting it may prevent source-based refinement." },
  unused: { label: "Unused", hint: "No current Cast reference or known source lineage. Other host or extension references may exist." },
  unchecked: { label: "Unchecked", hint: "Cast usage could not be verified." },
} as const
type LibraryCastUsage = keyof typeof LIBRARY_CAST_USAGE
function libraryCastUsage(output: any): LibraryCastUsage {
  return Object.hasOwn(LIBRARY_CAST_USAGE, output?.castUsage ?? "") ? output.castUsage : "unchecked"
}
function isManagedExpressionFolder(id: string): boolean {
  return id.startsWith("cast:") || id.startsWith("cast-group:")
}
function isLibraryFolderLanding(id: string): boolean {
  return id === "__landing__" || id === LIBRARY_EXPRESSIONS_GROUP
}

class StudioController {
  private readonly backgroundActivity:CastBackgroundActivityTracker
  private backgroundRetryRequest=""
  private backgroundRetryTimer=0
  private backgroundRetryError=""
  private backgroundRetryIdentity=""
  private readonly ctx: FrontendContext
  private readonly modal: any
  private readonly root: HTMLElement
  private readonly activity: MiniPlayerController | null
  private readonly onThemeChange: (theme: StudioTheme) => void
  private readonly onAppearanceChange: (appearance: StudioAppearance) => void
  private readonly onBehaviorChange: (behavior: StudioBehavior) => void
  private appearance = defaultStudioAppearance()
  private behavior: StudioBehavior
  private appearanceControlsInitialized = false
  private protocolPromptInitialized = false
  private readonly state: StudioState
  private readonly mobileMedia = window.matchMedia("(max-width: 720px)")
  private pendingLayoutDialog: HTMLDialogElement | null = null
  private readonly completeModalLayout = () => {
    this.pendingLayoutDialog = null
    if (!this.disposed) this.handleMobileLayout()
  }
  private readonly handleMobileLayout = () => {
    // Moving an ancestor of an open native dialog removes it from the top layer.
    // Let its own close lifecycle finish before portaling the Studio shell.
    const openDialog = this.root.querySelector<HTMLDialogElement>("dialog[open]")
    if (openDialog) {
      if (this.pendingLayoutDialog !== openDialog) {
        this.pendingLayoutDialog?.removeEventListener("close", this.completeModalLayout)
        this.pendingLayoutDialog = openDialog
        openDialog.addEventListener("close", this.completeModalLayout, { once: true })
      }
      return
    }
    const view = this.studioView
    this.toggleFullscreen(this.desktopFullscreen)
    this.setMobileTab(this.get<HTMLElement>(".ss-shell").dataset.mobileTab || "create")
    if (view === "cast" || view === "lore" || view === "visuals" || view === "edit" || view === "finalize") this.setStudioView(view)
  }
  private readonly updatePresetViewport = () => {
    const viewport = window.visualViewport
    const shell = this.root.querySelector<HTMLElement>(".ss-shell")
    if (!shell) return
    shell.style.setProperty("--ss-modal-viewport-top", `${viewport?.offsetTop || 0}px`)
    shell.style.setProperty("--ss-modal-viewport-height", `${viewport?.height || window.innerHeight}px`)
  }
  private loraPage = 0
  private loraFilterKey = ""
  private lorasDirty = true
  private loraSearchTimer: ReturnType<typeof setTimeout> | null = null
  private readonly loraCards = new Map<string, { signature: string; node: HTMLElement }>()
  private folderTreeKey = ""
  private readonly previewRequests = new Map<string, { connectionId: string; name: string }>()
  private previewObserver: IntersectionObserver | null = null
  private previewEpoch = 0
  private readonly previewLoads = new WeakMap<HTMLImageElement, { url: string; epoch: number }>()
  private readonly previewCache = new Map<string, string>()
  private readonly requestedPreviews = new Set<string>()
  private connectionRequestId = ""
  private bootstrapRequestId = ""
  private deferConnectionDiscovery = false
  private connectionHydrated = false
  private workflowCatalogDeferred = false
  private workflowCatalogRequestId = ""
  private pendingCatalogWorkflow: { name: string; open: boolean; restore: WorkflowDraft | null } | null = null
  private pendingConnectionAction: (() => void) | null = null
  private workflowRequestId = ""
  private generating = false
  private currentJobId = ""
  private currentJobConnectionId = ""
  private currentJobSource: "manual" | "tagged" | "" = ""
  private readonly activeTaggedJobs = new Map<string, any>()
  private readonly activeTaggedAttempts = new Map<string, string>()
  private readonly taggedLivePreviews = new TaggedLivePreviewCache()
  private readonly settledGenerationJobIds = new Set<string>()
  private readonly settledTaggedJobIds = new Set<string>()
  private progressStep = 0
  private pendingDraftRestore: StudioDraft | null = null
  private pendingTaggedPrompt: { prompt: string; negativePrompt: string } | null = null
  private pendingWorkflowRestore: WorkflowDraft | null = null
  private workflowOpenOnLoad = true
  private readonly workflowValues = new Map<string, unknown>()
  private readonly workflowEnabled = new Set<string>()
  private readonly workflowImageValues = new Map<string, string>()
  private pendingGeneration: GenerationDetails | null = null
  private preGenerationImage: CurrentImage | null = null
  private imageScale = 1
  private previewAspect = 1
  private libraryFolderId = "__landing__"
  private expressionDialog: HTMLDialogElement | null = null
  private expressionRequests = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; progress?: StudioExpressionProgress; stop?: () => void }>()
  private libraryPage = 0
  private libraryLoaded = false
  private libraryInventoryRequestId = ""
  private libraryInventoryPending: { outputs: any[]; folders: OutputFolder[]; total: number; started: boolean } | null = null
  private libraryInventoryFrame = 0
  private libraryInventoryNotice = ""
  private libraryPageSize = outputLibraryPageSize(window.innerWidth)
  private libraryPreviewShape: (typeof LIBRARY_PREVIEW_SHAPES)[number] = LIBRARY_PREVIEW_SHAPES[0]
  private libraryGridObserver: ResizeObserver | null = null
  private readonly librarySelection = new Set<string>()
  private librarySelectionAnchorId = ""
  private librarySearchOpen = false
  private librarySelectionMode = false
  private folderDeleteAbort: AbortController | null = null
  private avatarCropAbort: AbortController | null = null
  private libraryUploadAbort: AbortController | null = null
  private characterImageActionPending = false
  private librarySelectOnlyNonStarred = false
  private libraryUsageFilter: LibraryCastUsage | "all" = "all"
  private libraryExpressionDeleteRequestId = ""
  private libraryVisualMode: "profile" | "look" = "profile"
  private libraryLookId = ""
  private parserModelRequestId = ""
  private hydratedVisualCharacterId = ""
  private pendingCreatedFolder: { name: string; bindingType: "unbound" | "character" } | null = null
  private missingLoras: StackPresetItem[] = []
  private loraDownloadRequestId = ""
  private loraDownloadJobId = ""
  private loraDownloadActive = false
  private handledLoraDownloadJobId = ""
  private selectedLoraFolder: string | null = null
  private loraFoldersOpen = false
  private pendingPresetParamMap: Record<string, string> = {}
  private pendingMoveImageIds: string[] = []
  private outputMetadataRequestId = ""
  private pendingMetadataAction: "reuse" | "init" | "" = ""
  private inspectorResizeObserver: ResizeObserver | null = null
  private desktopFullscreen = false
  private fullscreenAnchor: Comment | null = null
  private stopActiveResize: (() => void) | null = null
  private profileSyncTimer: ReturnType<typeof setTimeout> | null = null
  private studioView: "generate" | "styles" | "cast" | "lore" | "visuals" | "edit" | "finalize" = "generate"
  private editWorkspace: StudioEditWorkspace | null = null
  private finalizeWorkspace: StudioFinalizeWorkspace | null = null
  private finalizeWorkspaceId=""
  private inlineRecipeChoices: FinalizeRecipe[] | null = null
  private inlineRecipeLoading = false
  private manualAnimaRefs: (StudioExpressionImage|null)[]=[null,null]
  private manualAnimaPair=""
  private manualAnimaBusy=false
  onOpenUpdateNotice: (()=>void)|null=null
  private manualAnimaEpoch=0
  private referenceMethodSettings=new Map<string,{model:string;encoder:string;vae:string;strength:string;purpose:string}>()
  private activeReferenceMethod="anima"
  private editUpscaleAccept: ((image:CurrentImage)=>Promise<void>) | null = null
  private visualLore: VisualLorebookHostController | null = null
  private readonly manualLoreSelection = new Map<string, ManualLoreSelection>()
  private chatVisualsWorkspace: ChatVisualsController | null = null
  private castWorkspace: StudioCastWorkspace | null = null
  private stageDirectionData: {chatId:string;groupId:string;groupName:string;global:StageDirectionConfig;cast:StageDirectionConfig|null;chat:StageDirectionConfig|null}|null=null
  private stageDirectionScope:'global'|'cast'|'chat'='global'
  private stageDirectionRequest=''
  private stageDirectionTimer=0
  private diagnosticRequest = ""
  private diagnosticTimer = 0
  private diagnosticTimeout = 0
  private diagnosticCaptureId = ""
  private diagnosticCursor = -1
  private diagnosticLines: string[] = []
  private diagnosticLive = true
  private renderStyles: StudioRenderStyle[] = []
  private studioDefaults: StudioGenerationDefaults | null = null
  private activeRenderStyleId = ""
  private nativeImageGenReady = false
  private nativeSavePending = false
  private inspectorReturnFocus: HTMLElement | null = null
  private inpaintSession: StudioInpaintSession | null = null
  private inpaintJobId = ""
  private inlineInpaint: { target: StudioInlineImageTarget; requestId: string; image?: CurrentImage; workspace?:boolean } | null = null
  private libraryPicker: {
    kind: "reference" | "saved" | "replace"
    folderId?: string
    initialId?: string
    excludedId?: string
    choose: (image: StudioExpressionImage) => void | Promise<void>
    onExit?: () => void
    pending: boolean
  } | null = null
  private upscaleRequestId = ""
  private upscaleOptionsRequestId = ""
  private upscaleWorkflowRequestId = ""
  private upscaleSession: StudioUpscaleSession | null = null
  private toolSettings:StudioToolSettings|null=null
  private disposed = false
  private readonly handleKeyDown = (event: KeyboardEvent) => {
    if (this.toolSettings?.open) return
    if (this.referenceLinkDialog?.open || (event.key === "Escape" && this.root.querySelector(".ss-settings-help-popover:popover-open"))) return
    if (event.key === "Escape" && event.target instanceof Node && this.root.querySelector('.ss-edit-workspace [data-op="layer-menu"][aria-expanded="true"], .ss-edit-workspace[data-edit-pen="true"]') && (event.target instanceof Element && event.target.closest(".ss-edit-workspace"))) return
    if (event.key === "Escape") {
      const meta = this.root.querySelector<HTMLElement>('[data-role="lora-meta-layer"]')
      if (meta && !meta.hidden) { meta.hidden = true; event.stopPropagation(); return }
    }
    if (this.expressionDialog?.open) return
    if (this.root.querySelector<HTMLDialogElement>(".ss-avatar-crop[open], .ss-confirm-folder[open], .ss-inpaint-dialog[open], .ss-upscale-dialog[open], .ss-cast-workspace dialog[open]")?.open) return
    if (event.key !== "Escape") return
    const loraSortMenu = this.root.querySelector<HTMLElement>('[data-role="lora-sort-menu"]')
    if (loraSortMenu && !loraSortMenu.hidden) {
      this.closeLoraSortMenu()
      event.stopPropagation()
      return
    }
    const loraFolderSidebar = this.root.querySelector<HTMLElement>('[data-role="lora-folder-sidebar"]')
    if (loraFolderSidebar && !loraFolderSidebar.hidden && window.matchMedia("(max-width: 720px)").matches) {
      this.toggleLoraFolders(false)
      event.stopPropagation()
      return
    }
    const config = this.root.querySelector<HTMLElement>('[data-role="config-popover"]')
    if (config && !config.hidden) {
      this.closeConfigPopover()
      event.stopPropagation()
      return
    }
    const newFolder = this.root.querySelector<HTMLElement>('[data-role="new-folder-modal"]')
    if (newFolder && !newFolder.hidden) {
      this.closeNewFolderModal()
      event.stopPropagation()
      return
    }
    const inspector = this.root.querySelector<HTMLElement>('[data-role="inspector"]')
    const workflow = this.root.querySelector<HTMLElement>('[data-role="workflow-modal"]')
    if (workflow && !workflow.hidden) {
      this.closeWorkflowSetup()
      event.stopPropagation()
      return
    }
    const savePreset = this.root.querySelector<HTMLElement>('[data-role="save-preset-modal"]')
    if (savePreset && !savePreset.hidden) {
      this.closeSavePresetModal()
      event.stopPropagation()
      return
    }
    const presetManager = this.root.querySelector<HTMLElement>('[data-role="preset-manager-modal"]')
    if (presetManager && !presetManager.hidden) {
      this.closePresetManager()
      event.stopPropagation()
      return
    }
    const moveFolder = this.root.querySelector<HTMLElement>('[data-role="move-folder-modal"]')
    if (moveFolder && !moveFolder.hidden) {
      this.closeMoveFolderModal()
      event.stopPropagation()
      return
    }
    if (inspector && !inspector.hidden) {
      this.closeInspector()
      event.stopPropagation()
      return
    }
    const library = this.root.querySelector<HTMLElement>('[data-role="output-library"]')
    if (library && !library.hidden) {
      this.closeOutputLibrary()
      event.stopPropagation()
      return
    }
    const missingLoras = this.root.querySelector<HTMLElement>('[data-role="missing-lora-modal"]')
    if (missingLoras && !missingLoras.hidden) {
      this.closeMissingLoras()
      event.stopPropagation()
      return
    }
    const shell = this.root.querySelector<HTMLElement>(".ss-shell")
    if (shell?.classList.contains("ss-fullscreen-layer")) {
      this.toggleFullscreen(false)
      event.stopPropagation()
    }
  }

  constructor(
    ctx: FrontendContext,
    modal: any,
    onThemeChange: (theme: StudioTheme) => void,
    onAppearanceChange: (appearance: StudioAppearance) => void,
    behavior: StudioBehavior,
    onBehaviorChange: (behavior: StudioBehavior) => void,
    activity: MiniPlayerController | null = null,
    backgroundActivity = new CastBackgroundActivityTracker(),
    libraryOnly = false,
  ) {
    this.deferConnectionDiscovery = libraryOnly
    this.ctx = ctx
    this.modal = modal
    this.root = modal.root
    this.activity = activity
    this.backgroundActivity = backgroundActivity
    this.onThemeChange = onThemeChange
    this.onAppearanceChange = onAppearanceChange
    this.behavior = { ...behavior }
    this.onBehaviorChange = onBehaviorChange
    this.state = {
      connections: [],
      parserConnections: [],
      parserModels: [],
      connection: null,
      models: [],
      checkpoints: [],
      loras: [],
      stack: [],
      stackPresets: [],
      swarmPresets: [],
      swarmParameters: [],
      swarmWorkflows: [],
      workflowError: "",
      selectedWorkflow: null,
      canManagePresets: false,
      selectedPresets: [],
      samplers: [],
      schedulers: [],
      outputs: [],
      outputTotal: 0,
      outputOffset: 0,
      outputLimit: 12,
      outputFolders: [],
      libraryOutputs: [],
      activeChat: null,
      permissions: {},
      hasMetadataToken: false,
      currentImage: null,
      initImage: null,
      characterBaseTags: {
        characterId: "",
        characterName: "",
        tags: "",
        source: "none",
      },
      chatVisuals: null,
    }
    this.buildV3()
    this.restoreWorkspaceState()
    this.bind()
    this.syncReferenceControls()
    this.updateContextControls()
    this.updatePresetViewport()
    window.visualViewport?.addEventListener("resize", this.updatePresetViewport)
    window.visualViewport?.addEventListener("scroll", this.updatePresetViewport)
    window.addEventListener("resize", this.updatePresetViewport)
    this.get<HTMLElement>('[data-role="rail-history"] > summary').addEventListener("click", event => {
      if (this.mobileMedia.matches) event.preventDefault()
    })
    this.mobileMedia.addEventListener("change", this.handleMobileLayout)
    if (typeof ResizeObserver !== "undefined") {
      this.inspectorResizeObserver = new ResizeObserver(() => this.fitInspectorToSpace())
      this.inspectorResizeObserver.observe(this.get<HTMLElement>('[data-role="inspector-stage"]'))
      const libraryGrid = this.get<HTMLElement>('[data-role="library-grid"]')
      this.libraryGridObserver = new ResizeObserver(() => {
        if (!libraryGrid.clientHeight || isLibraryFolderLanding(this.libraryFolderId)) return
        if (this.measureLibraryPageSize()) this.renderOutputLibrary()
      })
      this.libraryGridObserver.observe(libraryGrid)
    }
    document.addEventListener("keydown", this.handleKeyDown, true)
    this.setRunStatus("Loading Lumiverse connections…")
    this.renderBackgroundActivity()
    const activitySnapshot = this.activity?.snapshot()
    this.pendingDraftRestore = activitySnapshot?.draft || null
    if (activitySnapshot?.latestImage) this.setCurrentImage(activitySnapshot.latestImage)
    if (activitySnapshot?.active) {
      this.generating = true
      this.currentJobId = activitySnapshot.jobId
      this.currentJobConnectionId = activitySnapshot.connectionId
      this.setGenerating(true)
      if (activitySnapshot.preview) {
        this.showLivePreview(activitySnapshot.preview, activitySnapshot.step, activitySnapshot.totalSteps)
      } else {
        this.updateGenerationProgress(activitySnapshot.step, activitySnapshot.totalSteps)
      }
    }
    this.bootstrapRequestId = this.send("bootstrap", { deferModels: true })
    void nativeImageGenAvailable().then(available => { if (!this.disposed) { this.nativeImageGenReady = available; this.renderStyleOptions() } })
    this.send("get_lora_download_status")
    this.send("list_cast_background_jobs")
    this.send("list_cast_genesis_activity")
  }

  dispose(): void {
    this.toolSettings?.close()
    this.referenceLinkDialog?.close()
    this.referenceCopyAbort.abort()
    this.persistWorkspaceState()
    this.syncFullscreenRoot(false)
    this.syncStudioProfile()
    this.disposed = true
    this.stopDiagnosticPolling()
    window.clearTimeout(this.backgroundRetryTimer);this.backgroundRetryRequest=""
    window.clearTimeout(this.stageDirectionTimer);this.stageDirectionRequest=''
    this.pendingLayoutDialog?.removeEventListener("close", this.completeModalLayout)
    this.pendingLayoutDialog = null
    this.castWorkspace?.dispose()
    this.editWorkspace?.dispose()
    this.finalizeWorkspace?.dispose()
    this.visualLore?.destroy()
    this.chatVisualsWorkspace?.destroy()
    this.inpaintSession?.dialog.close()
    if (this.libraryPicker) this.closeOutputLibrary()
    this.expressionDialog?.close()
    for (const request of this.expressionRequests.values()) {
      request.stop?.()
      request.reject(new Error("Studio closed."))
    }
    this.expressionRequests.clear()
    this.upscaleSession?.close()
    this.avatarCropAbort?.abort()
    this.libraryUploadAbort?.abort()
    this.folderDeleteAbort?.abort()
    window.visualViewport?.removeEventListener("resize", this.updatePresetViewport)
    window.visualViewport?.removeEventListener("scroll", this.updatePresetViewport)
    window.removeEventListener("resize", this.updatePresetViewport)
    this.mobileMedia.removeEventListener("change", this.handleMobileLayout)
    if (this.profileSyncTimer) clearTimeout(this.profileSyncTimer)
    this.profileSyncTimer = null
    if (this.loraSearchTimer) clearTimeout(this.loraSearchTimer)
    this.loraCards.clear()
    this.previewRequests.clear()
    this.previewObserver?.disconnect()
    this.previewObserver = null
    window.cancelAnimationFrame(this.libraryInventoryFrame)
    this.libraryGridObserver?.disconnect()
    this.inspectorResizeObserver?.disconnect()
    this.inspectorResizeObserver = null
    this.stopActiveResize?.()
    this.stopActiveResize = null
    document.removeEventListener("keydown", this.handleKeyDown, true)
  }

  setTheme(theme: StudioTheme): void {
    this.root.classList.add("ss-modal-theme")
    this.root.dataset.theme = theme
    const shell = this.root.querySelector<HTMLElement>(".ss-shell")
    if (shell) shell.dataset.theme = theme
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-action="set-theme"]')) {
      button.dataset.active = String(button.dataset.themeValue === theme)
    }
    this.syncAppearanceControls()
  }

  setAppearance(appearance: StudioAppearance): void {
    this.appearance = cloneStudioAppearance(appearance)
    applyAppearanceVariables(this.root, appearance)
    const shell = this.root.querySelector<HTMLElement>(".ss-shell")
    if (shell) applyAppearanceVariables(shell, appearance)
    this.syncAppearanceControls()
  }

  setBehavior(behavior: StudioBehavior): void {
    const previousProtocol = this.behavior.protocolPrompt || DEFAULT_SWARM_IMAGE_PROTOCOL_PROMPT
    this.behavior = { ...behavior }
    const retention = this.root.querySelector<HTMLInputElement>('[data-role="skip-swarm-save"]')
    if (retention) retention.checked = this.behavior.skipSwarmSave
    const optimize=this.root.querySelector<HTMLInputElement>('[data-role="auto-optimize"]'),quality=this.root.querySelector<HTMLInputElement>('[data-role="webp-quality"]')
    if(optimize)optimize.checked=this.behavior.autoOptimize===true
    if(quality){quality.value=String(this.behavior.webpQuality??95);quality.disabled=!this.behavior.autoOptimize;quality.closest("label")?.toggleAttribute("hidden",!this.behavior.autoOptimize)}
    const toast = this.root.querySelector<HTMLInputElement>('[data-role="completion-toast"]')
    if (toast) toast.checked = this.behavior.completionToast
    const widgetEnabled = this.root.querySelector<HTMLInputElement>('[data-role="widget-enabled"]')
    if (widgetEnabled) widgetEnabled.checked = this.behavior.widgetEnabled
    const mobileQuickCreate = this.root.querySelector<HTMLInputElement>('[data-role="mobile-quick-create"]')
    if (mobileQuickCreate) mobileQuickCreate.checked = this.behavior.mobileQuickCreate
    const tagAutoGenerate = this.root.querySelector<HTMLInputElement>('[data-role="tag-auto-generate"]')
    if (tagAutoGenerate) tagAutoGenerate.checked = this.behavior.tagAutoGenerate
    const tagPromptInjection = this.root.querySelector<HTMLInputElement>('[data-role="tag-prompt-injection"]')
    if (tagPromptInjection) tagPromptInjection.checked = this.behavior.tagPromptInjection
    const historyImageMarkers = this.root.querySelector<HTMLSelectElement>('[data-role="history-image-markers"]')
    if (historyImageMarkers) historyImageMarkers.value = this.behavior.historyImageMarkers
    const protocolPrompt = this.root.querySelector<HTMLTextAreaElement>('[data-role="tag-protocol-prompt"]')
    if (protocolPrompt) {
      const nextProtocol = this.behavior.protocolPrompt || DEFAULT_SWARM_IMAGE_PROTOCOL_PROMPT
      if (!this.protocolPromptInitialized || protocolPrompt.value === previousProtocol || (nextProtocol !== previousProtocol && document.activeElement !== protocolPrompt)) protocolPrompt.value = nextProtocol
      this.protocolPromptInitialized = true
    }
    const parserConnection = this.root.querySelector<HTMLSelectElement>('[data-role="parser-connection"]')
    if (parserConnection) parserConnection.value = this.behavior.parserConnectionId
    const parserModel = this.root.querySelector<HTMLInputElement>('[data-role="parser-model"]')
    if (parserModel && document.activeElement !== parserModel) parserModel.value = this.behavior.parserModel
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-action="set-request-mode"]')) {
      button.dataset.active = String(button.dataset.requestMode === this.behavior.requestMode)
    }
    const parserSettings = this.root.querySelector<HTMLElement>('[data-role="parser-settings"]')
    if (parserSettings) parserSettings.hidden = this.behavior.requestMode !== "parser"
    const stripUserOnlyLoraStack = this.root.querySelector<HTMLInputElement>('[data-role="strip-user-only-lora-stack"]')
    if (stripUserOnlyLoraStack) stripUserOnlyLoraStack.checked = this.behavior.stripUserOnlyLoraStack
    const autoPrintCharacterPositive = this.root.querySelector<HTMLInputElement>('[data-role="auto-print-character-positive"]')
    if (autoPrintCharacterPositive) autoPrintCharacterPositive.checked = this.behavior.autoPrintCharacterPositive
    const deleteExpressionDrafts = this.root.querySelector<HTMLInputElement>('[data-role="delete-expression-drafts"]')
    if (deleteExpressionDrafts) deleteExpressionDrafts.checked = this.behavior.deleteExpressionDrafts
    const autoFinalizeInline = this.root.querySelector<HTMLInputElement>('[data-role="auto-finalize-inline"]')
    if (autoFinalizeInline) autoFinalizeInline.checked = this.behavior.autoFinalizeInline
    this.renderInlineRecipeChoices()
    const liveInlinePreviews = this.root.querySelector<HTMLInputElement>('[data-role="live-inline-previews"]')
    if (liveInlinePreviews) liveInlinePreviews.checked = this.behavior.liveInlinePreviews
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-action="set-inline-image-scale"]')) {
      button.dataset.active = String(Number(button.dataset.scale) === this.behavior.inlineImageScale)
    }
    const requiredImageMin = this.root.querySelector<HTMLInputElement>('[data-role="required-image-min"]')
    if (requiredImageMin) requiredImageMin.value = String(this.behavior.requiredImageMin)
    const requiredImageMax = this.root.querySelector<HTMLInputElement>('[data-role="required-image-max"]')
    if (requiredImageMax) requiredImageMax.value = String(this.behavior.requiredImageMax)
    const tagPromptMode = this.root.querySelector<HTMLSelectElement>('[data-role="tag-prompt-mode"]')
    if (tagPromptMode) tagPromptMode.value = this.behavior.tagPromptMode
    const countStrength = this.root.querySelector<HTMLSelectElement>('[data-role="count-strength"]')
    if (countStrength) countStrength.value = String(this.behavior.countStrength)
    const familySelect = this.root.querySelector<HTMLSelectElement>('[data-role="prompt-family"]')
    if (familySelect) familySelect.value = this.behavior.tagPromptFamily
    const familyHelp = this.root.querySelector<HTMLElement>('[data-role="prompt-family-help"]')
    if (familyHelp) familyHelp.textContent = PROTOCOL_FAMILY_DESCRIPTIONS[this.behavior.tagPromptFamily]
    const copyProtocolExample = this.root.querySelector<HTMLButtonElement>('[data-action="copy-tag-protocol"]')
    if (copyProtocolExample) copyProtocolExample.title = `Copy ${promptFamilyLabel(this.behavior.tagPromptFamily)} example`
  }

  private renderParserConnections(): void {
    const select = this.root.querySelector<HTMLSelectElement>('[data-role="parser-connection"]')
    const summary = this.root.querySelector<HTMLElement>('[data-role="parser-connection-summary"]')
    if (!select) return
    const current = this.behavior.parserConnectionId
    select.replaceChildren()
    const placeholder = document.createElement("option")
    placeholder.value = ""
    placeholder.textContent = this.state.permissions.generation
      ? "Use Lumiverse default connection"
      : "Generation permission required"
    select.appendChild(placeholder)
    for (const connection of this.state.parserConnections) {
      const option = document.createElement("option")
      option.value = String(connection?.id || "")
      const provider = String(connection?.provider || "").trim()
      option.textContent = [String(connection?.name || "Unnamed connection"), provider].filter(Boolean).join(" · ")
      select.appendChild(option)
    }
    select.disabled = !this.state.permissions.generation || !this.state.parserConnections.length
    select.value = this.state.parserConnections.some((connection) => String(connection?.id || "") === current)
      ? current
      : ""
    const selected = this.state.parserConnections.find((connection) =>
      String(connection?.id || "") === (select.value || current),
    ) || this.state.parserConnections.find((connection) => connection?.is_default) || this.state.parserConnections[0]
    if (summary) {
      summary.textContent = selected
        ? `Connection model: ${String(selected?.model || "not specified")}${selected?.is_default ? " · Lumiverse default" : ""}`
        : this.state.permissions.generation
          ? "No Lumiverse text connections are available."
          : "Grant Generation permission in Extensions, then restart Swarm Studio."
    }
    this.renderParserModels()
  }

  private selectedParserConnectionId(): string {
    const selected = this.state.parserConnections.find((connection) =>
      String(connection?.id || "") === this.behavior.parserConnectionId,
    ) || this.state.parserConnections.find((connection) => connection?.is_default) || this.state.parserConnections[0]
    return String(selected?.id || "")
  }

  private renderParserModels(): void {
    const list = this.root.querySelector<HTMLDataListElement>('[data-role="parser-model-options"]')
    if (!list) return
    list.replaceChildren()
    for (const model of this.state.parserModels) {
      const option = document.createElement("option")
      option.value = model.id
      option.label = model.label || model.id
      list.appendChild(option)
    }
  }

  private async loadParserModels(): Promise<void> {
    const connectionId = this.selectedParserConnectionId()
    this.parserModelRequestId = createRequestId()
    this.state.parserModels = []
    this.renderParserModels()
    if (!connectionId || !this.state.permissions.generation) return
    if (typeof this.ctx.connections?.models !== "function") {
      this.parserModelRequestId = this.send("list_parser_models", { connectionId })
      return
    }
    const requestId = this.parserModelRequestId = createRequestId()
    const summary = this.root.querySelector<HTMLElement>('[data-role="parser-connection-summary"]')
    if (summary) summary.textContent = "Discovering models…"
    try {
      const result = await this.ctx.connections.models(connectionId)
      if (this.disposed || requestId !== this.parserModelRequestId || connectionId !== this.selectedParserConnectionId()) return
      if (result?.error) throw new Error(String(result.error))
      this.state.parserModels = [...new Set<string>(Array.isArray(result?.models) ? result.models.filter((id: any) => typeof id === "string" && id.trim()) : [])].map(id => ({ id, label: String(result?.model_labels?.[id] || id) }))
      this.renderParserModels()
      if (summary) summary.textContent = this.state.parserModels.length ? `${this.state.parserModels.length} models discovered. The override affects only parser calls.` : "No models discovered. You can still enter a model ID manually."
    } catch (error) {
      if (this.disposed || requestId !== this.parserModelRequestId || connectionId !== this.selectedParserConnectionId()) return
      if (summary) summary.textContent = `Model discovery failed: ${error instanceof Error ? error.message : String(error)}. You can enter a model ID manually.`
    }
  }

  refreshAfterResume(): void {
    if (this.disposed) return
    // Refresh server-owned outputs only; bootstrap would rehydrate bindings and
    // connection defaults over the user's currently edited prompt/LoRA draft.
    this.refreshOutputs()
    void this.loadParserModels()
    this.send("get_lora_download_status")
    if (!this.get<HTMLElement>('[data-role="output-library"]').hidden) this.send("list_library_outputs")
  }

  exportDraft(): StudioDraft | null {
    if (!this.connectionHydrated || !this.state.connection) return this.pendingDraftRestore
    let rawRequestOverride: string | undefined
    try {
      rawRequestOverride = this.buildRawOverride()
    } catch {
      rawRequestOverride = this.get<HTMLTextAreaElement>('[data-role="raw-override"]').value.trim() || undefined
    }
    const enabled = this.effectiveStack().filter((item) => item.enabled)
    const parameters = this.collectGenerationParameters(rawRequestOverride, enabled)
    const prompt = this.finalPrompt()
    const negativePrompt = this.finalNegativePrompt()
    const model = this.get<HTMLSelectElement>('[data-role="model"]').value || this.state.connection.model
    const resolved = this.resolvedPrompts()
    const pendingWorkflow = this.pendingCatalogWorkflow?.restore || this.pendingWorkflowRestore
    const workflowName = this.state.selectedWorkflow?.name || this.pendingCatalogWorkflow?.name || this.get<HTMLSelectElement>('[data-role="workflow-select"]').value
    return {
      connectionId: String(this.state.connection.id || ""),
      details: {
        prompt,
        negativePrompt,
        resolvedPrompt: resolved.prompt,
        resolvedNegativePrompt: resolved.negativePrompt,
        model,
        parameters,
        loras: enabled.map((item) => ({ name: item.lora.name, weight: item.weight })),
        presets: resolved.presets,
        workflow: workflowName === "__studio_load_workflows__" ? "" : workflowName,
        initImageId: this.state.initImage?.imageId || "",
        initImageLabel: this.state.initImage?.label || "",
        createdAt: Date.now(),
      },
      stack: this.state.stack.map((item) => ({
        name: item.lora.name,
        title: item.lora.title,
        weight: item.weight,
        enabled: item.enabled,
        useTrigger: item.useTrigger,
      })),
      selectedPresets: this.state.selectedPresets.map((preset) => ({ ...preset })),
      workflow: this.state.selectedWorkflow ? {
        name: this.state.selectedWorkflow.name,
        values: Object.fromEntries(this.workflowValues),
        enabled: [...this.workflowEnabled],
        images: Object.fromEntries(this.workflowImageValues),
      } : pendingWorkflow || null,
      initImage: this.state.initImage ? { ...this.state.initImage } : null,
    }
  }

  loadTaggedPrompt(prompt: string, negativePrompt = ""): void {
    this.pendingTaggedPrompt = { prompt, negativePrompt }
    this.applyPendingTaggedPrompt()
  }

  private applyPendingTaggedPrompt(): void {
    if (!this.pendingTaggedPrompt) return
    const { prompt, negativePrompt } = this.pendingTaggedPrompt
    const positive = this.root.querySelector<HTMLTextAreaElement>('[data-role="positive"]')
    const negative = this.root.querySelector<HTMLTextAreaElement>('[data-role="negative"]')
    if (positive) positive.value = prompt
    if (negative && negativePrompt) negative.value = negativePrompt
    if (this.state.connection) this.pendingTaggedPrompt = null
    this.scheduleStudioProfileSync()
    this.setRunStatus("Loaded the tagged scene into Studio.")
    if (window.matchMedia("(max-width: 720px)").matches) this.setMobileTab("create")
  }

  private scheduleStudioProfileSync(): void {
    if (this.disposed) return
    if (this.profileSyncTimer) clearTimeout(this.profileSyncTimer)
    this.profileSyncTimer = setTimeout(() => {
      this.profileSyncTimer = null
      this.syncStudioProfile()
    }, 450)
  }

  private syncStudioProfile(): void {
    if (!this.connectionHydrated || this.pendingCatalogWorkflow || this.workflowRequestId) return
    const draft = this.exportDraft()
    if (!draft) return
    const parameters = this.baseStudioProfileParameters(
      typeof draft.details.parameters.rawRequestOverride === "string"
        ? draft.details.parameters.rawRequestOverride
        : undefined,
    )
    if (typeof parameters.rawRequestOverride === "string") {
      try {
        const override = JSON.parse(parameters.rawRequestOverride)
        for (const [key, value] of Object.entries(override)) {
          if (
            (typeof value === "string" && value.startsWith("data:image/"))
            || /(?:init|reference).*image|image.*(?:init|reference)/i.test(key)
          ) delete override[key]
        }
        parameters.rawRequestOverride = JSON.stringify(override)
      } catch {
        delete parameters.rawRequestOverride
      }
    }
    this.send("sync_studio_profile", {
      input: {
        prompt: this.get<HTMLTextAreaElement>('[data-role="positive"]').value.trim(),
        negativePrompt: this.get<HTMLTextAreaElement>('[data-role="negative"]').value.trim(),
        connection_id: draft.connectionId,
        model: draft.details.model,
        parameters,
      },
      recordHints: {
        styleId: this.activeRenderStyleId,
        resolvedPrompt: draft.details.resolvedPrompt,
        resolvedNegativePrompt: draft.details.resolvedNegativePrompt,
        presets: draft.details.presets,
        workflow: draft.details.workflow,
        stack: draft.stack,
      },
    })
  }

  private syncAppearanceControls(): void {
    const shell = this.root.querySelector<HTMLElement>(".ss-shell")
    if (!shell) return
    const panel = this.root.querySelector<HTMLElement>(".ss-generation-pane")
    const header = this.root.querySelector<HTMLElement>(".ss-pane-head")
    const button = this.root.querySelector<HTMLElement>(".ss-button:not(.ss-button-primary)")
    const fallbackColors: Record<AppearanceColorKey, string> = {
      accent: "#7dd3fc",
      canvas: "#090a0d",
      surface: "#14151a",
      panel: "#14151a",
      raised: "#18191f",
      header: "#1b1d24",
      outline: "#343640",
      button: "#191b21",
      field: "#111217",
      text: "#f4f5f7",
    }
    const sampledColors: Record<AppearanceColorKey, string | null> = {
      accent: normalizeHexColor(getComputedStyle(shell).getPropertyValue("--ss-accent")),
      canvas: normalizeHexColor(getComputedStyle(shell).backgroundColor),
      surface: panel ? normalizeHexColor(getComputedStyle(panel).backgroundColor) : null,
      panel: panel ? normalizeHexColor(getComputedStyle(panel).backgroundColor) : null,
      raised: normalizeHexColor(getComputedStyle(this.get<HTMLElement>(".ss-tune-group")).backgroundColor),
      header: normalizeHexColor(getComputedStyle(shell).getPropertyValue("--ss-header-bg"))
        || (header ? normalizeHexColor(getComputedStyle(header).backgroundColor) : null),
      outline: panel ? normalizeHexColor(getComputedStyle(panel).borderTopColor) : null,
      button: normalizeHexColor(getComputedStyle(shell).getPropertyValue("--ss-button-bg"))
        || (button ? normalizeHexColor(getComputedStyle(button).backgroundColor) : null),
      field: normalizeHexColor(getComputedStyle(this.get<HTMLElement>(".ss-select")).backgroundColor),
      text: normalizeHexColor(getComputedStyle(shell).color),
    }
    for (const input of this.root.querySelectorAll<HTMLInputElement>('[data-role="appearance-color"]')) {
      const key = input.dataset.colorKey as AppearanceColorKey
      input.value = this.appearance.colors[key] || sampledColors[key] || fallbackColors[key]
      input.dataset.overridden = String(Boolean(this.appearance.colors[key]))
      input.closest<HTMLElement>(".ss-color-control")!.title = this.appearance.colors[key]
        ? `${key} override · ${input.value}`
        : `${key} inherited from the active profile · ${input.value}`
    }

    const radius = this.get<HTMLInputElement>('[data-role="appearance-radius"]')
    const inheritedRadius = Number.parseFloat(getComputedStyle(button || shell).borderRadius) || 8
    radius.value = String(this.appearance.radius ?? clamp(inheritedRadius, 0, 28))
    this.get<HTMLOutputElement>('[data-role="appearance-radius-output"]').value =
      this.appearance.radius === null ? `${Math.round(inheritedRadius)}px*` : `${Math.round(this.appearance.radius)}px`
    const blur = this.get<HTMLInputElement>('[data-role="appearance-blur"]')
    blur.value = String(this.appearance.blur)
    this.get<HTMLOutputElement>('[data-role="appearance-blur-output"]').value = `${Math.round(this.appearance.blur)}px`
    if (!this.appearanceControlsInitialized) {
      this.get<HTMLTextAreaElement>('[data-role="custom-css"]').value = this.appearance.customCss
      this.appearanceControlsInitialized = true
    }
  }

  openCurrentCast(): void {
    this.setStudioView("cast")
    this.castWorkspace?.openCurrent()
  }

  openStyles(): void {
    this.setStudioView("styles")
  }

  openLibrary(): void {
    this.openOutputLibrary()
  }

  openCastMember(memberId: string): void {
    this.setStudioView("cast")
    this.castWorkspace?.openMember(memberId)
  }

  private get<T extends HTMLElement>(selector: string): T {
    const found = this.root.querySelector(selector)
    if (!found) throw new Error(`Swarm Studio UI element missing: ${selector}`)
    return found as T
  }

  private buildV3(): void {
    this.root.innerHTML = `
      <div class="ss-shell" data-mobile-tab="create">
        <div class="ss-topbar">
          <div class="ss-brand">${FRAME_WALL_ICON}<span>Swarm Studio</span></div>
          <div class="ss-connection-wrap">
            <select class="ss-select ss-connection" data-role="connection" aria-label="SwarmUI connection">
              <option value="">Loading SwarmUI connections…</option>
            </select>
          </div>
          <div class="ss-top-actions">
            <button class="ss-icon-button ss-header-library" data-action="open-output-library" title="Open output library" aria-label="Open output library">${LIBRARY_ICON}</button>
            <button type="button" class="ss-icon-button ss-update-notice-trigger" data-action="open-update-notice" title="What’s new" aria-label="What’s new">${UPDATE_NOTICE_ICON}</button>
            <div class="ss-config-wrap">
              <button class="ss-icon-button ss-config-button" data-action="toggle-config" aria-expanded="false" title="Studio settings" aria-label="Studio settings">${SETTINGS_ICON}</button>
              <div class="ss-settings-layer" data-role="config-popover" hidden>
                <button class="ss-settings-backdrop" data-action="close-settings" aria-label="Close Studio settings"></button>
                <section class="ss-settings-dialog" role="dialog" aria-modal="true" aria-label="Swarm Studio settings">
                  <header class="ss-settings-header">
                    <div class="ss-settings-title"><div class="ss-academy-title-row"><strong>Studio settings</strong>${academyGuideMarkup("settings")}</div><span>Generation behavior, appearance, and Swarm metadata</span></div>
                    <button class="ss-icon-button" data-action="close-settings" title="Close settings" aria-label="Close settings">×</button>
                  </header>
                  <nav class="ss-settings-tabs" aria-label="Settings sections">
                    <button class="ss-settings-tab" data-action="settings-tab" data-settings-tab="general" data-active="true">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M10 14v6"/></svg><span>General</span>
                    </button>
                    <button class="ss-settings-tab" data-action="settings-tab" data-settings-tab="generation" data-active="false">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13 2-8 12h7l-1 8 8-12h-7l1-8Z"/></svg><span>Inline Art</span>
                    </button>
                    <button class="ss-settings-tab" data-action="settings-tab" data-settings-tab="stage-direction" data-active="false">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h18v11H3zM3 9V4l17-2 1 5-18 2M8 3l3 5M15 2l3 5M8 14h8"/></svg><span>Stage Direction</span>
                    </button>
                    <button class="ss-settings-tab" data-action="settings-tab" data-settings-tab="theme" data-active="false">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1.2a1.8 1.8 0 0 0 0-3.6h-.8a1.7 1.7 0 0 1 0-3.4H15a6 6 0 0 0 0-12h-3Z"/><path d="M7.5 9h.01M9.5 6.5h.01M6.5 13h.01"/></svg><span>Theme</span>
                    </button>
                    <button class="ss-settings-tab" data-action="settings-tab" data-settings-tab="metadata" data-active="false">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/></svg><span>Metadata</span>
                    </button>
                    <button class="ss-settings-tab" data-action="settings-tab" data-settings-tab="diagnostics" data-active="false">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg><span>Diagnostics</span>
                    </button>
                  </nav>
                  <div class="ss-settings-content">
                    <div class="ss-settings-panel" data-settings-panel="general">
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Workspace</strong><span>Notifications and floating widget</span></div>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Finished generation toast</strong><span>Show a Lumiverse notification after a generation is saved. Off by default.</span></span>
                          <input type="checkbox" data-role="completion-toast" ${this.behavior.completionToast ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Floating Studio widget</strong><span>Keep Quick Create available over chats. Right-click or long-press it for Studio, Library, and visibility actions.</span></span>
                          <input type="checkbox" data-role="widget-enabled" ${this.behavior.widgetEnabled ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Quick Create on mobile</strong><span>Allow the floating image widget to expand into the prompt editor on small screens.</span></span>
                          <input type="checkbox" data-role="mobile-quick-create" ${this.behavior.mobileQuickCreate ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                      </section>
                      <section class="ss-config-section"><div class="ss-config-section-head"><strong>Automation</strong><span>Chat-driven generation</span></div>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Inject image protocol</strong><span>Teach the active model how to request local SwarmUI illustrations in its replies.</span></span>
                          <input type="checkbox" data-role="tag-prompt-injection" ${this.behavior.tagPromptInjection ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Automatically generate image tags</strong><span>Completed &lt;swarm-image&gt; requests start immediately. When off, they become lazy Generate placeholders.</span></span>
                          <input type="checkbox" data-role="tag-auto-generate" ${this.behavior.tagAutoGenerate ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Live inline previews</strong><span>${(this.ctx.host?.capabilities?.["message-tag-display-slot-v1"] ?? 0) >= 1 ? "Reserve the illustration in the story and update its artwork while sampling. Display only; never changes the active reply." : "Requires Lumiverse's display-slot capability. Older hosts keep silent automatic generation."}</span></span>
                          <input type="checkbox" data-role="live-inline-previews" ${this.behavior.liveInlinePreviews ? "checked" : ""} ${(this.ctx.host?.capabilities?.["message-tag-display-slot-v1"] ?? 0) >= 1 ? "" : "disabled"} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Auto-finalize inline images</strong><span>After attaching an inline draft, run the selected finishing pipeline and replace the image only when it succeeds.</span></span>
                          <input type="checkbox" data-role="auto-finalize-inline" ${this.behavior.autoFinalizeInline ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Auto-print current character positive prompt</strong><span>Always prepend the bound character identity to tagged generations. Off lets the model choose only the relevant identities from the protocol—useful for multi-NPC character cards.</span></span>
                          <input type="checkbox" data-role="auto-print-character-positive" ${this.behavior.autoPrintCharacterPositive ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Strip LoRA stack from User-only composition</strong><span>When character="none" and only the active persona is requested, remove matching character-bound LoRAs. Off keeps the current Studio stack intact.</span></span>
                          <input type="checkbox" data-role="strip-user-only-lora-stack" ${this.behavior.stripUserOnlyLoraStack ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                      </section>
                      <section class="ss-config-section"><div class="ss-config-section-head"><strong>Output storage</strong><span>All Studio generation surfaces</span></div><label class="ss-settings-toggle"><span class="ss-settings-toggle-copy"><strong>Keep Studio outputs only in Lumiverse</strong><span>Global account preference. Requests no Swarm original for Generate, inline art, Cast, Quick Create and Finalize. Custom Comfy nodes may still write their own files. Lumiverse keeps its normal saved outputs.</span></span><input type="checkbox" data-role="skip-swarm-save" ${this.behavior.skipSwarmSave ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span></label><label class="ss-settings-toggle"><span class="ss-settings-toggle-copy"><strong>Auto optimize · WebP</strong><span>Optimize final delivery images when smaller. Keep originals and intermediate processing untouched.</span></span><input type="checkbox" data-role="auto-optimize" ${this.behavior.autoOptimize?"checked":""}/><span class="ss-switch-track" aria-hidden="true"></span></label><label class="ss-field" ${this.behavior.autoOptimize?"":"hidden"}>WebP quality (70–100)<input class="ss-input" type="number" min="70" max="100" step="1" data-role="webp-quality" value="${this.behavior.webpQuality??95}" ${this.behavior.autoOptimize?"":"disabled"}></label>                        <label class="ss-settings-toggle">
                          <span class="ss-settings-toggle-copy"><strong>Delete drafts from Lumiverse Storage</strong><span>Remove replaced expression drafts after sending the set, and superseded inline recipe stages after successful automatic finalization replaces the draft in chat.</span></span>
                          <input type="checkbox" data-role="delete-expression-drafts" ${this.behavior.deleteExpressionDrafts ? "checked" : ""} /><span class="ss-switch-track" aria-hidden="true"></span>
                        </label>
                      </section>
                      <section class="ss-config-section"><div class="ss-config-section-head"><strong>Configuration</strong><span>Configure how Studio generates artwork</span></div><button type="button" class="ss-button" data-action="open-inline-settings">Configure inline art</button><button type="button" class="ss-button" data-action="open-tool-settings" data-tool-tab="components">${SETTINGS_ICON} Tool settings</button></section>
                      <section class="ss-config-section"><div class="ss-config-section-head"><strong>What’s new</strong><span>Studio ${UPDATE_NOTICE.version} · curated release notes</span></div><button type="button" class="ss-button" data-action="open-update-notice">${UPDATE_NOTICE_ICON} What’s new</button></section>
                      ${activeAcademy?`<section class="ss-config-section"><div class="ss-config-section-head"><strong>Studio Academy</strong><span>Discover features, replay lessons or restore contextual Guide pills.</span></div><button type="button" class="ss-button" data-academy-open="all">${ACADEMY_ICON} Open Academy</button></section>`:""}
                    </div>
                    <div class="ss-settings-panel" data-settings-panel="generation" hidden>
                      <button type="button" class="ss-button" data-action="open-tool-settings" data-tool-tab="components" data-tool-scope="inline">${SETTINGS_ICON} Inline Art tool settings</button>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Request completion</strong><span>One-pass or dedicated parser</span></div>
                        <div class="ss-request-mode-grid" role="group" aria-label="Image request completion mode">
                          <button class="ss-request-mode-button" data-action="set-request-mode" data-request-mode="inline" data-active="${this.behavior.requestMode === "inline"}">
                            <span class="ss-request-mode-icon">${FRAME_WALL_ICON}</span>
                            <span><strong>Inline protocol</strong><small>The active chat model writes complete SwarmUI prompts directly in its reply.</small></span>
                          </button>
                          <button class="ss-request-mode-button" data-action="set-request-mode" data-request-mode="parser" data-active="${this.behavior.requestMode === "parser"}">
                            <span class="ss-request-mode-icon">${SPARKLE_ICON}</span>
                            <span><strong>Parser model</strong><small>The chat model places a brief request; a second Lumiverse text connection completes it after the reply.</small></span>
                          </button>
                        </div>
                        <div class="ss-parser-settings" data-role="parser-settings" ${this.behavior.requestMode === "parser" ? "" : "hidden"}>
                          <label class="ss-parser-field">
                            <span>Lumiverse connection</span>
                            <select class="ss-select" data-role="parser-connection">
                              <option value="">Use Lumiverse default connection</option>
                            </select>
                          </label>
                          <label class="ss-parser-field">
                            <span>Model override <small>optional</small></span>
                            <input class="ss-input" data-role="parser-model" list="ss-parser-model-options" value="${this.behavior.parserModel.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" placeholder="Use the connection's selected model" autocomplete="off" />
                            <datalist id="ss-parser-model-options" data-role="parser-model-options"></datalist>
                          </label>
                          <p class="ss-muted ss-tiny" data-role="parser-connection-summary" role="status">Loading Lumiverse text connections…</p>
                          <p class="ss-muted ss-tiny">The override changes only parser calls. Chat replies continue using the model selected by Lumiverse for the active conversation.</p>
                        </div>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Inline images</strong><span>Model requests and composition</span></div>
                        <label class="ss-config-field">
                          <span>History image markers</span>
                          <select class="ss-select" data-role="history-image-markers" aria-describedby="ss-history-markers-help">
                            <option value="keep" ${this.behavior.historyImageMarkers === "keep" ? "selected" : ""}>Keep captions (default)</option>
                            <option value="strip" ${this.behavior.historyImageMarkers === "strip" ? "selected" : ""}>Strip immediately (cache-first)</option>
                          </select>
                        </label>
                        <p id="ss-history-markers-help" class="ss-muted ss-tiny">Applies to outgoing text context only. Both modes avoid a rolling history cutoff. Strip also avoids caption changes when a pending image becomes a finished illustration. Changing modes can invalidate an existing prompt cache once; chat images and Theater are unchanged.</p>
                        <label class="ss-config-field"><span>Inline Finalize pipeline</span><select class="ss-select" data-role="inline-finalize-recipe"><option value="">Saved AI Upscale setup</option>${this.behavior.inlineFinalizeRecipe?`<option selected value="${finalizeEscape(this.behavior.inlineFinalizeRecipe)}">${finalizeEscape(this.behavior.inlineFinalizeRecipe)}</option>`:""}</select></label>
                        <p class="ss-muted ss-tiny" data-role="inline-finalize-recipe-summary">Save recipes in the Finalize workspace. Automatic processing keeps the draft until all enabled stages succeed.</p>
                        <label class="ss-config-field">
                          <span>Prompt composition</span>
                          <select class="ss-select" data-role="tag-prompt-mode">
                            <option value="multi" ${this.behavior.tagPromptMode === "multi" ? "selected" : ""}>Multi-character / ensemble</option>
                            <option value="pov" ${this.behavior.tagPromptMode === "pov" ? "selected" : ""}>Character-only / POV</option>
                          </select>
                        </label>
                        <label class="ss-config-field">
                          <span>Explicit character count</span>
                          <select class="ss-select" data-role="count-strength">
                            ${[[0,"Off"],[1,"Unweighted"],[1.15,"1.15×"],[1.25,"1.25×"],[1.5,"1.5× · default"],[1.75,"1.75×"],[2,"2×"]].map(([value,label])=>`<option value="${value}" ${this.behavior.countStrength===value?"selected":""}>${label}</option>`).join("")}
                          </select>
                        </label>
                        <p class="ss-muted ss-tiny">Only applies to explicit count attributes, e.g. count="2boys, 1girl". Anima/Illustrious use grouped weights; caption models use plain language.</p>
                        <div class="ss-image-count-range">
                          <span>Required images per reply</span>
                          <input class="ss-input" type="number" min="0" max="6" step="1" inputmode="numeric" data-role="required-image-min" value="${this.behavior.requiredImageMin}" aria-label="Minimum required images" title="Minimum required images" />
                          <span class="ss-range-separator">to</span>
                          <input class="ss-input" type="number" min="0" max="6" step="1" inputmode="numeric" data-role="required-image-max" value="${this.behavior.requiredImageMax}" aria-label="Maximum required images" title="Maximum required images" />
                        </div>
                        <p class="ss-muted ss-tiny">0–0 lets the model decide. Any other range explicitly requires that many complete image requests in the reply.</p>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Protocol prompt</strong><span>Inline-mode system instruction</span></div>
                        <div class="ss-prompt-family-row">
                          <label class="ss-field"><span>Prompt family</span>
                            <select class="ss-select" data-role="prompt-family" aria-describedby="ss-prompt-family-help">
                              ${PROMPT_FAMILIES.filter(f => f.id === "auto").map(f => `<option value="${f.id}">${f.label}</option>`).join("")}
                              ${[["Anima", ["anima", "anima-aesthetic", "anima-regional"]], ["Illustrious", ["illustrious"]], ["MOSS", ["moss", "moss-bbox", "moss-layout"]], ["Krea", ["krea"]]].map(([label, ids]) => `<optgroup label="${label}">${PROMPT_FAMILIES.filter(f => ids.includes(f.id)).map(f => `<option value="${f.id}" ${this.behavior.tagPromptFamily === f.id ? "selected" : ""}>${f.label}</option>`).join("")}</optgroup>`).join("")}
                            </select>
                          </label>
                          <p id="ss-prompt-family-help" class="ss-field-help" data-role="prompt-family-help">${PROTOCOL_FAMILY_DESCRIPTIONS[this.behavior.tagPromptFamily]}</p>
                        </div>
                        <label class="ss-eyebrow" for="ss-protocol-prompt">System instruction</label>
                        <textarea class="ss-textarea ss-protocol-editor" id="ss-protocol-prompt" data-role="tag-protocol-prompt" spellcheck="false"></textarea>
                        <p class="ss-muted ss-tiny"><code>{{swarm_dynamic_guidance}}</code> is replaced at runtime with the active image count, identities, composition mode, checkpoint guidance, and Swarm preset stack. Remove it only when your custom protocol deliberately replaces all dynamic guidance.</p>
                        <p class="ss-muted ss-tiny">Parser mode injects its own compact placement protocol and uses this fully resolved protocol privately when completing each request.</p>
                        <div class="ss-protocol-actions">
                          <button class="ss-button" data-action="copy-tag-protocol" title="Copy ${promptFamilyLabel(this.behavior.tagPromptFamily)} example">Copy example</button>
                          <button class="ss-button" data-action="reset-tag-protocol">Reset</button>
                          <button class="ss-button ss-button-primary" data-action="save-tag-protocol">Save current</button>
                        </div>
                        <details class="ss-css-guide ss-macro-guide">
                          <summary><span>Macro reference</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
                          <div class="ss-macro-guide-grid">
                            <code>{{swarm_dynamic_guidance}}</code><span>Insertion point inside the editable protocol for live identity, composition, checkpoint, image-count, and preset guidance.</span>
                            <code>{{swarm_image_protocol}}</code><span>The fully resolved local-generation protocol used by prompt injection.</span>
                            <code>{{swarm_preset}}</code><span>Active preset titles as exact native directives: &lt;preset:name one&gt;, &lt;preset:name two&gt;.</span>
                            <code>{{swarm_loras}}</code><span>Enabled Studio LoRAs as exact native directives: &lt;lora:filename:weight&gt;.</span>
                            <code>{{swarm_negative}}</code><span>Current Studio negative prompt.</span>
                            <code>{{char_base}}</code><span>Active character visual tags. Include this explicitly when automatic character printing is off.</span>
                            <code>{{persona_base}}</code><span>Visual identity bound to the active persona in Chat Visuals.</span>
                            <code>{{char_profile}}</code><span>Active character avatar URL for HTML shells.</span>
                            <code>{{user_profile}}</code><span>Active persona avatar URL for HTML shells.</span>
                            <code>{{swarm_checkpoint}}</code><span>Current Studio checkpoint.</span>
                            <code>{{swarm_aspect}}</code><span>Closest named Studio aspect ratio.</span>
                            <code>{{last_genned}}</code><span>URL of the latest completed Swarm Studio image.</span>
                          </div>
                        </details>
                      </section>
                    </div>
                    <div class="ss-settings-panel ss-stage-direction" data-settings-panel="stage-direction" hidden>
                      <div data-stage-direction-body></div>
                      <div class="ss-stage-direction-footer"><span data-stage-direction-status role="status">Load Stage Direction settings.</span><button type="button" data-stage-direction-reload>Reload</button></div>
                    </div>
                    <div class="ss-settings-panel" data-settings-panel="theme" hidden>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Profile</strong><span>Editing below activates Custom</span></div>
                        <div class="ss-config-theme-grid">
                          ${STUDIO_THEMES.map((theme) => `<button class="ss-button ss-config-theme" data-action="set-theme" data-theme-value="${theme.id}" style="--ss-swatch:${theme.color}">${theme.label}</button>`).join("")}
                        </div>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Inline image size</strong><span>Centered in its message container</span></div>
                        <div class="ss-image-scale-grid">
                          ${([100, 75, 50] as const).map((scale) => `<button class="ss-button ss-image-scale-button" data-action="set-inline-image-scale" data-scale="${scale}" data-active="${this.behavior.inlineImageScale === scale}">
                            <svg viewBox="0 0 64 44" aria-hidden="true"><rect x="2" y="2" width="60" height="40" rx="3" opacity=".25"/><rect x="${scale === 100 ? 2 : scale === 75 ? 10 : 17}" y="${scale === 100 ? 2 : scale === 75 ? 7 : 12}" width="${scale === 100 ? 60 : scale === 75 ? 44 : 30}" height="${scale === 100 ? 40 : scale === 75 ? 30 : 20}" rx="2"/></svg>
                            <span>${scale}% × ${scale}%</span>
                          </button>`).join("")}
                        </div>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Component colors</strong><button class="ss-button ss-tiny" data-action="reset-appearance">Reset overrides</button></div>
                        <p class="ss-muted ss-tiny">Surface sets the base fill for panels and controls. Other swatches override individual components; without an override, Lumiverse stays in charge.</p>
                        <div class="ss-appearance-colors">
                          ${APPEARANCE_COLORS.map((color) => `<label class="ss-color-control"><input type="color" data-role="appearance-color" data-color-key="${color.key}" value="#7dd3fc" /><span>${color.label}</span></label>`).join("")}
                        </div>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Shape and glass</strong><span>Applied across the modal</span></div>
                        <div class="ss-appearance-range">
                          <label for="ss-radius-control">Border radius</label>
                          <input id="ss-radius-control" data-role="appearance-radius" type="range" min="0" max="28" step="1" value="8" />
                          <output data-role="appearance-radius-output">8px</output>
                        </div>
                        <div class="ss-appearance-range">
                          <label for="ss-blur-control">Backdrop blur</label>
                          <input id="ss-blur-control" data-role="appearance-blur" type="range" min="0" max="30" step="1" value="12" />
                          <output data-role="appearance-blur-output">12px</output>
                        </div>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Custom CSS</strong><span>Persisted locally · apply when ready</span></div>
                        <textarea class="ss-textarea ss-css-override" data-role="custom-css" spellcheck="false" placeholder="/* Example */
.ss-current-preview { box-shadow: 0 0 28px color-mix(in srgb, var(--lumiverse-accent) 28%, transparent); }
.ss-stack-row { border-style: dashed; }"></textarea>
                        <div class="ss-config-actions">
                          <button class="ss-button ss-button-danger" data-action="clear-custom-css">Clear</button>
                          <button class="ss-button ss-button-primary" data-action="apply-custom-css">Apply CSS</button>
                        </div>
                        <details class="ss-css-guide">
                          <summary>Stylesheet guide</summary>
                          <pre>Useful roots
.ss-shell                 whole Studio
.ss-launcher              drawer composition
.ss-generation-pane       generation sidebar
.ss-output-stage          current image
.ss-prompt-panel          prompt editor
.ss-styles-workspace      Styles workspace
.ss-stack-row             stacked LoRA
.ss-history-card          history image
.ss-output-library        fullscreen library
.ss-inspector             image inspector

Theme variables
--lumiverse-accent        active accent
--ss-canvas-bg            modal background
--ss-panel-bg             panel surfaces
--ss-header-bg            section headers
--ss-outline              borders
--ss-button-bg            button surfaces
--ss-control-radius       controls
--ss-panel-radius         panels
--ss-surface-base         inherited surface base (swatch)
--ss-backdrop-blur        panel blur

Use .ss-shell before a selector to keep
an override inside Studio. @import rules
are removed when CSS is applied.</pre>
                        </details>
                      </section>
                    </div>
                    <div class="ss-settings-panel" data-settings-panel="metadata" hidden>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><div class="ss-settings-heading"><strong>Studio references</strong><button type="button" class="ss-settings-help" data-action="settings-help" data-help="references" aria-label="About Studio references" aria-expanded="false" aria-controls="ss-help-references"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.7 9a2.4 2.4 0 0 1 4.6 1c0 1.7-2.3 1.9-2.3 3.5M12 16.5v.1"/></svg></button></div><span>Connect LumiSwarm with standalone Studio</span></div><div id="ss-help-references" class="ss-settings-help-popover" popover="auto" role="note"><strong>Studio references</strong><p>Share which Lumi images are retained or referenced with standalone Studio’s Vacuum preview. Live references pairs a read-only feed that updates every minute; Export references downloads a snapshot for manual import. Neither action deletes images. Incomplete coverage keeps uncertain originals under review.</p></div>
                        <div class="ss-reference-actions"><button type="button" class="ss-button" data-action="live-reference-link">Live references</button><button type="button" class="ss-button" data-action="export-reference-snapshot">Export references</button></div>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><div class="ss-settings-heading"><strong>Metadata debug</strong><button type="button" class="ss-settings-help" data-action="settings-help" data-help="metadata" aria-label="About Metadata debug" aria-expanded="false" aria-controls="ss-help-metadata"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.7 9a2.4 2.4 0 0 1 4.6 1c0 1.7-2.3 1.9-2.3 3.5M12 16.5v.1"/></svg></button></div><span>Models, LoRAs, folders, and preview art</span></div><div id="ss-help-metadata" class="ss-settings-help-popover" popover="auto" role="note"><strong>Metadata debug</strong><p>Refresh the selected Swarm connection’s model and LoRA catalog when previews, folders or installed models look out of date. The metadata token below is only for Swarm servers that require authentication. These controls do not change an image’s saved generation tags.</p></div>
                        <p class="ss-muted ss-tiny">Rescan the selected SwarmUI connection after adding or moving checkpoints and LoRAs.</p>
                        <button class="ss-button" data-action="refresh-metadata">Refresh metadata</button>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Metadata token</strong><span data-role="token-status">No token saved</span></div>
                        <p class="ss-muted ss-tiny">Only needed when SwarmUI blocks anonymous metadata access. Lumiverse stores the token in its encrypted enclave.</p>
                        <div class="ss-token-row">
                          <input class="ss-input" data-role="metadata-token" type="password" autocomplete="off" placeholder="swarm_token value" />
                          <button class="ss-button ss-button-primary" data-action="save-token">Save</button>
                          <button class="ss-button ss-button-danger" data-action="clear-token">Clear</button>
                        </div>
                      </section>
                    </div>
                    <div class="ss-settings-panel ss-provider-diagnostics" data-settings-panel="diagnostics" hidden>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Studio jobs</strong></div>
                        <div class="ss-diagnostic-tools"><button type="button" class="ss-button ss-button-danger" data-action="cancel-remaining-jobs">Cancel all remaining jobs</button></div>
                        <p class="ss-muted ss-tiny">Stops queued and active Studio generation for your account. Saved images are kept.</p>
                        <p class="ss-muted ss-tiny" data-role="diagnostic-cancel-status" role="status"></p>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Provider timing</strong><span>Studio + native provider timings · no host log files</span></div>
                        <p class="ss-muted ss-tiny">Capture continues while Studio is closed. Up to 1,000 recent account-scoped events are kept in memory until the extension restarts. Export before restarting. No prompts, preview images or error bodies are captured; raw traces include internal IDs and slot names.</p>
                        <div class="ss-diagnostic-tools"><button type="button" class="ss-button" data-action="diagnostic-refresh">Refresh</button><button type="button" class="ss-button" data-action="diagnostic-live" aria-pressed="true">Pause live view</button><button type="button" class="ss-button" data-action="diagnostic-copy" disabled>Copy trace</button><button type="button" class="ss-button ss-button-primary" data-action="diagnostic-export" disabled>Save trace</button></div>
                        <p class="ss-muted ss-tiny" data-role="diagnostic-status" role="status">Open this tab to load the capture.</p>
                        <p class="ss-muted ss-tiny" data-role="diagnostic-export-status" role="status"></p>
                        <div class="ss-diagnostic-table-wrap"><table class="ss-diagnostic-table"><thead><tr><th>Attempt</th><th>First progress</th><th>Provider total</th><th>Progress tail</th><th>Socket close</th><th>Image fetch</th><th>Host save</th><th>Latest event</th></tr></thead><tbody data-role="diagnostic-attempts"></tbody></table></div>
                        <p class="ss-muted ss-tiny">First progress and total are measured at Studio’s boundary. Native tail measures last provider progress → host save; Received tail measures last received progress → result on older hosts. Socket close, image fetch and host save use native trace milestones, not GPU estimates. A dash means that milestone has not been observed. Showing the latest 12 attempts.</p>
                      </section>
                      <section class="ss-config-section">
                        <div class="ss-config-section-head"><strong>Raw event trace</strong><span>Compatible with the timing report script</span></div>
                        <textarea class="ss-input ss-diagnostic-raw" data-role="diagnostic-raw" aria-label="Captured diagnostic events" readonly spellcheck="false" wrap="off" placeholder="No events captured yet."></textarea>
                      </section>
                    </div>
                  </div>
                </section>
              </div>
            </div>
            <button class="ss-icon-button" data-action="toggle-fullscreen" title="Toggle fullscreen studio" aria-label="Toggle fullscreen studio">⛶</button>
            <button class="ss-icon-button ss-close-studio" data-action="close-studio" title="Close studio" aria-label="Close studio">×</button>
          </div>
        </div>

        ${toolSettingsMarkup(`                  <div class="ss-field">
                    <label>VAE override</label>
                    <input class="ss-input" data-role="vae" placeholder="Built-in/default" />
                  </div>
                  <div class="ss-field">
                    <label>UNet override</label>
                    <input class="ss-input" data-role="unet" placeholder="Use checkpoint" />
                  </div>
                  <div class="ss-field">
                    <label>CLIP-L</label>
                    <input class="ss-input" data-role="clip-l" placeholder="Optional" />
                  </div>
                  <div class="ss-field">
                    <label>CLIP-G</label>
                    <input class="ss-input" data-role="clip-g" placeholder="Optional" />
                  </div>
                  <div class="ss-field">
                    <label>T5-XXL</label>
                    <input class="ss-input" data-role="t5" placeholder="Optional" />
                  </div>
                  <label class="ss-field">Qwen encoder<input class="ss-input" data-role="qwen-model" placeholder="Optional" /></label>
                  <div class="ss-field ss-wide">
                    <label>Raw request override (JSON)</label>
                    <textarea class="ss-textarea" data-role="raw-override" spellcheck="false" placeholder='{"refinerupscale": 1.25}'></textarea>
                    <div class="ss-field-help">Merged after these controls. Protected connection, model, and authentication fields stay protected.</div>
                  </div>
`,`<label class="ss-field" data-role="reference-weight-field"><span>Adapter weights · installed filename</span><input class="ss-input" data-role="reference-adapter-model" placeholder="Auto · one matching installed file"></label><label class="ss-field" data-role="reference-encoder-field"><span>Text encoder · installed filename</span><input class="ss-input" data-role="reference-text-encoder" placeholder="Auto · one matching text encoder"></label><label class="ss-field" data-role="reference-vae-field"><span>Reference VAE · installed filename</span><input class="ss-input" data-role="reference-vae" placeholder="Inherit / automatic"></label>`)}
        <nav class="ss-view-nav" aria-label="Studio workspaces">
          <button class="ss-button" data-action="studio-view" data-view="generate" aria-current="page">Generate</button>
          <button class="ss-button" data-action="studio-view" data-view="styles">Styles</button>
          <button class="ss-button" data-action="studio-view" data-view="visuals">Visuals</button>
          <button class="ss-button" data-action="studio-view" data-view="cast">Cast</button>
          <button class="ss-button" data-action="studio-view" data-view="lore">Lore</button>
          <button class="ss-button" data-action="studio-view" data-view="edit">Edit</button>
          <button class="ss-button" data-action="studio-view" data-view="finalize">Finalize</button>
        </nav>
        <div class="ss-permission-banner" data-role="permission-banner"></div>




        <div class="ss-workspace" data-studio-page="generate" aria-label="Generate">
          <aside class="ss-generation-pane" data-mobile-pane="generation">
            <div class="ss-pane-head">
              <div class="ss-pane-title"><strong>Tune</strong><div class="ss-muted ss-tiny">Generation parameters</div></div>
              <div class="ss-tune-header-actions">
                <details class="ss-recipe-menu" data-role="recipe-menu">
                  <summary class="ss-icon-button ss-recipe-menu-toggle" aria-label="Recipe actions" title="Save, restore and export recipes" aria-haspopup="menu"><span class="ss-menu-dots" aria-hidden="true">•••</span></summary>
                  <div class="ss-recipe-menu-sheet" role="group" aria-label="Recipe actions">
                    <div class="ss-menu-heading">Recipe actions <span>Current settings</span></div>
                    <section class="ss-defaults-menu"><h4>STUDIO DEFAULTS</h4>
                      <button class="ss-menu-action" data-action="save-defaults">${CHECK_ICON}<span>Save current as default</span></button>
                      <button class="ss-menu-action" data-action="restore-defaults">${IMPORT_ICON}<span>Restore saved defaults</span></button>
                      <button class="ss-menu-action ss-menu-danger" data-action="clear-defaults">${TRASH_ICON}<span>Reset to provider defaults</span></button>
                    </section>
                    <section class="ss-character-actions" data-role="active-character-actions" hidden>
                      <h4 data-role="active-character-actions-label">Active character</h4>
                      <button class="ss-menu-action" data-action="save-base-recipe" hidden>${CHECK_ICON}<span>Save recipe to character base</span></button>
                      <button class="ss-menu-action" data-action="save-look-recipe" hidden>${CHECK_ICON}<span>Save recipe to active look</span></button>
                      <button class="ss-menu-action" data-action="save-native-character" hidden>${EXPORT_ICON}<span>Mirror prompts to Lumiverse</span></button>
                    </section>
                    <section class="ss-native-actions"><h4>LUMIVERSE IMAGE GEN</h4>
                      <button class="ss-menu-action" data-action="save-native-main" disabled title="Lumiverse Image Gen is unavailable">${EXPORT_ICON}<span>Save prompts to Lumiverse</span></button>
                      <p>Prompts only. Render settings remain in Studio.</p>
                    </section>
                  </div>
                </details>
                <button class="ss-icon-button ss-pane-toggle" data-action="toggle-generation" title="Collapse generation sidebar" aria-label="Collapse generation sidebar">‹</button>
              </div>
            </div>
            <div class="ss-pane-body">
              <div class="ss-generation-controls">
                <div class="ss-tune-recipe-card">
                  <div class="ss-tune-recipe-identity"><span class="ss-tune-orb">✧</span><span><strong>Active recipe</strong><small data-role="tune-recipe-summary">Current generation settings</small></span></div>
                  <span class="ss-tune-recipe-tag">Custom</span>
                </div>
                <div class="ss-tune-divider">RENDER SETUP</div>
                <details class="ss-tune-group" data-tune-group="model">
                  <summary><span class="ss-tune-group-icon">◇</span><span class="ss-tune-group-copy"><strong>Model &amp; workflow</strong><small data-role="tune-model-summary">Standard Swarm · Checkpoint</small></span><span class="ss-tune-chevron"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="M216.49 168.49a12 12 0 0 1-17 0L128 97l-71.51 71.49a12 12 0 0 1-17-17l80-80a12 12 0 0 1 17 0l80 80a12 12 0 0 1 0 17"/></svg></span></summary>
                  <div class="ss-tune-group-body">
                <section class="ss-workflow-panel">
                  <div class="ss-workflow-picker">
                    <div class="ss-field">
                      <label>Generation workflow</label>
                      <select class="ss-select" data-role="workflow-select" aria-label="Saved Swarm generation workflow">
                        <option value="">Standard Swarm generation</option>
                      </select>
                    </div>
                    <span class="ss-workflow-badge" data-role="workflow-badge" data-active="false">Native</span>
                    <button class="ss-icon-button ss-workflow-configure" data-action="open-workflow-setup" title="Open workflow setup" aria-label="Open workflow setup" disabled>${EXPAND_ICON}</button>
                  </div>
                  <div class="ss-workflow-description" data-role="workflow-description">Use Swarm’s normal parameter pipeline, or select a saved Comfy workflow exposed to its Generate tab.</div>
                </section>
                <div class="ss-field ss-wide">
                  <label>Checkpoint</label>
                  <select class="ss-select" data-role="model"><option value="">Select a connection first</option></select>
                </div>
                  </div>
                </details>
                <details class="ss-tune-group" data-tune-group="canvas" open>
                  <summary><span class="ss-tune-group-icon">▭</span><span class="ss-tune-group-copy"><strong>Canvas &amp; size</strong><small data-role="tune-canvas-summary">Aspect and dimensions</small></span><span class="ss-tune-chevron"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="M216.49 168.49a12 12 0 0 1-17 0L128 97l-71.51 71.49a12 12 0 0 1-17-17l80-80a12 12 0 0 1 17 0l80 80a12 12 0 0 1 0 17"/></svg></span></summary>
                  <div class="ss-tune-group-body">
                    <div class="ss-orientation-heading"><span>Orientation</span><button class="ss-button ss-context-button" data-action="change-orientation" data-role="orientation-action" title="Flip the current aspect ratio">${PORTRAIT_ICON}<span>Portrait</span></button></div>
                    <div class="ss-tune-orientation-display" role="group" aria-label="Canvas orientation"><button type="button" class="ss-orientation-landscape" data-action="select-orientation" data-orientation="landscape" aria-pressed="false">Landscape</button><button type="button" class="ss-orientation-square" data-action="select-orientation" data-orientation="square" aria-pressed="false">Square</button><button type="button" class="ss-orientation-portrait" data-action="select-orientation" data-orientation="portrait" aria-pressed="false">Portrait</button></div>
                <div class="ss-aspect-controls">
                  <div class="ss-field">
                    <label>Aspect ratio</label>
                    <select class="ss-select" data-role="aspect">
                      ${Object.entries(ASPECT_PRESETS).map(([value, preset]) => `<option value="${value}">${preset.label}</option>`).join("")}
                      <option value="custom">Custom / unlink</option>
                    </select>
                  </div>
                  <div class="ss-field" data-role="size-scale-field">
                    <label>Image scale</label>
                    <div class="ss-size-slider-row">
                      <input data-role="size-slider" type="range" min="256" max="2048" step="64" value="1024" />
                      <span class="ss-size-readout" data-role="size-readout">1024 × 1024</span>
                    </div>
                  </div>
                  <div class="ss-custom-size" data-role="custom-size" hidden>
                    <div class="ss-field">
                      <label>Width</label>
                      <input class="ss-input" data-role="width" type="number" min="64" max="4096" step="64" value="1024" />
                    </div>
                    <button class="ss-icon-button ss-size-link" data-action="toggle-size-link" data-role="size-link" data-linked="true" aria-pressed="true" title="Width and height are linked">${LINK_SIZE_ICON}</button>
                    <div class="ss-field">
                      <label>Height</label>
                      <input class="ss-input" data-role="height" type="number" min="64" max="4096" step="64" value="1024" />
                    </div>
                    <input data-role="link-size" type="checkbox" checked hidden />
                  </div>
                </div>
                  </div>
                </details>
                <details class="ss-tune-group" data-tune-group="sampling" open>
                  <summary><span class="ss-tune-group-icon">✧</span><span class="ss-tune-group-copy"><strong>Sampling &amp; quality</strong><small data-role="tune-sampling-summary">Steps · CFG · Seed</small></span><span class="ss-tune-chevron"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="M216.49 168.49a12 12 0 0 1-17 0L128 97l-71.51 71.49a12 12 0 0 1-17-17l80-80a12 12 0 0 1 17 0l80 80a12 12 0 0 1 0 17"/></svg></span></summary>
                  <div class="ss-tune-group-body">
                    <div class="ss-sampling-pair">
                <div class="ss-field">
                  <label>Steps</label>
                  <input class="ss-input" data-role="steps" type="number" min="1" max="150" step="1" value="20" />
                </div>
                <div class="ss-field">
                  <label>CFG</label>
                  <input class="ss-input" data-role="cfg" type="number" min="1" max="30" step="0.5" value="7" />
                </div>
                    </div>
                <div class="ss-field ss-wide">
                  <label>Seed</label>
                  <input class="ss-input" data-role="seed" type="number" step="1" value="-1" title="-1 uses a random seed" />
                </div>
                    <div class="ss-seed-actions"><button class="ss-button" data-action="random-seed-mobile" title="Set seed to -1 for a random generation">${RANDOM_SEED_ICON}<span>Random</span></button><button class="ss-button" data-action="use-output-seed" title="Reuse the latest generated output's seed">${CURRENT_SEED_ICON}<span>Use output seed</span></button></div>
                    <div class="ss-field-help ss-seed-hint">-1 generates a random seed.</div>
                    <details class="ss-finalize-ref-tune"><summary>Reference conditioning <span aria-hidden="true">⌄</span></summary><button type="button" class="ss-button" data-action="open-tool-settings" data-tool-tab="reference" data-tool-scope="generate">${SETTINGS_ICON} Reference tool settings</button><label class="ss-field"><span>Reference method</span><select class="ss-select" data-role="reference-adapter">${REFERENCE_ADAPTERS.map(adapter=>`<option value="${adapter.id}">${adapter.label}</option>`).join("")}</select></label><label class="ss-field" data-role="reference-strength-field"><span>Reference strength</span><input class="ss-input" data-role="reference-strength" type="number" min="0" max="3" step="0.05" value="0.65"></label><label class="ss-field" data-role="reference-purpose-field"><span>Use reference for</span><select class="ss-select" data-role="reference-purpose"><option value="keep the same subject">Keep the same subject</option><option value="suggest the visual style">Visual style</option><option value="copy pose and layout">Pose and layout</option><option value="balanced">Balanced</option></select></label><div class="ss-sampling-pair" data-role="legacy-reference-guidance"><label class="ss-field"><span>Reference guidance</span><input class="ss-input" type="number" data-role="anima-ref-guidance" min="1" max="12" step="0.25" value="4.5"></label><label class="ss-field"><span>Guidance end</span><input class="ss-input" type="number" data-role="anima-ref-end" min="0" max="1" step="0.05" value="1"></label></div><div class="ss-anima-ref-slots"><button class="ss-button" data-action="anima-ref-pick" data-index="0"><img data-role="anima-ref-thumb-0" alt="" hidden>${LIBRARY_ICON}<span data-role="anima-ref-slot-0">Reference A</span></button><button class="ss-button" data-action="anima-ref-pick" data-index="1"><img data-role="anima-ref-thumb-1" alt="" hidden>${LIBRARY_ICON}<span data-role="anima-ref-slot-1">Reference B</span></button><button type="button" class="ss-icon-button" data-action="open-tool-settings" data-tool-tab="reference" data-tool-scope="generate" title="Reference tool settings" aria-label="Reference tool settings">${SETTINGS_ICON}</button><button class="ss-icon-button" data-action="anima-ref-clear" title="Clear manual references" aria-label="Clear manual references">${editIcon("erase")}</button></div><p class="ss-muted ss-tiny" data-role="anima-ref-info">Use the active character binding, or choose one or two saved references. Two are stitched left/right; describe subjects in that order. Text CFG is independent.</p></details>
                    <div class="ss-sampling-pair">
                <div class="ss-field ss-wide">
                  <label>Sampler</label>
                  <select class="ss-select" data-role="sampler"><option value="">Connection default</option></select>
                </div>
                <div class="ss-field ss-wide">
                  <label>Scheduler</label>
                  <select class="ss-select" data-role="scheduler"><option value="">Connection default</option></select>
                </div>
                    </div>
                  </div>
                </details>
                <details class="ss-tune-group ss-init-group">
                  <summary><span class="ss-tune-group-icon">▧</span><span class="ss-tune-group-copy"><strong>Image to image</strong><small>Starting image &amp; creativity</small></span><span class="ss-tune-chevron"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="M216.49 168.49a12 12 0 0 1-17 0L128 97l-71.51 71.49a12 12 0 0 1-17-17l80-80a12 12 0 0 1 17 0l80 80a12 12 0 0 1 0 17"/></svg></span></summary>
                  <div class="ss-tune-group-body">
                <div class="ss-init-slot" data-role="tune-init-slot"><div class="ss-init-panel">
                  <div class="ss-init-preview" data-role="init-preview">No init</div>
                  <div class="ss-init-content">
                    <div class="ss-init-head"><strong class="ss-tiny">Init image</strong><span class="ss-init-label" data-role="init-label">Text-to-image</span><button type="button" class="ss-icon-button" data-action="open-tool-settings" data-tool-tab="img2img" data-tool-scope="edit" title="Img2img tool settings" aria-label="Img2img tool settings">${SETTINGS_ICON}</button></div>
                    <div class="ss-init-actions">
                      <button class="ss-button" data-action="use-current-init" disabled>Use current</button>
                      <button class="ss-button" data-action="pick-init">Choose file</button>
                      <button class="ss-button ss-button-danger" data-action="clear-init" disabled>Clear</button>
                    </div>
                  </div>
                  <label class="ss-creativity-row"><span>Creativity</span><input data-role="denoise" type="range" min="0" max="1" step="0.05" value="0.6" /><span data-role="denoise-label">0.60</span></label>
                  <input data-role="init-file" type="file" accept="image/*" hidden />
                </div>                  </div>
                </details>
              </div>
              <details class="ss-advanced ss-tune-group">
                <summary><span class="ss-tune-group-icon">${SETTINGS_ICON}</span><span class="ss-tune-group-copy"><strong>Advanced Swarm controls</strong><small>Presets, components &amp; overrides</small></span><span class="ss-tune-chevron"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" aria-hidden="true"><path fill="currentColor" d="M216.49 168.49a12 12 0 0 1-17 0L128 97l-71.51 71.49a12 12 0 0 1-17-17l80-80a12 12 0 0 1 17 0l80 80a12 12 0 0 1 0 17"/></svg></span></summary>
                <div class="ss-advanced-grid ss-tune-group-body">
                  <div class="ss-field ss-wide">
                    <label>Swarm preset stack</label>
                    <div class="ss-preset-picker">
                      <select class="ss-select" data-role="presets"><option value="">Add a preset…</option></select>
                      <button class="ss-icon-button ss-preset-manage" data-action="open-preset-manager" data-role="manage-swarm-presets" title="Manage Swarm presets" aria-label="Manage Swarm presets" hidden>${SETTINGS_ICON}</button>
                      <button class="ss-button" data-action="add-swarm-preset" data-role="add-swarm-preset" hidden>Save current</button>
                    </div>
                    <div class="ss-preset-stack" data-role="preset-stack">
                      <div class="ss-empty ss-preset-empty">No presets selected.</div>
                    </div>
                    <div class="ss-field-help" data-role="preset-resolved">Enabled presets are applied from top to bottom.</div>
                  </div>
                  <button type="button" class="ss-button ss-wide" data-action="open-tool-settings" data-tool-tab="components" data-tool-scope="generate">${SETTINGS_ICON} Tool settings · components</button>
                </div>
              </details>
            </div>
          </aside>

          <div class="ss-resize-handle ss-resize-generation" data-resize="generation" role="separator" aria-orientation="vertical" title="Drag to resize generation controls"></div>

          <main class="ss-center">
            <section class="ss-output-stage" data-role="output-stage" data-mobile-pane="create">
              <div class="ss-output-stage-head">
                <div class="ss-section-title"><strong>Current output</strong><span class="ss-muted ss-tiny">Saved by Lumiverse</span></div>
                <div class="ss-output-actions">
                  <button type="button" class="ss-icon-button" data-action="download-output" aria-label="Download output" title="Download output" disabled>${DOWNLOAD_ICON}</button>
                  <button type="button" class="ss-icon-button" data-action="copy-output" aria-label="Copy output URL" title="Copy output URL" disabled>${BINDING_LINK_ICON}</button>
                  <button type="button" class="ss-icon-button" data-action="append-to-chat" aria-label="Append output to chat" disabled>${APPEND_CHAT_ICON}</button>
                  <button type="button" class="ss-icon-button" data-action="edit-artwork" aria-label="Open in Edit" title="Open in Edit" disabled>${INPAINT_ICON}</button>
                  <button type="button" class="ss-icon-button" data-action="upscale-output" aria-label="AI upscale output" title="AI model / custom ComfyUI upscale" disabled>${EXPAND_ICON}</button>
                </div>
              </div>
              <div class="ss-current-preview" data-role="current-preview" data-action="inspect-output" title="Open full-size image and generation details">
                <button class="ss-icon-button ss-favorite-button ss-current-favorite" data-action="toggle-current-favorite" data-role="current-favorite" type="button" aria-label="Favorite current output" title="Add to Favorites" disabled>${STAR_ICON}</button>
                <div class="ss-preview-empty" data-role="preview-empty"><strong>No output yet</strong>Generate an image or open one from History.</div>
                <img data-role="preview-image" alt="Generated image preview" hidden />
                <div class="ss-preview-loading" data-role="preview-loading" hidden>
                  <div class="ss-generation-progress" data-role="generation-progress" data-indeterminate="true">
                    <div class="ss-progress-track"><span class="ss-progress-fill" data-role="progress-fill"></span></div>
                    <div class="ss-progress-label" data-role="progress-label">Preparing…</div>
                  </div>
                </div>
              </div>
              <div class="ss-background-activity" data-role="background-activity" hidden>
                <img data-role="background-preview" alt="Cast background preview" hidden />
                <span class="ss-background-activity-icon">${LANDSCAPE_ICON}</span>
                <div class="ss-background-activity-copy"><strong data-role="background-label" role="status"></strong><small data-role="background-detail"></small><progress data-role="background-progress" max="100"></progress></div>
                <button type="button" class="ss-button ss-button-danger ss-background-retry" data-action="cancel-genesis-activity" hidden>Cancel set</button>
                <button type="button" class="ss-button ss-background-retry" data-action="retry-background-activity" hidden>Retry</button>
                <button type="button" class="ss-icon-button" data-action="dismiss-background-ready" aria-label="Dismiss Cast ready notification" title="Dismiss notification" hidden>×</button>
              </div>
              <div class="ss-output-meta">
                <div class="ss-output-label" data-role="output-label">Nothing selected</div>
                <span class="ss-zoom-hint">Click image for full size + prompts</span>
              </div>
            </section>

            <div class="ss-center-resizer" data-resize="prompt" role="separator" aria-orientation="horizontal" title="Drag to resize prompt area"></div>

            <section class="ss-prompt-panel" data-mobile-pane="create">
              <details class="ss-create-init"><summary>Image to image</summary><div data-role="create-init-slot"></div></details>
              <div class="ss-section-head ss-prompt-head">
                <div class="ss-section-title"><strong>Prompt</strong><span class="ss-muted ss-tiny">LoRA triggers are opt-in</span></div>
                <div class="ss-prompt-status" data-role="prompt-run-status">Waiting for SwarmUI.</div><button type="button" class="ss-button" data-role="resolve-component-error" data-action="open-tool-settings" data-tool-tab="reference" data-tool-scope="generate" hidden>Choose installed component</button>
                <div class="ss-prompt-actions">
                  <label class="ss-mobile-stack-picker">
                    <span>Stack</span>
                    <select class="ss-select" data-role="mobile-stack-preset" aria-label="Load a saved LoRA stack">
                      <option value="">Saved stacks…</option>
                    </select>
                  </label>
                  <button class="ss-button ss-button-primary ss-generate ss-desktop-generate" data-action="generate" disabled>Generate image</button>
                </div>
              </div>
              <div class="ss-prompt-context"><button class="ss-active-visual-pill" data-role="active-visual-pill" data-action="toggle-active-visual" type="button" hidden></button><button class="ss-active-visual-pill" data-role="active-persona-visual-pill" data-action="toggle-active-persona-visual" type="button" hidden></button><span class="ss-active-preset-pill" data-role="active-preset-pill" hidden></span><button class="ss-active-visual-pill ss-active-style-pill" data-role="active-style-pill" data-action="style-provenance" type="button" aria-expanded="false" hidden></button><div class="ss-lore-provenance ss-style-provenance" data-role="style-provenance" popover="auto" aria-label="Render Style provenance"></div><button class="ss-lore-provenance-button" data-action="lore-provenance" type="button" aria-label="Lore provenance, 0 selected" aria-expanded="false" title="Lore provenance"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1zm0 0v14"/></svg><span data-role="lore-provenance-count">0</span></button><div class="ss-lore-provenance" data-role="lore-provenance" popover="auto" aria-label="Lore provenance"></div></div>
              <div class="ss-prompt-grid">
                <div class="ss-field">
                  <div class="ss-prompt-field-head">
                    <label for="ss-positive-v3">Positive</label>
                    <button class="ss-prompt-editor-button" data-action="edit-prompt" data-prompt-role="positive" title="Open positive prompt in Lumiverse editor" aria-label="Expand positive prompt">${EXPAND_ICON}</button>
                  </div>
                  <textarea id="ss-positive-v3" class="ss-textarea" data-role="positive" placeholder="Describe the image…"></textarea>
                  <div class="ss-field-help" data-role="trigger-summary">No inherited trigger phrases.</div>
                </div>
                <div class="ss-field">
                  <div class="ss-prompt-field-head">
                    <label for="ss-negative-v3">Negative</label>
                    <button class="ss-prompt-editor-button" data-action="edit-prompt" data-prompt-role="negative" title="Open negative prompt in Lumiverse editor" aria-label="Expand negative prompt">${EXPAND_ICON}</button>
                  </div>
                  <textarea id="ss-negative-v3" class="ss-textarea" data-role="negative" placeholder="What should not appear…"></textarea>
                  <div class="ss-field-help">Passed through Lumiverse's SwarmUI provider.</div>
                </div>
              </div>
              <div class="ss-mobile-prompt-tools">
                <button class="ss-button ss-mobile-prompt-tool" data-action="use-current-init" data-role="mobile-init-action" title="Use the current output as init image" disabled>${INIT_IMAGE_ICON}<span>Use as init</span></button>
                <button class="ss-button ss-mobile-prompt-tool" data-action="toggle-seed-mode" data-role="seed-action-mobile" title="Lock or randomize the next seed">${RANDOM_SEED_ICON}<span>Random seed</span></button>
                <button class="ss-button ss-mobile-prompt-tool" data-action="append-to-chat" title="Append current output to chat" disabled>${APPEND_CHAT_ICON}<span>Append</span></button>
              </div>
            </section>
          </main>

          <div class="ss-resize-handle ss-resize-history" data-resize="history" role="separator" aria-orientation="vertical" title="Drag to resize stack and history"></div>

          <aside class="ss-history-pane ss-utility-rail" data-mobile-pane="history">
            <section class="ss-working-stack" data-mobile-pane="desktop-stack"><header class="ss-section-head"><strong>LoRA Stack</strong><span data-role="generate-stack-count" class="ss-muted"></span></header><div class="ss-stack-list" data-role="generate-stack-list"></div></section>
            <details class="ss-rail-history" data-role="rail-history"><summary>History · <span data-role="output-count">0</span> outputs</summary>
            <div class="ss-pane-head">
              <div class="ss-pane-title"><strong>History</strong><div class="ss-muted ss-tiny">Saved outputs</div></div>
              <button class="ss-icon-button ss-pane-toggle" data-action="refresh-outputs" title="Refresh output history" aria-label="Refresh output history">↻</button>
            </div>
            <div class="ss-pane-body ss-history-grid" data-role="history-grid">
              <div class="ss-empty">Outputs created in this chat will appear here.</div>
            </div>
            <div class="ss-history-pagination">
              <button class="ss-button" data-action="history-prev" disabled>‹</button>
              <span class="ss-history-page-label" data-role="history-page">1 / 1</span>
              <button class="ss-button" data-action="history-next" disabled>›</button>
            </div>
            </details>
          </aside>
        </div>

        <section class="ss-cast-workspace" data-studio-page="cast" aria-label="Cast" hidden></section>
        <section class="ss-visuals-workspace" data-studio-page="visuals" aria-label="Visuals" hidden></section>
        <section class="ss-lore-page" data-studio-page="lore" aria-label="Lore" hidden><div data-role="visual-lore-root"></div></section>
        <section data-studio-page="edit" aria-label="Edit artwork" hidden></section>
        <section data-studio-page="finalize" aria-label="Finalize artwork" hidden></section>
        <section class="ss-styles-workspace" data-studio-page="styles" aria-label="Styles" hidden>
          <header class="ss-styles-header">${academyWorkspaceHeading("styles","Styles","Reusable visual direction",SPARKLE_ICON)}<span class="ss-muted ss-tiny" data-role="dock-summary">0 models · 0 stacked</span></header>
          <div class="ss-styles-columns" data-role="styles-columns" data-collapsed="false">
          <section class="ss-style-column ss-style-editor-column" data-style-column="saved" data-mobile-pane="style">
          <button class="ss-button ss-style-collapse" data-action="style-collapse" aria-expanded="true" aria-label="Collapse Styles editor">Styles ‹</button>
          <div class="ss-saved-style-editor" data-role="style-editor">
            <header class="ss-style-selection"><button class="ss-button" data-action="style-new" aria-label="New Style">+</button><label>Saved Style<select class="ss-select" data-role="render-style"><option value="">New Style</option></select></label><p class="ss-muted" data-role="style-summary">Choose a Style or create one.</p><p class="ss-style-active-status" data-role="style-active-status" aria-live="polite">No workspace Style applied.</p></header>
            <div class="ss-style-columns">
              <section class="ss-style-composition"><h3>Identity &amp; prompts</h3>
                <label>Name<input class="ss-input" data-role="style-name" placeholder="Soft painterly render"></label>
                <label>LoRA stack<select class="ss-select" data-role="style-stack"><option value="">No stack</option></select></label>
                <label>Positive addition<textarea class="ss-textarea" data-role="style-positive" placeholder="Lighting, medium, mood…"></textarea></label>
                <label>Negative addition<textarea class="ss-textarea" data-role="style-negative" placeholder="Things to avoid…"></textarea></label>
              </section>
              <details class="ss-style-recipe"><summary>Render recipe <span data-role="recipe-summary">Inherits current settings</span></summary><p class="ss-muted ss-tiny">Leave a field empty to inherit the current settings.</p>
                <label>Checkpoint<input class="ss-input" data-role="style-checkpoint" placeholder="Inherit"></label>
                <div class="ss-recipe-fields">${["width", "height", "steps", "cfg", "sampler", "scheduler"].map(key => `<label>${key === "cfg" ? "CFG" : key[0].toUpperCase() + key.slice(1)}<input class="ss-input" data-role="style-render-${key}" placeholder="Inherit" ${["sampler", "scheduler"].includes(key) ? "" : 'type="number" step="any"'}></label>`).join("")}</div>
                <button class="ss-button" data-action="style-capture">Use current render settings</button>
              </details>
            </div>
            <footer class="ss-style-footer">
              <button class="ss-button ss-button-primary" data-action="style-apply"><span class="ss-desktop-label">Apply Style</span><span class="ss-mobile-label">Apply</span></button>
              <button class="ss-button" data-action="style-save"><span class="ss-desktop-label">Save changes</span><span class="ss-mobile-label">Save</span></button>
              <details class="ss-style-more" data-role="style-more"><summary class="ss-button" aria-label="More Style actions">⋯</summary><div class="ss-style-more-actions">
              <button class="ss-button" data-action="style-duplicate">Duplicate</button>
              <button class="ss-button ss-button-danger" data-action="style-delete">Delete</button>
              <button class="ss-button" data-action="style-clear">Clear active Style</button>
              </div></details>
            </footer>
          </div>
          </section>
          <div class="ss-styles-resizer" data-resize="styles-editor" role="separator" aria-orientation="vertical" title="Drag to resize Style editor and library" tabindex="0"></div>
          <section class="ss-style-column ss-style-library-column" data-style-column="library" data-mobile-pane="loras">
<section class="ss-lora-library">
              <div class="ss-lora-titlebar">
                <div class="ss-section-title"><strong><span class="ss-desktop-label">Select LoRAs</span><span class="ss-mobile-label">LoRAs</span></strong><span class="ss-muted ss-tiny" data-role="lora-count">0 models</span></div>
                <span class="ss-family-chip" data-role="family-chip">Waiting for checkpoint</span>
              </div>
              <div class="ss-library-tools">
                <div class="ss-lora-query">
                  <input class="ss-input" data-role="lora-search" type="search" placeholder="Search keywords, tags, triggers…" />
                  <div class="ss-lora-download-entry" data-role="lora-download-entry" hidden>
                    <input class="ss-input" data-role="lora-download-url" type="url" inputmode="url" placeholder="Paste or drop a Civitai / Hugging Face download URL…" />
                    <input class="ss-input" data-role="lora-download-name" placeholder="Optional save name" />
                    <button class="ss-button ss-button-primary" data-action="start-lora-download" title="Download into SwarmUI">${DOWNLOAD_ICON}<span>Start</span></button>
                    <button class="ss-button" data-action="cancel-lora-download" title="Close downloader">×</button>
                  </div>
                  <div class="ss-lora-download-status" data-role="lora-download-progress" hidden><i></i></div>
                </div>
                <button class="ss-button ss-lora-download-toggle" data-action="toggle-lora-download" title="Download a LoRA" aria-label="Download a LoRA">${DOWNLOAD_ICON}<span>Download</span></button>
                <select class="ss-select ss-lora-filter" data-role="lora-filter" aria-label="LoRA compatibility filter">
                  <option value="compatible">Compatible only</option>
                  <option value="all">All model families</option>
                </select>
                <div class="ss-lora-sort-wrap">
                  <button class="ss-icon-button ss-lora-tool-icon" data-action="toggle-lora-sort-menu" data-role="lora-sort-button" title="Sort LoRAs: Title" aria-label="Sort LoRAs: Title" aria-expanded="false">${SORT_ICON}</button>
                  <div class="ss-lora-sort-menu" data-role="lora-sort-menu" role="menu" hidden>
                    <button class="ss-lora-sort-choice" data-action="select-lora-sort" data-sort-value="title" data-selected="true" role="menuitem">Title</button>
                    <button class="ss-lora-sort-choice" data-action="select-lora-sort" data-sort-value="name" data-selected="false" role="menuitem">Filename</button>
                    <button class="ss-lora-sort-choice" data-action="select-lora-sort" data-sort-value="newest" data-selected="false" role="menuitem">Newest</button>
                  </div>
                  <select data-role="lora-sort" aria-label="Sort LoRAs" hidden>
                    <option value="title">Title</option>
                    <option value="name">Filename</option>
                    <option value="newest">Newest</option>
                  </select>
                </div>
                <button class="ss-icon-button ss-lora-tool-icon" data-action="toggle-lora-folders" data-role="lora-folder-toggle" aria-controls="ss-lora-folders" data-active="false" title="Browse LoRA folders" aria-label="Browse LoRA folders" aria-expanded="false">${FOLDER_TREE_ICON}</button>
              </div>
              <div class="ss-library-status" data-role="metadata-error" hidden></div>
              <div class="ss-lora-browser" data-role="lora-browser" data-folders-open="false">
                <aside class="ss-lora-folder-sidebar" data-role="lora-folder-sidebar" id="ss-lora-folders" aria-label="LoRA folders" hidden>
                  <div class="ss-lora-folder-head">
                    <strong>LoRA folders</strong>
                    <button class="ss-icon-button ss-lora-tool-icon" data-action="toggle-lora-folders" title="Close folder browser" aria-label="Close folder browser">${FOLDER_TREE_ICON}</button>
                  </div>
                  <div class="ss-lora-folder-tree" data-role="lora-folder-tree" role="tree"></div>
                </aside>
                <div class="ss-lora-grid" data-role="lora-grid">
                  <div class="ss-empty">Choose a SwarmUI connection to load its LoRA library.</div>
                </div>
              </div>
              <footer class="ss-library-pagination">
                <button class="ss-button" data-action="lora-page-prev" aria-label="Previous LoRA page">Previous</button>
                <span class="ss-muted" data-role="lora-page-status" aria-live="polite">0 models</span>
                <button class="ss-button" data-action="lora-page-next" aria-label="Next LoRA page">Next</button>
              </footer>
            </section>
          </section>
          <div class="ss-styles-resizer" data-resize="styles-stack" role="separator" aria-orientation="vertical" title="Drag to resize LoRA stack and library" tabindex="0"></div>
          <section class="ss-style-column ss-style-stack-column" data-style-column="stacks" data-mobile-pane="stack">
<section class="ss-stack-pane">
              <div class="ss-section-head">
                <div class="ss-section-title"><strong><span class="ss-desktop-label">LoRA stack</span><span class="ss-mobile-label">Stack</span></strong><span class="ss-muted ss-tiny" data-role="stack-count">0 enabled</span></div>
              </div>
              <div class="ss-stack-head-tools">
                <select class="ss-select" data-role="stack-preset" aria-label="Saved LoRA stacks">
                  <option value="">Saved stacks…</option>
                </select>
                <button class="ss-button" data-action="load-stack" disabled>Load</button>
                <button class="ss-button ss-button-primary" data-action="save-stack">Save</button>
                <button class="ss-button ss-button-danger" data-action="delete-stack" disabled>Delete</button>
              </div>
              <div class="ss-stack-list" data-role="stack-list">
                <div class="ss-empty">Add LoRAs from the library. Metadata triggers stay off until you enable them.</div>
              </div>
              <div class="ss-stack-share-tools">
                <button class="ss-button" data-action="import-stack" title="Import a shared LoRA stack JSON file">${IMPORT_ICON}<span>Import</span></button>
                <button class="ss-button" data-action="export-stack" title="Export the current LoRA stack as shareable JSON">${EXPORT_ICON}<span>Export</span></button>
                <button class="ss-button" data-action="apply-lumi-stack" title="Merge this stack into Lumiverse Image Gen and activate it">${EXPORT_ICON}<span>Apply to Lumi</span></button>
                <button class="ss-button ss-button-danger ss-clear-stack" data-action="clear-stack" disabled>Clear</button>
                <input data-role="stack-import-file" type="file" accept="application/json,.json" hidden />
              </div>
            </section>
          </section>
          </div>
        </section>

        <span class="ss-visually-hidden" role="status" aria-live="polite" data-role="lora-order-status"></span>
        <div class="ss-lora-meta-layer" data-role="lora-meta-layer" hidden>
          <section class="ss-lora-meta-dialog" data-role="lora-meta-dialog" role="dialog" aria-modal="true" aria-label="LoRA metadata"></section>
        </div>

        <div class="ss-commandbar">
          <nav class="ss-mobile-tabs" aria-label="Studio sections">
          <button class="ss-button ss-mobile-tab" data-action="mobile-tab" data-tab="create" data-active="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4-1L20 7l-3-3L5 16Z"/></svg><span>Create</span></button>
          <button class="ss-button ss-mobile-tab" data-action="mobile-tab" data-tab="generation" data-active="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 17h16M8 4v6M16 14v6"/></svg><span>Tune</span></button>
          <button class="ss-button ss-mobile-tab" data-action="mobile-tab" data-tab="style" data-active="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 0-4 2 2 0 0 1 0-4h5a3 3 0 0 0 3-3c0-4-5-7-9-7Z"/><path d="M7 10h.01M11 6h.01M16 7h.01"/></svg><span>Style</span></button>
          <button class="ss-button ss-mobile-tab" data-action="mobile-tab" data-tab="loras" data-active="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 8 9-5 9 5-9 5-9-5Zm0 5 9 5 9-5M3 18l9 5 9-5"/></svg><span>LoRAs</span></button>
          <button class="ss-button ss-mobile-tab" data-action="mobile-tab" data-tab="stack" data-active="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="6" rx="1"/><rect x="4" y="14" width="16" height="6" rx="1"/></svg><span>Stack</span></button>
          <button class="ss-button ss-mobile-tab" data-action="mobile-tab" data-tab="history" data-active="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 1 3 7M3 5v7h7M12 7v5l3 2"/></svg><span>History</span></button>
        </nav>
          <div class="ss-command-summary">
            <div class="ss-run-status" data-role="run-status">Waiting for a SwarmUI connection.</div>
            <div class="ss-stack-summary" data-role="command-stack-summary">No LoRAs enabled</div>
          </div>
          <button class="ss-button ss-button-primary ss-generate ss-mobile-generate" data-action="generate" disabled>Generate image</button>
        </div>

        <div data-deferred-surface="workflow-modal" hidden></div>

        <div data-deferred-surface="missing-lora-modal" hidden></div>

        <div data-deferred-surface="save-preset-modal" hidden></div>

        <div data-deferred-surface="preset-manager-modal" hidden></div>

        <div data-deferred-surface="move-folder-modal" hidden></div>

        <div data-deferred-surface="new-folder-modal" hidden></div>

        <div class="ss-inspector" data-role="inspector" data-inspector-tab="overview" hidden>
          <div class="ss-inspector-stage" data-role="inspector-stage">
            <div class="ss-inspector-topline">
              <span class="ss-inspector-eyebrow">Studio <span aria-hidden="true">/</span> Image <span aria-hidden="true">/</span> Inspect</span>
              <button type="button" class="ss-icon-button ss-inspector-close" data-action="close-inspector" aria-label="Close output inspector" title="Close">×</button>
            </div>
            <div class="ss-inspector-toolbar" role="toolbar" aria-label="Image viewer">
              <button type="button" class="ss-icon-button ss-favorite-button" data-action="toggle-current-favorite" data-role="inspector-favorite" aria-label="Favorite output" title="Add to Favorites">${STAR_ICON}</button>
              <span class="ss-inspector-divider" aria-hidden="true"></span>
              <button type="button" class="ss-icon-button" data-action="zoom-out" aria-label="Zoom out" title="Zoom out">−</button>
              <button type="button" class="ss-button ss-inspector-zoom-label" data-action="zoom-reset" data-role="zoom-label" title="Fit image to viewer">Fit</button>
              <button type="button" class="ss-icon-button" data-action="zoom-in" aria-label="Zoom in" title="Zoom in">+</button>
              <span class="ss-inspector-divider" aria-hidden="true"></span>
              <button type="button" class="ss-button" data-action="download-output">Download</button>
            </div>
            <div class="ss-inspector-picture"><img class="ss-inspector-image" data-role="inspector-image" alt="Full-size generated output" /></div>
            <div class="ss-inspector-image-foot">
              <div><strong>Generated output</strong><span data-role="inspector-image-dimensions"></span></div>
              <button type="button" class="ss-button" data-action="copy-output">Copy image link</button>
            </div>
          </div>
          <aside class="ss-inspector-details" aria-label="Generation inspector">
            <header class="ss-inspector-details-head">
              <div>
                <div class="ss-inspector-eyebrow">Image / Output inspector</div>
                <h3>Generated image</h3>
                <p class="ss-inspector-filename" data-role="inspector-title">Generated output</p>
              </div>
            </header>
            <div class="ss-inspector-overview-head">
              <div class="ss-inspector-facts" data-role="inspector-summary-facts" aria-label="Output summary"></div>
              <div class="ss-inspector-actions" role="group" aria-label="Output actions">
                <button type="button" class="ss-button ss-inspector-edit-entry" data-action="edit-artwork" title="Open the image in Studio Edit"><span class="ss-inspector-tool-mark">${editIcon("wand")}</span><span class="ss-inspector-tool-copy"><strong>Open in Edit</strong><small>Canvas &amp; image tools</small></span><svg class="ss-inspector-tool-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
                <button type="button" class="ss-button ss-inspector-tool" data-action="edit-region" title="Edit region · Inpaint">${INPAINT_ICON}<span>Inpaint</span></button>
                <button type="button" class="ss-button ss-inspector-tool" data-action="finalize-artwork" title="Open in Finalize">${editIcon("wand")}<span>Finalize</span></button>
                <button type="button" class="ss-button ss-inspector-tool" data-action="upscale-output" title="AI model / custom ComfyUI upscale">${editIcon("upscale")}<span>AI Upscale</span></button>
                <button type="button" class="ss-button ss-inspector-tool" data-action="reuse-parameters" title="Reuse recorded generation parameters">${editIcon("rotate")}<span>Reuse</span></button>
                <button type="button" class="ss-button ss-inspector-tool" data-action="use-as-init" title="Use this output as an image-to-image input">${INIT_IMAGE_ICON}<span>Use as init</span></button>
              </div>
            </div>
            <div class="ss-inspector-tabs" role="tablist" aria-label="Output information">
              <button type="button" role="tab" aria-selected="true" tabindex="0" data-action="inspector-tab" data-inspector-tab="overview">Overview</button>
              <button type="button" role="tab" aria-selected="false" tabindex="-1" data-action="inspector-tab" data-inspector-tab="prompt">Prompt</button>
              <button type="button" role="tab" aria-selected="false" tabindex="-1" data-action="inspector-tab" data-inspector-tab="details">Details</button>
            </div>
            <div class="ss-inspector-sidebar">
              <section class="ss-inspector-pane" data-inspector-pane="overview" role="tabpanel" aria-label="Overview">
                <div class="ss-inspector-block">
                  <div class="ss-inspector-block-head"><h4>Generation</h4><span>Recorded metadata</span></div>
                  <dl class="ss-inspector-properties">
                    <dt>Model</dt><dd data-role="inspector-model">Not recorded</dd>
                    <dt>Resolution</dt><dd data-role="inspector-resolution">Not recorded</dd>
                    <dt>Processing</dt><dd data-role="inspector-time">Not recorded</dd>
                    <dt>Workflow</dt><dd data-role="inspector-workflow">Not recorded</dd>
                  </dl>
                </div>
                <div class="ss-inspector-block">
                  <div class="ss-inspector-block-head"><h4>Prompt</h4><button type="button" class="ss-inspector-text-button" data-action="inspector-show-prompt">View full ›</button></div>
                  <p class="ss-inspector-prompt-preview" data-role="inspector-prompt-preview">Prompt metadata is unavailable for this older output.</p>
                </div>
                <div class="ss-inspector-block">
                  <div class="ss-inspector-block-head"><h4>Use in Lumiverse</h4></div>
                  <div class="ss-inspector-send">
                    <button type="button" class="ss-button ss-inspector-send-trigger" data-action="inspector-send-toggle" aria-expanded="false" aria-controls="ss-inspector-send-menu">Send image to… <span aria-hidden="true">⌄</span></button>
                    <div class="ss-inspector-send-menu" data-role="inspector-send-menu" id="ss-inspector-send-menu" hidden>
                      <button type="button" data-action="append-to-chat" disabled>Append to current chat</button>
                      <button type="button" data-action="send-character-gallery" disabled>Send to character gallery</button>
                      <button type="button" data-action="set-character-picture" disabled>Set as character picture</button>
                      <button type="button" data-action="set-persona-picture" disabled>Set as persona picture</button>
                    </div>
                  </div>
                </div>
              </section>
              <section class="ss-inspector-pane" data-inspector-pane="prompt" role="tabpanel" aria-label="Prompt" hidden>
                <div class="ss-inspector-block">
                  <div class="ss-inspector-block-head"><h4>Rendered positive prompt</h4><button type="button" class="ss-inspector-text-button" data-action="inspector-copy-prompt">Copy</button></div>
                  <p class="ss-inspector-copy" data-role="inspector-positive">Prompt metadata is unavailable for this older output.</p>
                </div>
                <div class="ss-inspector-block">
                  <div class="ss-inspector-block-head"><h4>Rendered negative prompt</h4></div>
                  <p class="ss-inspector-copy" data-role="inspector-negative">No negative prompt recorded.</p>
                </div>
              </section>
              <section class="ss-inspector-pane" data-inspector-pane="details" role="tabpanel" aria-label="Details" hidden>
                <div class="ss-inspector-block">
                  <div class="ss-inspector-block-head"><h4>Source and parameters</h4></div>
                  <div class="ss-inspector-facts" data-role="inspector-facts"></div>
                </div>
                <div class="ss-inspector-block ss-inspector-optional" data-role="inspector-presets-block" hidden>
                  <div class="ss-inspector-block-head"><h4>Used presets</h4></div>
                  <p class="ss-inspector-copy" data-role="inspector-presets"></p>
                </div>
                <div class="ss-inspector-block ss-inspector-optional" data-role="inspector-loras-block" hidden>
                  <div class="ss-inspector-block-head"><h4>LoRA stack</h4></div>
                  <p class="ss-inspector-copy" data-role="inspector-loras"></p>
                </div>
                <div class="ss-inspector-block ss-inspector-path" data-role="inspector-path" hidden>
                  <div class="ss-inspector-block-head"><h4>Verified SwarmUI path</h4></div>
                  <code data-role="inspector-path-value"></code>
                </div>
              </section>
            </div>
            <footer class="ss-inspector-footer">
              <button type="button" class="ss-button" data-action="open-output-library">Output library</button>
              <button type="button" class="ss-button ss-button-danger" data-action="delete-output" disabled>Delete output</button>
            </footer>
          </aside>
        </div>

        <div class="ss-output-library" data-role="output-library" data-view="folders" data-selection-mode="false" hidden>
          <header class="ss-library-head">
            <div class="ss-library-head-copy">
              <div class="ss-academy-title-row"><strong data-role="library-heading">Output library</strong>${academyGuideMarkup("library")}</div>
              <span class="ss-muted ss-tiny" data-role="library-inventory-status" role="status">Lumiverse-owned Swarm Studio images and virtual folders</span>
            </div>
            <label class="ss-library-folder-search">
              ${SEARCH_ICON}
              <input class="ss-input" data-role="library-folder-search" type="search" placeholder="Search folders…" aria-label="Search folders" />
            </label>
            <button class="ss-icon-button ss-library-close" data-action="close-output-library" data-role="library-close" aria-label="Close output library" title="Close output library">×</button>
          </header>
          <div class="ss-library-selectbar ss-library-replacebar" data-role="library-replacebar" hidden>
            <p class="ss-library-replace-status" data-role="library-replace-status" role="status">Choose one image to replace the illustration in chat.</p>
            <div class="ss-library-selection-actions">
              <button type="button" class="ss-button" data-action="close-output-library">Cancel</button>
              <button type="button" class="ss-button ss-button-primary" data-action="confirm-library-pick" disabled>${CHECK_ICON}<span>Replace image</span></button>
            </div>
          </div>
          <section class="ss-library-landing" data-role="library-folders">
            <div class="ss-library-landing-inner">
              <nav class="ss-library-breadcrumb" data-role="library-expression-breadcrumb" aria-label="Library location" hidden>
                <button type="button" class="ss-library-back" data-action="library-expression-back">${BACK_ICON}<span>Folders</span></button>
                <span aria-hidden="true">/</span><strong>Expressions</strong>
              </nav>
              <div class="ss-library-folder-grid" data-role="library-folder-grid">
                <div class="ss-empty">Loading folders…</div>
              </div>
              <p class="ss-library-folder-note ss-muted ss-tiny">Virtual folders organize outputs without moving the original Lumiverse images.</p>
            </div>
          </section>
          <main class="ss-library-folder-view" data-role="library-folder-view">
            <header class="ss-library-folder-header">
              <nav class="ss-library-breadcrumb" aria-label="Library location">
                <button type="button" class="ss-library-back" data-action="library-back">${BACK_ICON}<span data-role="library-folder-back-label">Folders</span></button>
                <span aria-hidden="true">/</span>
                <strong data-role="library-breadcrumb-title">All outputs</strong>
              </nav>
              <div class="ss-library-folder-heading">
                <div class="ss-library-folder-cover" data-role="library-folder-cover">${FOLDER_ICON}</div>
                <div class="ss-library-folder-title-copy">
                  <span class="ss-library-folder-kind" data-role="library-folder-kind" hidden>Character visuals</span>
                  <h2 data-role="library-title">All outputs</h2>
                  <span class="ss-muted" data-role="library-count">0 images</span>
                </div>
                <div class="ss-library-folder-actions">
                  <button type="button" class="ss-button" data-action="cycle-library-preview"></button>
                  <button type="button" class="ss-button" data-action="upload-library-image">Upload image</button>
                  <button class="ss-button" data-action="toggle-library-search">${SEARCH_ICON}<span>Search</span></button>
                  <button class="ss-button" data-action="toggle-library-selection">${CHECK_ICON}<span>Select</span></button>
                  <button class="ss-button ss-button-primary" data-action="open-visual-profile" data-role="library-visual-button" hidden>${SPARKLE_ICON}<span>Prompts &amp; visuals</span></button>
                  <button type="button" class="ss-button" data-action="open-folder-expressions" data-role="library-expression-button" hidden>Expressions</button>
                  <button class="ss-icon-button ss-library-folder-delete" data-action="delete-output-folder" data-role="library-delete-folder" title="Delete folder" aria-label="Delete folder">${TRASH_ICON}</button>
                </div>
                <div class="ss-library-pagination">
                  <button class="ss-icon-button" data-action="library-prev" disabled aria-label="Previous page">‹</button>
                  <span class="ss-history-page-label" data-role="library-page">1 / 1</span>
                  <button class="ss-icon-button" data-action="library-next" disabled aria-label="Next page">›</button>
                </div>
              </div>
              <label class="ss-library-usage-filter" data-role="library-usage-wrap" hidden>
                <span>Usage</span><select class="ss-input" data-role="library-usage" aria-label="Filter expression usage">
                  <option value="all">All images</option><option value="cast">Cast asset</option><option value="original">Original</option><option value="unused">Unused</option><option value="unchecked">Unchecked</option>
                </select><span class="ss-muted ss-tiny" data-role="library-usage-hint">Across all saved Casts</span>
              </label>
              <label class="ss-library-folder-query" data-role="library-search-wrap" hidden>
                ${SEARCH_ICON}
                <input class="ss-input" data-role="library-search" type="search" placeholder="Search prompts, model, LoRAs, presets…" aria-label="Search output metadata" />
              </label>
            </header>
            <div class="ss-library-selectbar" data-role="library-selectbar" hidden>
              <span class="ss-library-selection-count" data-role="library-selection-count">Select</span>
              <button class="ss-button ss-library-select-page" data-action="select-library-page" data-role="library-select-page" hidden>Select page</button>
              <button type="button" class="ss-button" data-action="select-library-matching" data-role="library-select-matching" hidden>Select matching</button>
              <label class="ss-library-nonstarred" data-role="library-nonstarred" hidden>
                <input type="checkbox" data-role="library-select-nonstarred" />
                <span>Select only non-starred</span>
              </label>
              <div class="ss-library-selection-actions" data-role="library-selection-actions" hidden>
                <button class="ss-button ss-library-favorite-selected" data-action="bulk-favorite-outputs">${STAR_ICON}<span>Favorite</span></button>
                <button class="ss-button" data-action="bulk-send-character-gallery" disabled>Send to character gallery</button>
                <button class="ss-button" data-action="bulk-move-outputs">Move…</button>
                <button class="ss-button ss-button-danger" data-action="bulk-delete-outputs">Delete</button>
              </div>
            </div>
            <div class="ss-output-library-grid" data-role="library-grid">
              <div class="ss-empty">Loading outputs…</div>
            </div>
          </main>
          <div data-deferred-surface="library-visual-profile" hidden></div>
        </div>
      </div>
    `
    const settingsLayer = this.root.querySelector<HTMLElement>('[data-role="config-popover"]')
    const shell = this.root.querySelector<HTMLElement>(".ss-shell")
    if (settingsLayer && shell) shell.appendChild(settingsLayer)
  }

  // Rare dialogs remain markup strings until opened; no hidden DOM or images at startup.
  private mountDeferredSurface(role: string): void {
    const placeholder = this.root.querySelector<HTMLElement>(`[data-deferred-surface="${role}"]`)
    if (!placeholder) return
    switch (role) {
      case "workflow-modal": placeholder.outerHTML = `
<div class="ss-workflow-modal" data-role="workflow-modal" hidden>
          <section class="ss-workflow-modal-card" role="dialog" aria-modal="true" aria-labelledby="ss-workflow-modal-title">
            <header class="ss-workflow-modal-head">
              <div class="ss-workflow-modal-title">
                <span class="ss-eyebrow">ComfyUI · Saved workflow</span>
                <strong id="ss-workflow-modal-title" data-role="workflow-modal-title">Workflow setup</strong>
              </div>
              <button class="ss-icon-button" data-action="close-workflow-setup" aria-label="Close workflow setup">×</button>
            </header>
            <div class="ss-workflow-modal-description" data-role="workflow-modal-description">Exposed workflow parameters appear here.</div>
            <div class="ss-workflow-fields" data-role="workflow-fields"></div>
            <footer class="ss-workflow-modal-actions">
              <button class="ss-button" data-action="use-standard-workflow">Use standard generation</button>
              <button class="ss-button ss-button-primary" data-action="close-workflow-setup">Done</button>
            </footer>
          </section>
        </div>
`; break
      case "missing-lora-modal": placeholder.outerHTML = `
<div class="ss-missing-lora-modal" data-role="missing-lora-modal" hidden>
          <section class="ss-missing-lora-card" role="dialog" aria-modal="true" aria-labelledby="ss-missing-lora-title">
            <header><div><span class="ss-eyebrow">SHARED STACK</span><h3 id="ss-missing-lora-title">Missing LoRAs</h3></div><button class="ss-icon-button" data-action="close-missing-loras" aria-label="Close missing LoRA popup">×</button></header>
            <p class="ss-muted">Choose LoRAs with direct Civitai or Hugging Face download links. SwarmUI handles credentials, paths, metadata, and duplicate protection.</p>
            <div class="ss-missing-lora-list" data-role="missing-lora-list"></div>
            <footer><span class="ss-muted ss-tiny" data-role="missing-lora-download-status"></span><button class="ss-button" data-action="copy-missing-loras">Copy list</button><button class="ss-button ss-button-primary" data-action="download-missing-loras">Download selected</button><button class="ss-button" data-action="close-missing-loras">Done</button></footer>
          </section>
        </div>
`; break
      case "save-preset-modal": placeholder.outerHTML = `
<div class="ss-workflow-modal" data-role="save-preset-modal" hidden>
          <section class="ss-workflow-modal-card" role="dialog" aria-modal="true" aria-labelledby="ss-save-preset-title">
            <header class="ss-workflow-modal-head">
              <div class="ss-workflow-modal-title"><span class="ss-eyebrow">SWARM PRESET</span><strong id="ss-save-preset-title">Choose what to save</strong></div>
              <button class="ss-icon-button" data-action="close-save-preset" aria-label="Close save preset popup">×</button>
            </header>
            <div class="ss-save-preset-fields">
              <div class="ss-save-preset-basics">
                <label class="ss-field"><span>Name</span><input class="ss-input" data-role="save-preset-name" maxlength="120" placeholder="Preset name" /></label>
                <label class="ss-field"><span>Description</span><input class="ss-input" data-role="save-preset-description" maxlength="500" placeholder="Optional description" /></label>
              </div>
              <div class="ss-save-preset-toolbar">
                <div class="ss-save-preset-toolbar-copy"><strong>Parameters</strong><span data-role="save-preset-selected-count" aria-live="polite">0 selected</span></div>
                <div class="ss-save-preset-bulk"><button type="button" class="ss-button" data-role="save-preset-select-all">Select all</button><button type="button" class="ss-button" data-role="save-preset-clear">Clear</button></div>
              </div>
              <div class="ss-save-param-list" data-role="save-preset-fields"></div>
              <p class="ss-save-preset-note">Only checked values are saved to SwarmUI. Seed starts unchecked so a preset won't lock every render to the same composition.</p>
            </div>
            <footer class="ss-workflow-modal-actions"><button class="ss-button" data-action="close-save-preset">Cancel</button><button class="ss-button ss-button-primary" data-action="confirm-save-preset">Save preset</button></footer>
          </section>
        </div>
`; break
      case "preset-manager-modal": placeholder.outerHTML = `
<div class="ss-workflow-modal" data-role="preset-manager-modal" hidden>
          <section class="ss-workflow-modal-card" role="dialog" aria-modal="true" aria-labelledby="ss-preset-manager-title">
            <header class="ss-workflow-modal-head">
              <div class="ss-workflow-modal-title"><span class="ss-eyebrow">SWARM PRESETS</span><strong id="ss-preset-manager-title">Manage presets</strong></div>
              <button class="ss-icon-button" data-action="close-preset-manager" aria-label="Close preset manager">×</button>
            </header>
            <div class="ss-workflow-modal-description">These are stored by SwarmUI. Deleting one removes it from this Swarm account and from Studio’s active preset stack.</div>
            <div class="ss-preset-manager-list" data-role="preset-manager-list"></div>
            <footer class="ss-workflow-modal-actions"><button class="ss-button ss-button-primary" data-action="close-preset-manager">Done</button></footer>
          </section>
        </div>
`; break
      case "move-folder-modal": placeholder.outerHTML = `
<div class="ss-workflow-modal" data-role="move-folder-modal" hidden>
          <section class="ss-workflow-modal-card" role="dialog" aria-modal="true" aria-labelledby="ss-move-folder-title">
            <header class="ss-workflow-modal-head">
              <div class="ss-workflow-modal-title"><span class="ss-eyebrow">OUTPUT LIBRARY</span><strong id="ss-move-folder-title">Move outputs</strong></div>
              <button class="ss-icon-button" data-action="close-move-folder" aria-label="Close move popup">×</button>
            </header>
            <div class="ss-workflow-modal-description" data-role="move-folder-description">Choose a destination.</div>
            <div class="ss-move-folder-list" data-role="move-folder-list"></div>
            <footer class="ss-workflow-modal-actions"><button class="ss-button" data-action="close-move-folder">Cancel</button></footer>
          </section>
        </div>
`; break
      case "new-folder-modal": placeholder.outerHTML = `
<div class="ss-workflow-modal" data-role="new-folder-modal" hidden>
          <section class="ss-workflow-modal-card ss-new-folder-card" role="dialog" aria-modal="true" aria-labelledby="ss-new-folder-title">
            <header class="ss-workflow-modal-head">
              <div class="ss-workflow-modal-title"><span class="ss-eyebrow">OUTPUT LIBRARY</span><strong id="ss-new-folder-title">Create folder</strong></div>
              <button class="ss-icon-button" data-action="close-new-folder" aria-label="Close new folder popup">×</button>
            </header>
            <label class="ss-field"><span>Name</span><input class="ss-input" data-role="new-folder-name" maxlength="80" placeholder="Folder name" /></label>
            <div class="ss-new-folder-types">
              <label><input type="radio" name="ss-new-folder-type" data-role="new-folder-type" value="unbound" checked /><span><strong>Unbound</strong><small>A simple library folder.</small></span></label>
              <label><input type="radio" name="ss-new-folder-type" data-role="new-folder-type" value="character" /><span><strong>Character folder</strong><small>Reuse prompts and a LoRA stack anywhere this character is active.</small></span></label>
            </div>
            <p class="ss-muted ss-tiny" data-role="new-folder-chat-hint">Character folders follow the active character across conversations.</p>
            <footer class="ss-workflow-modal-actions"><button class="ss-button" data-action="close-new-folder">Cancel</button><button class="ss-button ss-button-primary" data-action="confirm-new-folder">Create folder</button></footer>
          </section>
        </div>
`; break
      case "library-visual-profile": placeholder.outerHTML = `
<div class="ss-library-modal-layer" data-role="library-visual-profile" hidden>
            <section class="ss-library-visual-dialog" role="dialog" aria-modal="true" aria-labelledby="ss-library-visual-title">
              <header class="ss-library-visual-head">
                <div>
                  <strong id="ss-library-visual-title" data-role="visual-profile-title">Character visuals</strong>
                  <span class="ss-muted ss-tiny" data-role="visual-profile-subtitle">Base generation profile and named continuity looks</span>
                </div>
                <button class="ss-icon-button" data-action="close-visual-profile" aria-label="Close prompts and visuals">×</button>
              </header>
              <div class="ss-library-lookbook">
                <nav class="ss-lookbook-rail" aria-label="Character identity and looks" data-role="library-lookbook-nav" data-mode="profile">
                  <div class="ss-lookbook-rail-heading">IDENTITY LAYERS</div>
                  <button type="button" class="ss-lookbook-base" data-action="library-visual-back" aria-current="page">
                    <span class="ss-lookbook-base-symbol">${FOLDER_ICON}</span><span><strong>Base identity</strong><small>Inherited by every look</small></span>
                  </button>
                  <div class="ss-lookbook-rail-bar"><span>NAMED LOOKS</span><span class="ss-library-look-count" data-role="library-look-count">0 looks</span></div>
                  <div class="ss-library-look-grid" data-role="library-look-list"></div>
                  <button class="ss-button ss-lookbook-new" data-action="library-new-look">${PLUS_ICON}<span>New look</span></button>
                </nav>
                <div class="ss-lookbook-editor">
              <div class="ss-library-visual-body" data-role="library-visual-profile-panel">
                <section class="ss-library-visual-section">
                  <div class="ss-library-visual-section-title">
                    <div><strong>Base generation profile</strong><span class="ss-muted ss-tiny">Inherited by every named Look</span></div>
                    <label class="ss-toggle-line"><input type="checkbox" data-role="visual-enabled" checked><span data-role="visual-profile-state">Active</span></label>
                  </div>
                  <div class="ss-library-visual-prompts">
                    <label class="ss-field"><span>Positive base</span><textarea class="ss-textarea" data-role="visual-positive" placeholder="Character identity and consistent visual tags…"></textarea></label>
                    <label class="ss-field"><span>Negative base</span><textarea class="ss-textarea" data-role="visual-negative" placeholder="Things to consistently avoid…"></textarea></label>
                  </div>
                  ${this.recipeEditorMarkup("base")}
                  <div class="ss-library-visual-options">
                    <label class="ss-field"><span>Checkpoint</span><select class="ss-select" data-role="visual-checkpoint"><option value="">Use current Studio checkpoint</option></select></label>
                    <label class="ss-field"><span>Base LoRA stack</span><select class="ss-select" data-role="visual-stack"><option value="">No bound stack</option></select></label>
                  </div>
                  <div class="ss-anima-settings">
                    <label class="ss-toggle-line ss-anima-toggle"><input type="checkbox" data-role="visual-anima-reference"><span>Use reference conditioning</span></label>
                    <label class="ss-field"><span>Character reference image URL</span><input class="ss-input" data-role="visual-anima-url" placeholder="Lumiverse image URL"></label>
                    <div>
                      <div class="ss-anima-actions">
                        <a class="ss-anima-setup" href="https://github.com/ArcAnima/ComfyUI-Anima-Ref-Adapter#quick-start" target="_blank" rel="noopener noreferrer">Anima Ref node setup</a>
                        <button type="button" class="ss-button" data-action="download-anima-reference">Download Anima Ref weights</button>
                      </div>
                      <p class="ss-muted ss-tiny ss-anima-status" data-role="anima-download-status" role="status"></p>
                    </div>
                  </div>
                </section>
              </div>
              <div class="ss-library-visual-body ss-library-look-editor" data-role="library-look-editor" hidden>
                <section class="ss-library-visual-section">
                  ${this.recipeEditorMarkup("look")}
                  <div class="ss-library-look-editor-grid">
                    <label class="ss-field"><span>Look name</span><input class="ss-input" data-role="library-look-name" placeholder="Formal"></label>
                    <label class="ss-field"><span>Aliases / prose cues</span><input class="ss-input" data-role="library-look-aliases" placeholder="formalwear, gala, suit"></label>
                    <label class="ss-field"><span>Outfit prompt</span><textarea class="ss-textarea" data-role="library-look-outfit" placeholder="black tailored suit, white dress shirt…"></textarea></label>
                    <label class="ss-field"><span>Additional negative</span><textarea class="ss-textarea" data-role="library-look-negative" placeholder="casual clothes, sleepwear…"></textarea></label>
                    <label class="ss-field"><span>Optional checkpoint override</span><select class="ss-select" data-role="library-look-checkpoint"><option value="">Inherit character checkpoint</option></select></label>
                    <label class="ss-field"><span>Optional LoRA stack</span><select class="ss-select" data-role="library-look-stack"><option value="">No additional LoRAs</option></select></label>
                    <label class="ss-field ss-library-look-wide"><span>Trigger words</span><input class="ss-input" data-role="library-look-triggers" placeholder="formal outfit, tailored suit"></label>
                    <label class="ss-field"><span>Reference conditioning</span><select class="ss-select" data-role="library-look-anima-reference"><option value="inherit">Inherit character setting</option><option value="on">Use reference conditioning</option><option value="off">Turn off for this look</option></select></label>
                    <label class="ss-field"><span>Reference / init image URL</span><input class="ss-input" data-role="library-look-reference" placeholder="Lumiverse image URL"></label>
                    <label class="ss-field"><span>Thumbnail URL</span><input class="ss-input" data-role="library-look-thumbnail" placeholder="Defaults to reference"></label>
                    <label class="ss-field ss-library-look-wide"><span>Continuity notes</span><textarea class="ss-textarea" data-role="library-look-notes" placeholder="Immutable details, seasonal variations, scene constraints…"></textarea></label>
                  </div>
                </section>
              </div>
                </div>
              </div>
              <footer class="ss-library-visual-footer" data-role="library-profile-footer">
                <button class="ss-button" data-action="close-visual-profile">Cancel</button>
                <button class="ss-button ss-button-primary" data-action="save-visual-profile">Save visual binding</button>
              </footer>
              <footer class="ss-library-visual-footer" data-role="library-look-footer" hidden>
                <button class="ss-button ss-library-look-delete" data-action="library-delete-look">Delete</button>
                <button class="ss-button" data-action="library-visual-back">Back to profile</button>
                <button class="ss-button" data-action="library-set-active-look">Set active</button>
                <button class="ss-button ss-button-primary" data-action="library-save-look">Save &amp; activate look</button>
              </footer>
            </section>
          </div>
`; break
    }
  }

  private bind(): void {
    this.get<HTMLInputElement>('[data-role="skip-swarm-save"]').addEventListener('change', event => {
      this.onBehaviorChange({ ...this.behavior, skipSwarmSave: (event.currentTarget as HTMLInputElement).checked })
    })
    this.get<HTMLInputElement>('[data-role="auto-optimize"]').addEventListener("change",event=>this.onBehaviorChange({...this.behavior,autoOptimize:(event.currentTarget as HTMLInputElement).checked}))
    this.get<HTMLInputElement>('[data-role="webp-quality"]').addEventListener("change",event=>{const el=event.currentTarget as HTMLInputElement;const value=el.valueAsNumber;if(!Number.isInteger(value)||value<70||value>100){el.value=String(this.behavior.webpQuality??95);return}this.onBehaviorChange({...this.behavior,webpQuality:value})})
    this.get<HTMLSelectElement>('[data-role="connection"]').addEventListener("change", (event) => {
      const connectionId = (event.currentTarget as HTMLSelectElement).value
      if (connectionId) this.loadConnection(connectionId)
    })
    this.get<HTMLElement>('[data-role="style-editor"]').addEventListener("input", () => this.updateRecipeSummary())
    this.get<HTMLInputElement>('[data-role="lora-search"]').addEventListener("input", () => {
      if (this.loraSearchTimer) clearTimeout(this.loraSearchTimer)
      this.loraSearchTimer = setTimeout(() => { this.loraSearchTimer = null; this.renderLoras() }, 120)
    })
    const downloadUrl = this.get<HTMLInputElement>('[data-role="lora-download-url"]')
    downloadUrl.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault()
        this.startManualLoraDownload()
      }
    })
    downloadUrl.addEventListener("dragover", (event) => event.preventDefault())
    downloadUrl.addEventListener("drop", (event) => {
      event.preventDefault()
      const value = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain") || ""
      if (value.trim()) downloadUrl.value = value.trim().split(/\r?\n/)[0]
    })
    for (const details of this.root.querySelectorAll<HTMLDetailsElement>("details.ss-advanced")) {
      details.addEventListener("toggle", () => this.persistWorkspaceState())
    }
    this.get<HTMLInputElement>('[data-role="library-folder-search"]').addEventListener("input", () => {
      if (isLibraryFolderLanding(this.libraryFolderId)) this.renderLibraryFolderLanding()
    })
    this.get<HTMLInputElement>('[data-role="library-search"]').addEventListener("input", () => {
      this.libraryPage = 0
      this.renderOutputLibrary()
    })
    this.get<HTMLSelectElement>('[data-role="library-usage"]').addEventListener("change", (event) => {
      const value = (event.currentTarget as HTMLSelectElement).value
      this.libraryUsageFilter = Object.hasOwn(LIBRARY_CAST_USAGE, value) ? value as LibraryCastUsage : "all"
      this.librarySelection.clear()
      this.librarySelectionAnchorId = ""
      this.libraryPage = 0
      this.renderOutputLibrary()
    })
    this.get<HTMLInputElement>('[data-role="library-select-nonstarred"]').addEventListener("change", (event) => {
      this.librarySelectOnlyNonStarred = (event.currentTarget as HTMLInputElement).checked
      this.syncVisibleLibrarySelection()
    })
    for (const input of this.root.querySelectorAll<HTMLInputElement>('[data-role="appearance-color"]')) {
      input.addEventListener("input", () => {
        const key = input.dataset.colorKey as AppearanceColorKey
        if (!APPEARANCE_COLORS.some((color) => color.key === key)) return
        const next = cloneStudioAppearance(this.appearance)
        next.colors[key] = input.value
        // Migrated v7 Ink/Neutral profiles remain visible until Surface is edited;
        // a new swatch choice becomes the single source of truth for base fills.
        if (key === "surface") next.surfaceMode = "host"
        this.onAppearanceChange(next)
      })
    }
    this.get<HTMLInputElement>('[data-role="appearance-radius"]').addEventListener("input", (event) => {
      const next = cloneStudioAppearance(this.appearance)
      next.radius = numberValue(event.currentTarget as HTMLInputElement, 8)
      this.onAppearanceChange(next)
    })
    this.get<HTMLInputElement>('[data-role="appearance-blur"]').addEventListener("input", (event) => {
      const next = cloneStudioAppearance(this.appearance)
      next.blur = numberValue(event.currentTarget as HTMLInputElement, 12)
      this.onAppearanceChange(next)
    })
    this.get<HTMLInputElement>('[data-role="completion-toast"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        completionToast: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLInputElement>('[data-role="widget-enabled"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        widgetEnabled: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLInputElement>('[data-role="mobile-quick-create"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        mobileQuickCreate: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLInputElement>('[data-role="tag-auto-generate"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        tagAutoGenerate: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLInputElement>('[data-role="tag-prompt-injection"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        tagPromptInjection: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLSelectElement>('[data-role="history-image-markers"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        historyImageMarkers: (event.currentTarget as HTMLSelectElement).value === "strip" ? "strip" : "keep",
      })
    })
    this.get<HTMLSelectElement>('[data-role="parser-connection"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        parserConnectionId: (event.currentTarget as HTMLSelectElement).value,
      })
      this.renderParserConnections()
      this.loadParserModels()
    })
    this.get<HTMLInputElement>('[data-role="parser-model"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        parserModel: (event.currentTarget as HTMLInputElement).value.trim(),
      })
    })
    this.get<HTMLInputElement>('[data-role="strip-user-only-lora-stack"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        stripUserOnlyLoraStack: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLInputElement>('[data-role="auto-print-character-positive"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        autoPrintCharacterPositive: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLInputElement>('[data-role="delete-expression-drafts"]').addEventListener("change", event => {
      this.onBehaviorChange({ ...this.behavior, deleteExpressionDrafts: (event.currentTarget as HTMLInputElement).checked })
    })
    this.get<HTMLInputElement>('[data-role="live-inline-previews"]').addEventListener("change", (event) => {
      this.onBehaviorChange({ ...this.behavior, liveInlinePreviews: (event.currentTarget as HTMLInputElement).checked })
    })
    this.get<HTMLInputElement>('[data-role="auto-finalize-inline"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        autoFinalizeInline: (event.currentTarget as HTMLInputElement).checked,
      })
    })
    this.get<HTMLSelectElement>('[data-role="inline-finalize-recipe"]').addEventListener("change",event=>{
      this.onBehaviorChange({...this.behavior,inlineFinalizeRecipe:inlineFinalizeRecipeName((event.currentTarget as HTMLSelectElement).value)})
    })
    this.get<HTMLSelectElement>('[data-role="tag-prompt-mode"]').addEventListener("change", (event) => {
      this.onBehaviorChange({
        ...this.behavior,
        tagPromptMode: (event.currentTarget as HTMLSelectElement).value === "pov" ? "pov" : "multi",
      })
    })
    this.get<HTMLSelectElement>('[data-role="count-strength"]').addEventListener("change", event => {
      this.onBehaviorChange({ ...this.behavior, countStrength: cleanCountStrength((event.currentTarget as HTMLSelectElement).value) })
    })
    const updateRequiredImageRange = () => {
      const range = normalizeRequiredImageRange(
        this.get<HTMLInputElement>('[data-role="required-image-min"]').value,
        this.get<HTMLInputElement>('[data-role="required-image-max"]').value,
      )
      this.onBehaviorChange({
        ...this.behavior,
        requiredImageMin: range.min,
        requiredImageMax: range.max,
      })
    }
    this.get<HTMLInputElement>('[data-role="required-image-min"]').addEventListener("change", updateRequiredImageRange)
    this.get<HTMLInputElement>('[data-role="required-image-max"]').addEventListener("change", updateRequiredImageRange)
    this.get<HTMLSelectElement>('[data-role="prompt-family"]').addEventListener("change", (event) => {
      const tagPromptFamily = cleanPromptFamily((event.currentTarget as HTMLSelectElement).value)
      this.onBehaviorChange({ ...this.behavior, tagPromptFamily })
    })
    this.get<HTMLSelectElement>('[data-role="lora-sort"]').addEventListener("change", () => this.renderLoras())
    this.get<HTMLSelectElement>('[data-role="lora-filter"]').addEventListener("change", () => this.renderLoras())
    this.get<HTMLSelectElement>('[data-role="model"]').addEventListener("change", () => {
      this.updateFamilyChip()
      this.renderLoras()
      this.renderStack()
    })
    this.get<HTMLSelectElement>('[data-role="stack-preset"]').addEventListener("change", () => this.updatePresetButtons())
    this.get<HTMLSelectElement>('[data-role="mobile-stack-preset"]').addEventListener("change", (event) => {
      const presetId = (event.currentTarget as HTMLSelectElement).value
      if (presetId) this.loadStackPreset(presetId)
    })
    this.get<HTMLSelectElement>('[data-role="aspect"]').addEventListener("change", () => this.applyAspectSelection())
    this.get<HTMLInputElement>('[data-role="size-slider"]').addEventListener("input", () => this.applyAspectScale())
    this.get<HTMLInputElement>('[data-role="link-size"]').addEventListener("change", () => {
      this.updateSizeLinkControl()
      this.applyAspectSelection()
    })
    this.get<HTMLInputElement>('[data-role="seed"]').addEventListener("input", () => this.updateContextControls())
    this.get<HTMLElement>('.ss-generation-pane').addEventListener('input', () => this.updateTuneSummaries())
    this.get<HTMLElement>('.ss-generation-pane').addEventListener('change', () => this.updateTuneSummaries())
    this.get<HTMLInputElement>('[data-role="denoise"]').addEventListener("input", (event) => {
      this.get<HTMLElement>('[data-role="denoise-label"]').textContent =
        Number((event.currentTarget as HTMLInputElement).value).toFixed(2)
    })
    this.get<HTMLSelectElement>('[data-role="presets"]').addEventListener("change", (event) => {
      const select = event.currentTarget as HTMLSelectElement
      if (select.value) this.addSelectedPreset(select.value)
      select.value = ""
    })
    this.get<HTMLSelectElement>('[data-role="workflow-select"]').addEventListener("change", (event) => {
      const select = event.currentTarget as HTMLSelectElement
      if (this.workflowCatalogDeferred && select.value === "__studio_load_workflows__") {
        this.ensureWorkflowCatalog()
        this.populateWorkflowSelect()
        return
      }
      this.selectWorkflow(select.value)
    })
    this.get<HTMLSelectElement>('[data-role="workflow-select"]').addEventListener("focus", () => this.ensureWorkflowCatalog())
    const updateRequestedAspect = () => this.updatePreviewAspect(
      numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024),
      numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024),
    )
    this.get<HTMLInputElement>('[data-role="width"]').addEventListener("input", (event) => {
      this.updateLinkedCustomDimension("width", Number((event.currentTarget as HTMLInputElement).value))
      updateRequestedAspect()
      this.updateSizeReadout()
      this.updateContextControls()
    })
    this.get<HTMLInputElement>('[data-role="height"]').addEventListener("input", (event) => {
      this.updateLinkedCustomDimension("height", Number((event.currentTarget as HTMLInputElement).value))
      updateRequestedAspect()
      this.updateSizeReadout()
      this.updateContextControls()
    })
    this.get<HTMLInputElement>('[data-role="init-file"]').addEventListener("change", (event) => {
      const input = event.currentTarget as HTMLInputElement
      const file = input.files?.[0]
      input.value = ""
      if (file) void this.setInitFromBlob(file, file.name, "")
    })
    this.get<HTMLInputElement>('[data-role="stack-import-file"]').addEventListener("change", (event) => {
      const input = event.currentTarget as HTMLInputElement
      const file = input.files?.[0]
      input.value = ""
      if (file) void this.importStackFile(file)
    })

    this.root.addEventListener("change", (event) => {
      if ((event.target as HTMLElement).dataset.role === "reference-adapter") { this.syncReferenceControls(true); void this.updateManualAnimaRefs() }
      const target = event.target as HTMLElement
      const presetToggle = target.closest<HTMLInputElement>('[data-role="preset-enabled"]')
      if (presetToggle?.dataset.presetIndex) {
        const index = Number(presetToggle.dataset.presetIndex)
        if (this.state.selectedPresets[index]) {
          this.state.selectedPresets[index].enabled = presetToggle.checked
          this.updateResolvedPresetSummary()
        }
        return
      }
    })

    this.root.addEventListener("pointerdown", (event) => {
      const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-resize]")
      if (handle) this.beginResize(handle.dataset.resize || "", event)
    })
    this.root.addEventListener("dblclick", (event) => {
      const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-resize]")
      if (handle) this.resetResize(handle.dataset.resize || "")
    })

    const scheduleProfileFromControl = (event: Event) => {
      const target = event.target as HTMLElement
      if (target.closest('[data-studio-page="cast"], [data-studio-page="lore"], [data-studio-page="edit"], [data-studio-page="finalize"]')) return
      if(target.closest(".ss-tool-settings")&&!target.closest("[data-tool-job]"))return
      const role = target.dataset.role || ""
      if (
        /search|appearance|metadata-token|custom-css|library-output-check/.test(role)
        || target.closest('[data-role="config-popover"]')
      ) return
      this.scheduleStudioProfileSync()
    }
    this.root.addEventListener("input", scheduleProfileFromControl)
    this.root.addEventListener("change", scheduleProfileFromControl)

    this.root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement
      if(target.closest(".ss-tool-settings"))return
      const libraryToggle = target.closest<HTMLInputElement>('[data-role="library-output-check"]')
      if (libraryToggle?.dataset.imageId) {
        this.setLibrarySelection(
          libraryToggle.dataset.imageId,
          libraryToggle.checked,
          event.shiftKey,
        )
        this.syncVisibleLibrarySelection()
        event.stopPropagation()
        return
      }
      if (!target.closest(".ss-recipe-menu")) this.get<HTMLDetailsElement>('[data-role="recipe-menu"]').open = false
      if (!target.closest(".ss-config-wrap, .ss-settings-layer")) this.closeConfigPopover()
      if (!target.closest(".ss-history-card")) this.closeHistoryMenus()
      if (!target.closest(".ss-lora-sort-wrap")) this.closeLoraSortMenu()
      if (!target.closest(".ss-inspector-send")) this.closeInspectorSendMenu()
      const button = target.closest<HTMLElement>("[data-action]")
      if (!button) return
      const action = button.dataset.action
      if(action==="open-tool-settings"){
        const focus=button.dataset.toolFocus as ToolComponentKey|undefined
        const entry:ToolSettingsOpen={tab:(TOOL_TABS.some(([key])=>key===button.dataset.toolTab)?button.dataset.toolTab:"components") as ToolTab,scope:toolScope(button.dataset.toolScope||"shared"),focusField:focus}
        if(focus&&button.dataset.role==="resolve-component-error"){
          const role=focus==="referenceVae"?"reference-vae":focus==="referenceTextEncoder"?"reference-text-encoder":"reference-adapter-model"
          const native=focus==="referenceVae"?"vae":focus==="referenceTextEncoder"?"qwen-model":""
          let raw:Record<string,unknown>={};try{const parsed=JSON.parse(this.get<HTMLTextAreaElement>('[data-role="raw-override"]').value||"{}");raw=parsed.param_map||parsed}catch{}
          if(native&&Object.keys(raw).some(key=>key.toLowerCase()===(native==="vae"?"vae":"qwenmodel"))){entry.tab="components";entry.preferJob=true;entry.focusRaw=true}
          else if(this.get<HTMLInputElement>(`[data-role="${role}"]`).value.trim()){entry.preferJob=true}
          else if(native&&this.get<HTMLInputElement>(`[data-role="${native}"]`).value.trim()){entry.tab="components";entry.preferJob=true;entry.focusField=native==="vae"?"vae":"qwenModel"}
        }
        this.openToolSettings(entry);return
      }
      if (button.closest('.ss-recipe-menu')) this.get<HTMLDetailsElement>('[data-role="recipe-menu"]').open = false
      if (action === "use-output-seed") this.useOutputSeed()
      if (action === "lora-page-prev" || action === "lora-page-next") {
        this.loraPage += action === "lora-page-next" ? 1 : -1
        this.renderLoras()
        this.get<HTMLElement>('[data-role="lora-grid"]').scrollTop = 0
        return
      }
      if (action === "save-native-main" || action === "save-native-character") { void this.saveNativePrompts(action === "save-native-character"); return }
      if (action === "cancel-genesis-activity") { void this.cancelGenesisActivity(); return }
      if (action === "retry-background-activity") { this.retryBackgroundActivity(); return }
      if (action === "dismiss-background-ready") { if(this.backgroundActivity.dismissReady()){this.renderBackgroundActivity();this.activity?.refreshBackgroundActivity()} return }
      if (action === "style-provenance") { this.toggleStyleProvenance(button); return }
      if (action && (action.startsWith("style-") || ["save-defaults", "restore-defaults", "clear-defaults", "save-base-recipe", "save-look-recipe"].includes(action))) {
        try { this.handleRenderAction(action); if (this.mobileMedia.matches) this.get<HTMLDetailsElement>('[data-role="style-more"]').open = false }
        catch (error) { this.setRunStatus(error instanceof Error ? error.message : String(error), true) }
        return
      }
      if(action==="anima-ref-pick"){const index=Number(button.dataset.index);this.openExpressionImagePicker("reference","",this.manualAnimaRefs[index]?.id||"",image=>{this.manualAnimaRefs[index]=image;void this.updateManualAnimaRefs()});return}
      if(action==="anima-ref-clear"){this.manualAnimaRefs=[null,null];void this.updateManualAnimaRefs();return}
      if (action === "open-visual-lore") { this.openVisualLore(); return }
      if (action === "lore-provenance") { this.toggleLoreProvenance(button); return }
      if (action === "lore-return-generate") { this.setStudioView("generate"); return }
      if (action === "studio-view") {
        this.setStudioView(button.dataset.view)
        return
      }
      if (action === "settings-help") {
        const panel = this.root.querySelector<HTMLElement>(`#ss-help-${button.dataset.help}`)
        if (panel) {
          panel.ontoggle = () => button.setAttribute("aria-expanded", String(panel.matches(":popover-open")))
          if (panel.matches(":popover-open")) panel.hidePopover()
          else {
            panel.showPopover()
            const rect = button.getBoundingClientRect()
            panel.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 12))}px`
            panel.style.top = `${Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - panel.offsetHeight - 12))}px`
          }
        }
        return
      }
      if (action === "refresh-metadata") this.refreshMetadata()
      if (action === "open-update-notice") { this.closeConfigPopover();this.onOpenUpdateNotice?.();return }
      if (action === "toggle-config") this.toggleConfigPopover(button)
      if (action === "close-settings") this.closeConfigPopover()
      if (action === "settings-tab") this.setSettingsTab(button.dataset.settingsTab || "general")
      if (action === "open-inline-settings") this.setSettingsTab("generation")
      if (action === "cancel-remaining-jobs") { void this.cancelRemainingJobs(); return }
      if (action === "diagnostic-refresh") this.refreshDiagnostics()
      if (action === "diagnostic-live") {
        this.diagnosticLive = !this.diagnosticLive
        button.setAttribute("aria-pressed", String(this.diagnosticLive))
        button.textContent = this.diagnosticLive ? "Pause live view" : "Resume live view"
        this.stopDiagnosticPolling()
        if (this.diagnosticLive) this.startDiagnosticPolling()
        else this.diagnosticStatus("Live view paused. Backend capture continues; Refresh loads new events.")
      }
      if (action === "diagnostic-copy") void this.copyDiagnosticTrace()
      if (action === "diagnostic-export") this.saveDiagnosticTrace()
      if (action === "set-request-mode") {
        const requestMode = button.dataset.requestMode === "parser" ? "parser" : "inline"
        this.onBehaviorChange({ ...this.behavior, requestMode })
      }
      if (action === "copy-tag-protocol") void this.copyTagProtocol()
      if (action === "reset-tag-protocol") this.resetTagProtocol()
      if (action === "save-tag-protocol") this.saveTagProtocol()
      if (action === "set-inline-image-scale") {
        const scale = Number(button.dataset.scale)
        if (scale === 100 || scale === 75 || scale === 50) {
          this.onBehaviorChange({ ...this.behavior, inlineImageScale: scale })
        }
      }
      if (action === "save-character-base-tags") this.saveCharacterBaseTags()
      if (action === "clear-character-base-tags") this.clearCharacterBaseTags()
      if (action === "set-theme") {
        const theme = button.dataset.themeValue
        if (STUDIO_THEMES.some((item) => item.id === theme)) this.onThemeChange(theme as StudioTheme)
      }
      if (action === "reset-appearance") {
        const next = cloneStudioAppearance(this.appearance)
        next.colors = {}
        next.surfaceMode = "host" // Reset any persisted v7 Ink/Neutral preset as well.
        next.radius = null
        next.blur = 12
        this.onAppearanceChange(next)
      }
      if (action === "apply-custom-css") {
        const next = cloneStudioAppearance(this.appearance)
        next.customCss = sanitizeCustomCss(this.get<HTMLTextAreaElement>('[data-role="custom-css"]').value)
        this.get<HTMLTextAreaElement>('[data-role="custom-css"]').value = next.customCss
        this.onAppearanceChange(next)
        this.setRunStatus("Custom Studio CSS applied.")
      }
      if (action === "clear-custom-css") {
        const next = cloneStudioAppearance(this.appearance)
        next.customCss = ""
        this.get<HTMLTextAreaElement>('[data-role="custom-css"]').value = ""
        this.onAppearanceChange(next)
        this.setRunStatus("Custom Studio CSS cleared.")
      }
      if (action === "save-token") this.saveToken()
      if (action === "clear-token") this.clearToken()
      if (action === "close-studio" && (!this.editWorkspace || this.editWorkspace.canLeave())) this.modal.dismiss()
      if (action === "change-orientation") this.changeOrientation()
      if (action === "select-orientation") this.selectOrientation(button.dataset.orientation || "")
      if (action === "toggle-seed-mode") this.toggleSeedMode()
      if (action === "random-seed-mobile") this.useRandomSeed()
      if (action === "toggle-size-link") this.toggleSizeLink()
      if (action === "open-workflow-setup") this.openWorkflowSetup()
      if (action === "close-workflow-setup") this.closeWorkflowSetup()
      if (action === "use-standard-workflow") {
        this.get<HTMLSelectElement>('[data-role="workflow-select"]').value = ""
        this.selectWorkflow("")
      }
      if (action === "use-current-init" || action === "use-as-init") void this.useCurrentAsInit()
      if (action === "pick-init") this.get<HTMLInputElement>('[data-role="init-file"]').click()
      if (action === "clear-init") this.clearInitImage()
      if (action === "toggle-lora-download") this.toggleLoraDownloader()
      if (action === "start-lora-download") this.startManualLoraDownload()
      if (action === "download-anima-reference") this.startLoraDownloadBatch([{
        name: "anima_ref_adapter_v2_r64.safetensors",
        title: "Anima Reference Adapter v2",
        sourceUrl: "https://huggingface.co/ElectronGirl/anima-ref-adapter/resolve/main/anima_ref_adapter_v2_r64.safetensors",
        weight: 1, enabled: true, useTrigger: false,
      }])
      if (action === "cancel-lora-download") this.cancelLoraDownload()
      if (action === "toggle-lora-sort-menu") this.toggleLoraSortMenu()
      if (action === "select-lora-sort") this.selectLoraSort(button.dataset.sortValue || "title")
      if (action === "toggle-lora-folders") this.toggleLoraFolders()
      if (action === "select-lora-folder") this.selectLoraFolder(button.dataset.folderPath || "__all__")
      if (action === "toggle-generation") this.togglePane("generation")
      if (action === "toggle-history") this.togglePane("history")
      if (action === "toggle-loras") this.togglePane("loras")
      if (action === "toggle-fullscreen") this.toggleFullscreen()
      if (action === "mobile-tab") this.setMobileTab(button.dataset.tab || "create")
      if (action === "clear-stack") {
        this.state.stack = []
        this.renderStack()
        this.scheduleStudioProfileSync()
      }
      if (action === "save-stack") this.saveStackPreset()
      if (action === "load-stack") this.loadStackPreset()
      if (action === "delete-stack") this.deleteStackPreset()
      if (action === "export-stack") this.exportStack()
      if (action === "import-stack") this.get<HTMLInputElement>('[data-role="stack-import-file"]').click()
      if (action === "apply-lumi-stack") void this.applyLumiverseStack()
      if (action === "close-missing-loras") this.closeMissingLoras()
      if (action === "copy-missing-loras") void this.copyMissingLoras()
      if (action === "download-missing-loras") this.downloadSelectedMissingLoras()
      if (action === "close-save-preset") this.closeSavePresetModal()
      if (action === "confirm-save-preset") this.confirmSavePreset()
      if (action === "open-preset-manager") this.openPresetManager()
      if (action === "close-preset-manager") this.closePresetManager()
      if (action === "delete-swarm-preset") this.deleteSwarmPreset(button.dataset.presetTitle || "")
      if (action === "close-move-folder") this.closeMoveFolderModal()
      if (action === "move-folder-choice") this.confirmMoveFolder(button.dataset.folderId || "")
      if (action === "edit-prompt") this.openPromptEditor(button.dataset.promptRole || "")
      if (action === "generate") {
        if (this.mobileMedia.matches && this.get<HTMLElement>(".ss-shell").dataset.mobileTab !== "create") {
          this.setMobileTab("create")
          this.get<HTMLButtonElement>(".ss-mobile-generate").focus({ preventScroll: true })
        } else this.generate()
      }
      if (action === "interrupt-generation") this.interruptGeneration()
      if (action === "live-reference-link") this.openReferenceLink()
      if (action === "export-reference-snapshot") this.send("export_reference_snapshot")
      if (action === "refresh-outputs") this.refreshOutputs()
      if (action === "history-prev") this.changeHistoryPage(-1)
      if (action === "history-next") this.changeHistoryPage(1)
      if (action === "download-output") this.downloadCurrent()
      if (action === "copy-output") void this.copyCurrentUrl()
      if (action === "append-to-chat") this.appendCurrentToChat()
      if (action === "set-character-picture" || action === "set-persona-picture") void this.setAvatarPicture(action === "set-persona-picture" ? "persona" : "character")
      if (action === "send-character-gallery" || action === "bulk-send-character-gallery") void this.sendCharacterImages(action)
      if (action === "inspect-output") this.openInspector()
      if (action === "inspector-tab") this.setInspectorTab(button.dataset.inspectorTab || "overview")
      if (action === "inspector-show-prompt") this.setInspectorTab("prompt")
      if (action === "inspector-send-toggle") this.toggleInspectorSendMenu()
      if (action === "inspector-copy-prompt") void this.copyInspectorPrompt()
      if (["append-to-chat", "send-character-gallery", "set-character-picture", "set-persona-picture"].includes(action || "")) this.closeInspectorSendMenu()
      if (action === "edit-artwork" && this.state.currentImage?.id) this.openArtworkEditor(this.state.currentImage)
      if (action === "finalize-artwork" && this.state.currentImage?.id) this.openFinalize(this.state.currentImage)
      if (action === "edit-region") this.editCurrentRegion()
      if (action === "upscale-output") this.upscaleCurrentOutput()
      if (action === "close-inspector") this.closeInspector()
      if (action === "reuse-parameters") this.reuseCurrentParameters()
      if (action === "delete-output") this.deleteCurrentOutput()
      if (action === "open-output-library") this.openOutputLibrary()
      if (action === "close-output-library") this.closeOutputLibrary()
      if (action === "confirm-library-pick") void this.confirmLibraryPick()
      if (action === "create-output-folder") this.openNewFolderModal()
      if (action === "close-new-folder") this.closeNewFolderModal()
      if (action === "confirm-new-folder") this.createOutputFolder()
      if (action === "delete-output-folder") void this.deleteSelectedOutputFolder()
      if (action === "cycle-library-preview") this.cycleLibraryPreview()
      if (action === "toggle-library-search") this.toggleLibrarySearch()
      if (action === "upload-library-image") this.uploadLibraryImage()
      if (action === "toggle-library-selection") this.toggleLibrarySelectionMode()
      if (action === "save-visual-profile") this.saveVisualProfile()
      if (action === "open-visual-profile") this.openVisualProfile()
      if (action === "open-folder-expressions") this.openFolderExpressions()
      if (action === "close-visual-profile") this.closeVisualProfile()
      if (action === "library-edit-look") this.openLibraryLook(button.dataset.lookId || "")
      if (action === "library-new-look") this.openLibraryLook("")
      if (action === "library-visual-back") this.showLibraryVisualProfile()
      if (action === "library-save-look") this.saveLibraryLook()
      if (action === "library-set-active-look") this.activateLibraryLook(this.libraryLookId)
      if (action === "library-delete-look") this.deleteLibraryLook()
      if ((action === "library-back" || action === "library-expression-back") && !this.libraryPicker?.folderId) {
        this.closeVisualProfile()
        this.resetLibraryUsageFilter()
        this.libraryFolderId = isManagedExpressionFolder(this.libraryFolderId) ? LIBRARY_EXPRESSIONS_GROUP : "__landing__"
        this.libraryPage = 0
        this.librarySelectionAnchorId = ""
        this.renderOutputLibrary()
      }
      if (action === "toggle-active-visual") this.toggleActiveVisualBinding()
      if (action === "toggle-active-persona-visual") this.toggleActivePersonaVisual()
      if (action === "library-prev") this.changeLibraryPage(-1)
      if (action === "library-next") this.changeLibraryPage(1)
      if (action === "select-library-page") this.toggleLibraryPageSelection()
      if (action === "select-library-matching") this.selectMatchingExpressionOutputs()
      if (action === "bulk-move-outputs") this.bulkMoveOutputs()
      if (action === "bulk-favorite-outputs") this.bulkFavoriteOutputs()
      if (action === "bulk-delete-outputs") this.bulkDeleteOutputs()
      if (action === "toggle-current-favorite") this.toggleCurrentFavorite()
      if (action === "preset-up") this.moveSelectedPreset(Number(button.dataset.presetIndex), -1)
      if (action === "preset-down") this.moveSelectedPreset(Number(button.dataset.presetIndex), 1)
      if (action === "preset-apply") this.applySelectedPreset(Number(button.dataset.presetIndex))
      if (action === "preset-remove") this.removeSelectedPreset(Number(button.dataset.presetIndex))
      if (action === "add-swarm-preset") this.openSavePresetModal()
      if (action === "move-library-output" && button.dataset.imageId) this.openMoveFolderModal([button.dataset.imageId])
      if (action === "library-folder" && !this.libraryPicker?.folderId) {
        if (isManagedExpressionFolder(this.libraryFolderId) || isManagedExpressionFolder(button.dataset.folderId || "")) this.resetLibraryUsageFilter()
        this.libraryFolderId = button.dataset.folderId || ""
        this.libraryPage = 0
        this.librarySelectionAnchorId = ""
        this.renderOutputLibrary()
      }
      if (action === "zoom-in") this.setInspectorZoom(this.imageScale + 0.25)
      if (action === "zoom-out") this.setInspectorZoom(this.imageScale - 0.25)
      if (action === "zoom-reset") {
        this.setInspectorZoom(1)
        this.fitInspectorToSpace()
      }
    })
  }

  private castRecipeContext(): CastRecipeStudioContext {
    const connection=this.state.connection,style=this.renderStyles.find(item=>item.id===this.activeRenderStyleId)
    const stack=new Map<string,StackPresetItem>()
    for(const item of this.state.stackPresets.find(item=>item.id===style?.loraStackId)?.items||[])stack.set(normalizeModelName(item.name),item)
    for(const item of this.state.stack)stack.set(normalizeModelName(item.lora.name),{name:item.lora.name,title:item.lora.title,weight:item.weight,enabled:item.enabled,useTrigger:item.useTrigger,sourceUrl:item.lora.sourceUrl})
    const capture=connection?cleanCastRenderRecipe({connectionId:connection.id,checkpoint:this.captureStableSettings().checkpoint||connection.model,family:"auto",generation:{recipe:resolveGenerationConfig({provider:connection.default_parameters,studioDefaults:this.studioDefaults,liveProfile:this.captureStableSettings(),style}),prefix:["solo, cowboy shot, facing viewer, plain background",style?.positiveAppend].filter(Boolean).join(", "),negative:style?.negativeAppend||""},stack:[...stack.values()].map(item=>({...item,trigger:this.installedLora(item.name)?.triggerPhrase||""}))}):undefined
    return {capture,stacks:this.state.stackPresets,checkpoints:this.state.checkpoints,loras:this.state.loras,workflows:this.state.swarmWorkflows,connectionId:String(connection?.id||""),connections:this.state.connections.map(item=>({id:String(item.id),name:String(item.name||"Image connection")})),samplers:this.state.samplers,schedulers:this.state.schedulers,presets:this.state.swarmPresets,inheritedRecipe:resolveGenerationConfig({provider:connection?.default_parameters,studioDefaults:this.studioDefaults})}
  }

  private openFolderExpressions(cast?: StudioCastOpenOptions): void {
    if (this.expressionDialog?.open) return
    if (!this.connectionHydrated && this.state.connection) {
      this.setRunStatus("Renderer discovery is still loading. Open expressions when ready.", true)
      return
    }
    if (this.workflowCatalogDeferred) {
      this.ensureWorkflowCatalog()
      this.setRunStatus("Loading saved workflows. Open expressions when ready.", true)
      return
    }
    const activeConnection=this.state.connection
    const connection=cast?.recipe?.connectionId&&cast.recipe.connectionId!==activeConnection?.id?this.state.connections.find(item=>item.id===cast.recipe!.connectionId)||null:activeConnection
    const sameConnection=connection?.id===activeConnection?.id
    const folder = cast ? { id: `cast:${cast.member.id}${cast.wardrobeKey&&cast.wardrobeKey!=="default"?`:${cast.wardrobeKey}`:""}`, name: cast.wardrobeName?`${cast.member.name} · ${cast.wardrobeName}`:cast.member.name, imageIds: Object.values(cast.member.images || {}).flatMap(image => image && typeof image.id === "string" ? [image.id] : []), binding: this.state.outputFolders.find(item => item.id === cast.member.folderId)?.binding || null, updatedAt: Date.now() } as OutputFolder
      : this.state.outputFolders.find(item => item.id === this.libraryFolderId)
    if (!folder || (!cast && (!folder.binding || !connection))) return
    const look = folder.binding?.looks.find(item => item.id === folder.binding?.activeLookId)
    const recipe = cast?.recipe?resolveGenerationConfig({provider:connection?.default_parameters,studioDefaults:this.studioDefaults,job:cast.recipe.generation.recipe}):resolveGenerationConfig({ provider: connection?.default_parameters, characterBase: folder.binding || undefined, characterLook: look })
    const model = cast?.recipe?.checkpoint || recipe.checkpoint ||
      (sameConnection?this.get<HTMLSelectElement>('[data-role="model"]').value:"") || connection?.model || ""
    const mount = this.get<HTMLElement>(".ss-shell")
    this.expressionDialog = openCharacterExpressions(mount, {
      folder, model, cast,
      openToolSettings:(model,method)=>this.openToolSettings({tab:method?"reference":"expressions",scope:"expressions",connectionId:connection?.id||"",model,method}),
      family: inferModelFamily(model, sameConnection?this.state.checkpoints.find(item => normalizeModelName(item.name) === normalizeModelName(model))?.architecture || "":""),
      checkpoints: sameConnection?this.state.checkpoints:[],
      loras: sameConnection?this.state.loras:[],
      stacks: this.state.stackPresets,
      workflows: sameConnection?this.state.swarmWorkflows:[],
      inheritedRecipe: { ...EXPRESSION_DEFAULT_RECIPE, ...recipe },
      samplers: sameConnection?this.state.samplers:[],
      schedulers: sameConnection?this.state.schedulers:[],
      presets: sameConnection?this.state.swarmPresets:[],
      deleteDrafts: this.behavior.deleteExpressionDrafts,
      pickImage: (kind, initialId, choose) => this.openExpressionImagePicker(kind, cast ? "" : folder.id, initialId, choose),
      optimize:async(image,force,signal)=>{
        if(!force&&!this.behavior.autoOptimize)return {...image,optimized:false,reason:"disabled"}
        signal.throwIfAborted();const result=await this.editRequest<StudioDeliveryResult>("optimize_delivery_image",{imageId:image.id,force});signal.throwIfAborted()
        if(result.optimized)this.send("list_library_outputs")
        return result
      },
      saveLocalPNG: (png,sourceId,label,progress,signal) => this.saveEditPNG(png,sourceId,label,progress,{signal}),
      finalize: {connectionId:connection?.id||"",services:this.finalizeProcessingServices(createRequestId(),false),refresh:()=>{if(!this.disposed)this.send("list_library_outputs")},workingSource:id=>this.editRequest<{image:StudioExpressionImage;record:GenerationDetails|null}>("postproduction_source",{imageId:id,workingSource:true})},
      request: (type, data, progress, signal) => new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(signal.reason); return }
        if (!connection && /^(render_|process_|check_expression_|load_expression_enhance|load_upscale)/.test(type)) { reject(new Error("Choose a SwarmUI connection in Generate to render or finish expressions. Saved images can still be selected.")); return }
        const requestId = createRequestId()
        let timer = 0
        let stopping = false
        const cleanup = () => {
          window.clearTimeout(timer)
          this.expressionRequests.delete(requestId)
          signal?.removeEventListener("abort", stop)
        }
        const failed = (error: Error) => { cleanup(); reject(error) }
        const setDeadline = (delay: number, message: string) => {
          window.clearTimeout(timer)
          timer = window.setTimeout(() => failed(new Error(message)), delay)
        }
        const waitForResult = () => setDeadline(type.endsWith("_expression_set") || type.endsWith("_expression_bank") || type === "load_expression_enhance_options" || type === "check_expression_background_model" || type === "check_expression_upscale_model" ? 12_000 : 240_000,
          "Lumiverse did not respond. Check the Output Library before retrying.")
        const stop = () => {
          if (stopping) return
          stopping = true
          setDeadline(12_000, "Lumiverse did not confirm Stop. Check the Output Library before retrying.")
          try { this.ctx.sendToBackend({ type: "stop_folder_expression", requestId }) }
          catch { failed(new Error("Could not send Stop. The active render may still finish.")) }
        }
        this.expressionRequests.set(requestId, {
          resolve: value => { cleanup(); resolve(value) },
          reject: failed,
          progress: progress && (update => {
            if (stopping) return
            waitForResult()
            progress(update)
          }),
          stop: signal ? stop : undefined,
        })
        signal?.addEventListener("abort", stop, { once: true })
        waitForResult()
        try { this.ctx.sendToBackend({ ...data, type, requestId, folderId: folder.id, connectionId: connection?.id || "", ...(cast && { castMemberId: cast.member.id, ...(cast.wardrobeKey?{wardrobeKey:cast.wardrobeKey}:{}) }) }) }
        catch (error) { failed(error instanceof Error ? error : new Error(String(error))) }
      }),
      refresh: () => {
        this.expressionDialog = null
        if (!this.disposed && !cast) this.send("list_library_outputs")
      },
    })
  }

  private send(type: string, data: Record<string, unknown> = {}): string {
    const requestId = createRequestId()
    if (type === "preview") this.previewRequests.set(requestId, { connectionId: String(data.connectionId || ""), name: String(data.name || "") })
    if (type === "list_library_outputs") {
      this.libraryInventoryRequestId = requestId
      this.libraryInventoryPending = { outputs: [], folders: [], total: 0, started: false }
      this.libraryInventoryNotice = this.libraryLoaded ? "Refreshing inventory…" : "Loading inventory…"
      window.cancelAnimationFrame(this.libraryInventoryFrame)
      this.libraryInventoryFrame = 0
      this.updateLibraryInventoryStatus()
      if (isManagedExpressionFolder(this.libraryFolderId) && !this.get<HTMLElement>('[data-role="output-library"]').hidden) this.updateLibrarySelectionControls()
      data = { ...data, incremental: true }
    }
    this.ctx.sendToBackend({ type, requestId, ...data })
    return requestId
  }

  private openPromptEditor(role: string): void {
    if (role !== "positive" && role !== "negative") return
    const input = this.get<HTMLTextAreaElement>(`[data-role="${role}"]`)
    this.send("open_text_editor", {
      editorId: `studio-${role}`,
      title: role === "positive" ? "Swarm Studio · Positive prompt" : "Swarm Studio · Negative prompt",
      value: input.value,
      placeholder: input.placeholder,
    })
  }

  private rememberSettledTaggedJob(jobId: string): void {
    if (!jobId) return
    this.rememberSettledGenerationJob(jobId)
    this.settledTaggedJobIds.add(jobId)
    if (this.settledTaggedJobIds.size > 64) {
      const oldest = this.settledTaggedJobIds.values().next().value
      if (oldest) this.settledTaggedJobIds.delete(oldest)
    }
  }

  private rememberSettledGenerationJob(jobId: string): void {
    if (!jobId) return
    this.settledGenerationJobIds.add(jobId)
    if (this.settledGenerationJobIds.size > 64) {
      const oldest = this.settledGenerationJobIds.values().next().value
      if (oldest) this.settledGenerationJobIds.delete(oldest)
    }
  }

  private adoptTaggedJob(job: any): void {
    const jobId = String(job?.clientJobId || "")
    const taggedJobId = String(job?.id || "")
    if (
      !jobId
      || this.settledGenerationJobIds.has(jobId)
      || this.settledTaggedJobIds.has(jobId)
    ) return
    if (taggedJobId) {
      const previousAttemptId = this.activeTaggedAttempts.get(taggedJobId)
      if (previousAttemptId && previousAttemptId !== jobId) {
        this.activeTaggedJobs.delete(previousAttemptId)
        this.rememberSettledTaggedJob(previousAttemptId)
        this.taggedLivePreviews.delete(previousAttemptId)
        if (this.currentJobSource === "tagged" && this.currentJobId === previousAttemptId) this.currentJobId = ""
      }
      this.activeTaggedAttempts.set(taggedJobId, jobId)
    }
    this.activeTaggedJobs.set(jobId, job)
    if (this.generating && this.currentJobSource === "manual") return
    if (
      this.currentJobSource === "tagged"
      && this.currentJobId
      && this.activeTaggedJobs.has(this.currentJobId)
    ) return
    if (!this.generating) this.preGenerationImage = this.state.currentImage
    this.generating = true
    this.currentJobId = jobId
    this.currentJobConnectionId = ""
    this.currentJobSource = "tagged"
    this.setGenerating(true)
    const cached = this.taggedLivePreviews.get(jobId)
    this.updateGenerationProgress(cached?.step || 0, cached?.totalSteps || 0)
    if (cached?.preview) this.showLivePreview(cached.preview, cached.step, cached.totalSteps)
    this.setRunStatus("Rendering a message illustration in SwarmUI…")
  }

  private settleTaggedJob(jobId: string, taggedJobId = ""): boolean {
    const mappedJobId = taggedJobId ? String(this.activeTaggedAttempts.get(taggedJobId) || "") : ""
    const terminalJobId = jobId || mappedJobId
    if (jobId && mappedJobId && jobId !== mappedJobId) {
      this.rememberSettledTaggedJob(jobId)
      this.taggedLivePreviews.delete(jobId)
      this.activeTaggedJobs.delete(jobId)
      return false
    }
    if (terminalJobId) { this.rememberSettledTaggedJob(terminalJobId); this.taggedLivePreviews.delete(terminalJobId) }
    if (mappedJobId && mappedJobId !== terminalJobId) this.rememberSettledTaggedJob(mappedJobId)
    if (taggedJobId) this.activeTaggedAttempts.delete(taggedJobId)
    if (terminalJobId) this.activeTaggedJobs.delete(terminalJobId)
    if (mappedJobId) this.activeTaggedJobs.delete(mappedJobId)
    if (this.currentJobSource !== "tagged") return false

    const activeAttemptIds = new Set(this.activeTaggedAttempts.values())
    const terminalMatchesCurrent = Boolean(
      this.currentJobId
      && (this.currentJobId === terminalJobId || this.currentJobId === mappedJobId),
    )
    const currentTaggedAttemptIsStale = Boolean(this.currentJobId)
      && !activeAttemptIds.has(this.currentJobId)
    if (
      this.currentJobId
      && !terminalMatchesCurrent
      && !currentTaggedAttemptIsStale
      && this.activeTaggedJobs.has(this.currentJobId)
    ) return false

    const next = this.activeTaggedJobs.values().next().value
    if (next) {
      this.currentJobId = ""
      this.adoptTaggedJob(next)
      return false
    }

    this.generating = false
    this.currentJobId = ""
    this.currentJobConnectionId = ""
    this.currentJobSource = ""
    this.setGenerating(false)
    return true
  }

  private retryBackgroundActivity():void {
    const {job}=this.backgroundActivity.current()
    if(!job?.retryable||job.status!=="error"||!job.runId||this.backgroundRetryRequest)return
    this.backgroundRetryIdentity=JSON.stringify([job.kind||"background",job.groupId,job.key,job.runId])
    this.backgroundRetryError=""
    const requestId=createRequestId()
    this.backgroundRetryRequest=requestId
    this.backgroundRetryTimer=window.setTimeout(()=>{
      if(this.backgroundRetryRequest!==requestId)return
      this.backgroundRetryRequest="";this.backgroundRetryError="No retry acknowledgement. Refresh Cast before trying again.";this.renderBackgroundActivity()
      this.send("list_cast_background_jobs");this.send("list_cast_genesis_activity")
    },15000)
    this.renderBackgroundActivity()
    try{this.ctx.sendToBackend(job.kind==="genesis"?{type:"control_cast_genesis_job",requestId,id:job.runId,action:"retry"}:{type:"retry_cast_background",requestId,groupId:job.groupId,key:job.key,runId:job.runId})}
    catch(error){window.clearTimeout(this.backgroundRetryTimer);this.backgroundRetryRequest="";this.backgroundRetryError=String(error);this.renderBackgroundActivity()}
  }

  private async cancelGenesisActivity(): Promise<void> {
    const { job } = this.backgroundActivity.current()
    const button = this.get<HTMLButtonElement>('[data-action="cancel-genesis-activity"]')
    if (button.disabled || job?.kind !== "genesis" || !job.runId || job.status === "ready") return
    button.disabled = true
    button.textContent = "Cancelling…"
    try {
      await this.editRequest("control_cast_genesis_job", { id: job.runId, action: "cancel" }, undefined, undefined, 15_000)
    } catch (error) {
      this.backgroundRetryIdentity = JSON.stringify([job.kind, job.groupId, job.key, job.runId])
      this.backgroundRetryError = error instanceof Error ? error.message : String(error)
      this.renderBackgroundActivity()
    } finally {
      button.disabled = false
      button.textContent = "Cancel set"
    }
  }

  private renderBackgroundActivity(): void {
    const surface = this.get<HTMLElement>('[data-role="background-activity"]')
    const {job, label, detail, progress} = this.backgroundActivity.current()
    surface.hidden = !job
    if (!job) return
    surface.dataset.state = job.status
    const retry=this.get<HTMLButtonElement>('[data-action="retry-background-activity"]')
    this.get<HTMLButtonElement>('[data-action="cancel-genesis-activity"]').hidden = job.kind !== "genesis" || job.status === "ready" || !job.runId
    retry.hidden=job.status!=="error"||!job.retryable||!job.runId
    retry.disabled=Boolean(this.backgroundRetryRequest)
    retry.textContent=retry.disabled?"Retrying…":"Retry"
    this.get<HTMLButtonElement>('[data-action="dismiss-background-ready"]').hidden=job.status!=="ready"
    this.get<HTMLElement>('[data-role="background-label"]').textContent = label
    const caption = this.get<HTMLElement>('[data-role="background-detail"]')
    const identity=JSON.stringify([job.kind||"background",job.groupId,job.key,job.runId])
    const text=identity===this.backgroundRetryIdentity&&this.backgroundRetryError?`${detail} · ${this.backgroundRetryError}`:detail
    caption.textContent = text; caption.title = text
    const image = this.get<HTMLImageElement>('[data-role="background-preview"]')
    const source = job.imageId ? `/api/v1/images/${encodeURIComponent(job.imageId)}` : job.preview
    image.hidden = !source
    if (source && image.getAttribute("src") !== source) image.src = source
    else if (!source) image.removeAttribute("src")
    image.onerror = () => { image.hidden = true; surface.dataset.hasPreview = "false" }
    surface.dataset.hasPreview = String(!image.hidden)
    const bar = this.get<HTMLProgressElement>('[data-role="background-progress"]')
    bar.hidden = !["queued","generating"].includes(job.status)
    if (progress === null) bar.removeAttribute("value"); else bar.value = progress
  }

  onMessage(payload: any): void {
    if (this.disposed) return
    if (payload?.type === "studio_diagnostics_result" || (payload?.type === "studio_error" && this.diagnosticRequest && payload.requestId === this.diagnosticRequest)) {
      if (this.diagnosticRequest && payload.requestId === this.diagnosticRequest) {
        this.diagnosticRequest = ""
        window.clearTimeout(this.diagnosticTimeout)
        if (payload.type === "studio_error") this.diagnosticStatus("Could not read Studio's capture. Refresh to retry.")
        else this.receiveDiagnostics(payload.data)
      }
      return
    }
    if(this.stageDirectionRequest&&payload?.requestId===this.stageDirectionRequest&&(payload.type==='stage_direction_result'||payload.type==='studio_error')){
      window.clearTimeout(this.stageDirectionTimer);this.stageDirectionRequest='';this.stageDirectionBusy(false)
      if(payload.type==='studio_error'){this.stageDirectionStatus(String(payload.error||'Could not load Stage Direction.'));return}
      const data=payload.data,active=this.ctx.getActiveChat?.()?.chatId;if(active&&data?.chatId!==active){this.stageDirectionData=null;this.renderStageDirection();this.stageDirectionStatus('The active chat changed. Reload to edit its settings.');return}
      this.stageDirectionData={chatId:String(data.chatId||''),groupId:String(data.groupId||''),groupName:String(data.groupName||''),global:cleanStageDirection(data.global),cast:data.cast?cleanStageDirection(data.cast):null,chat:data.chat?cleanStageDirection(data.chat):null}
      this.renderStageDirection();this.stageDirectionStatus('Settings loaded. Changes apply on the next generation.');return
    }
    if(this.backgroundRetryRequest&&payload?.requestId===this.backgroundRetryRequest&&["cast_result","studio_error"].includes(payload.type)){
      window.clearTimeout(this.backgroundRetryTimer);this.backgroundRetryRequest=""
      this.backgroundRetryError=payload.type==="studio_error"?String(payload.error||"Retry failed."):""
      this.renderBackgroundActivity();return
    }
    if (this.backgroundActivity.accept(payload)) { this.renderBackgroundActivity(); return }
    this.chatVisualsWorkspace?.onMessage(payload)
    if (this.visualLore?.onMessage(payload)) return
    if (payload?.type === "visual_lore_result" || (payload?.type === "studio_error" && ["get_visual_lore", "save_visual_lore"].includes(payload.operation))) return
    if (this.referenceLinkRequests.has(String(payload?.requestId || ""))) {
      this.referenceLinkRequests.delete(payload.requestId)
      const linkDialog = this.referenceLinkDialog
      if (linkDialog && linkDialog.dataset.pairingRequest === payload.requestId) {
        const submit = linkDialog.querySelector<HTMLButtonElement>('button[type="submit"]')
        if (submit) submit.disabled = false
        if (payload.type === "reference_link_result" && payload.data?.paired && !payload.data?.error) {
          const field = linkDialog.querySelector<HTMLTextAreaElement>("[data-reference-code]")
          if (field) field.value = ""
        }
        delete linkDialog.dataset.pairingRequest
      }
      const status = this.referenceLinkDialog?.querySelector<HTMLElement>('[role="status"]')
      if (status) {
        const data = payload.data || {}
        status.textContent = payload.type === "studio_error" ? String(payload.error || "Connection request failed.")
          : data.error ? String(data.error) : data.busy ? "Publishing fresh references and checking retained copies…"
          : data.paired ? `Paired with ${String(data.receiver || "")}. ${data.sentAt ? `Published ${data.claimCount ?? "unknown"} asset claims at ${new Date(data.sentAt).toLocaleTimeString()}` : "Waiting for first update."}` : "Not connected. Create a pairing code in standalone Studio."
      }
      return
    }
    const expressionRequest = this.expressionRequests.get(String(payload?.requestId || ""))
    if (expressionRequest) {
      if (payload.type === "folder_expression_progress") {
        expressionRequest.progress?.(payload.data)
        return
      }
      if (payload.type === "folder_expression_stopped") expressionRequest.reject(new DOMException("Expression stopped.", "AbortError"))
      else if (payload.type === "studio_error") expressionRequest.reject(new Error(String(payload.error || "Expression request failed.")))
      else expressionRequest.resolve(payload.data)
      return
    }
    const data = payload?.data || {}
    // A concurrent mutation can invalidate a listing snapshot. Supersede it
    // instead of letting a late terminal page resurrect removed references.
    if (this.libraryInventoryPending && ["output_folders_result", "output_favorites_result", "output_deleted", "outputs_bulk_deleted", "character_visual_canon_result", "generation_result", "tagged_generation_result", "upscale_output_result", "inline_finalize_completed"].includes(payload?.type)) {
      this.send("list_library_outputs")
    }
    switch (payload?.type) {
      case "render_settings_result":
        this.studioDefaults = sanitizeStudioDefaults(data?.defaults)
        this.renderStyles = sanitizeRenderStyles(data?.styles)
        if (this.activeRenderStyleId && !this.renderStyles.some(item => item.id === this.activeRenderStyleId)) { this.activeRenderStyleId = ""; this.scheduleStudioProfileSync() }
        this.renderStyleOptions()
        this.setRunStatus("Render settings saved.")
        break
      case "bootstrap_result":
        if (payload.requestId !== this.bootstrapRequestId) break
        this.studioDefaults = sanitizeStudioDefaults(data?.renderSettings?.defaults)
        this.renderStyles = sanitizeRenderStyles(data?.renderSettings?.styles)
        if (typeof data.activeRenderStyleId === "string") this.activeRenderStyleId = data.activeRenderStyleId
        this.state.connections = Array.isArray(data.connections) ? data.connections : []
        this.state.parserConnections = Array.isArray(data.parserConnections) ? data.parserConnections : []
        this.acceptOutputPage(data)
        this.state.stackPresets = Array.isArray(data.stackPresets) ? data.stackPresets : []
        if (!this.libraryLoaded && !this.libraryInventoryPending?.started) this.state.outputFolders = Array.isArray(data.outputFolders) ? data.outputFolders : []
        this.state.activeChat = data.activeChat || null
        this.state.permissions = data.permissions || {}
        this.state.chatVisuals = data.chatVisuals || null
        this.acceptCharacterBaseTags(data.characterBaseTags)
        this.renderPermissions()
        this.renderParserConnections()
        this.loadParserModels()
        this.populateConnections()
        this.tryOpenInlineInpaint()
        this.renderOutputs()
        this.renderStackPresets()
        if (this.renderStyles.some(item=>item.id===this.activeRenderStyleId)) {
          this.get<HTMLSelectElement>('[data-role="render-style"]').value=this.activeRenderStyleId
          this.editRenderStyle()
        }
        this.hydrateActiveVisualStack()
        this.updateActiveVisualPill()
        this.updateActivePersonaVisualPill()
        this.syncFavoriteControls()
        if (!this.get<HTMLElement>('[data-role="output-library"]').hidden && this.libraryLoaded) this.updateLibrarySelectionControls()
        break
      case "parser_models_result":
        if (payload.requestId !== this.parserModelRequestId) break
        if (String(data.connectionId || "") !== this.selectedParserConnectionId()) break
        this.state.parserModels = Array.isArray(data.models)
          ? data.models
              .map((model: any) => ({
                id: String(model?.id || "").trim(),
                label: String(model?.label || model?.id || "").trim(),
              }))
              .filter((model: { id: string; label: string }) => model.id)
          : []
        this.renderParserModels()
        break
      case "chat_visuals_result":
        this.state.chatVisuals = data as ChatVisualsState
        this.state.outputFolders = data.characterFolder
          ? [
              ...this.state.outputFolders.filter((folder) => folder.id !== data.characterFolder.id),
              data.characterFolder,
            ]
          : this.state.outputFolders
        this.state.stackPresets = Array.isArray(data.stackPresets) ? data.stackPresets : this.state.stackPresets
        this.renderStackPresets()
        this.hydratedVisualCharacterId = ""
        this.hydrateActiveVisualStack(true)
        this.updateActiveVisualPill()
        this.updateActivePersonaVisualPill()
        this.updateTriggerSummary()
        this.updateAppendControls()
        break
      case "character_base_tags_result":
        this.acceptCharacterBaseTags(data)
        this.setRunStatus(
          this.state.characterBaseTags.source === "studio"
            ? `Saved base tags for ${this.state.characterBaseTags.characterName || "this character"}.`
            : this.state.characterBaseTags.source === "lumiverse"
              ? "Studio tags cleared; using Lumiverse's native base tags as a fallback."
              : "Character base tags cleared.",
        )
        break
      case "connection_result":
        if (payload.requestId !== this.connectionRequestId) return
        this.acceptConnectionData(data)
        this.connectionHydrated = true
        this.updateAppendControls()
        if (this.studioView !== "generate") this.ensureWorkflowCatalog()
        const expressionButton = this.root.querySelector<HTMLButtonElement>('[data-role="library-expression-button"]')
        if (expressionButton) expressionButton.disabled = !this.state.permissions.imageGen || !this.state.permissions.images || !this.libraryLoaded
        const visualButton = this.root.querySelector<HTMLButtonElement>('[data-role="library-visual-button"]')
        if (visualButton) visualButton.disabled = !this.libraryLoaded
        this.send("get_lora_download_status")
        this.applyPendingTaggedPrompt()
        this.setRunStatus(data.metadataError ? "Ready — LoRA metadata needs attention." : data.cachedCatalog ? "Ready · Recent renderer catalog (refresh metadata for changes)." : "Ready.")
        this.scheduleStudioProfileSync()
        this.tryOpenToolkitUpscale()
        this.tryOpenInlineInpaint()
        const action = this.pendingConnectionAction
        this.pendingConnectionAction = null
        action?.()
        break
      case "inline_edit_source_result": {
        const pending = this.inlineInpaint
        if (!pending || payload.requestId !== pending.requestId) break
        if (data.id !== pending.target.imageId || !(data.src || data.url)) {
          this.failInlineEditSource("The inline illustration changed or its source is unavailable. Reopen its image actions.")
          break
        }
        pending.image = data as CurrentImage
        this.tryOpenInlineInpaint()
        break
      }
      case "connection_workflows_result":
        if (payload.requestId !== this.workflowCatalogRequestId || data.connectionId !== this.state.connection?.id) break
        this.workflowCatalogRequestId = ""
        this.workflowCatalogDeferred = false
        this.state.swarmWorkflows = Array.isArray(data.workflows) ? data.workflows : []
        this.state.workflowError = ""
        this.populateWorkflowSelect()
        this.resumeCatalogWorkflow()
        break
      case "metadata_result":
        this.state.loras = Array.isArray(data.loras) ? data.loras : []
        this.state.stack = this.state.stack.map((item) => ({
          ...item,
          lora: this.installedLora(item.lora.name) || item.lora,
        }))
        this.missingLoras = this.missingLoras.filter((item) => !this.installedLora(item.name))
        this.state.checkpoints = Array.isArray(data.checkpoints) ? data.checkpoints : this.state.checkpoints
        this.acceptSwarmOptions(data.swarmOptions)
        this.showMetadataError(data.metadataError || "")
        this.updateFamilyChip()
        this.renderLoras()
        this.renderStack()
        if (this.root.querySelector<HTMLElement>('[data-role="missing-lora-modal"]')?.hidden === false) {
          if (this.missingLoras.length) this.showMissingLoras()
          else this.closeMissingLoras()
        }
        this.setRunStatus(`Metadata refreshed: ${this.state.loras.length} LoRAs.`)
        this.setConnectionStatus("ready")
        break
      case "lora_download_status": {
        const jobId = String(data.id || "")
        if (!jobId) break
        const status = String(data.status || "")
        const active = data.active === true
        const progress = Number.isFinite(Number(data.overallProgress)) ? Number(data.overallProgress) : 0
        const error = String(data.error || "")
        const message = [String(data.message || ""), error].filter(Boolean).join(" ")
        this.loraDownloadJobId = jobId
        this.loraDownloadActive = active
        if (active) this.toggleLoraDownloader(true, false)
        this.setLoraDownloadStatus(message, status === "failed", progress)
        if (status === "complete" && this.handledLoraDownloadJobId !== jobId) {
          this.get<HTMLInputElement>('[data-role="lora-download-url"]').value = ""
          this.get<HTMLInputElement>('[data-role="lora-download-name"]').value = ""
          if (this.state.connection?.id === String(data.connectionId || "")) {
            this.handledLoraDownloadJobId = jobId
            this.send("refresh_metadata", { connectionId: this.state.connection.id })
          }
        }
        break
      }
        break
      case "preview_result": {
        const request = this.previewRequests.get(payload.requestId)
        this.previewRequests.delete(payload.requestId)
        if (request && request.connectionId === this.state.connection?.id && request?.name === payload.name && payload.dataUrl) {
          this.previewCache.set(payload.name, payload.dataUrl)
          this.updatePreviewImages(payload.name, payload.dataUrl)
        }
        break
      }
      case "text_editor_result": {
        const editorId = String(data.editorId || "")
        if (!editorId.startsWith("studio-") || data.cancelled === true) break
        const role = editorId.slice(7)
        if (role !== "positive" && role !== "negative") break
        this.get<HTMLTextAreaElement>(`[data-role="${role}"]`).value = String(data.text || "")
        this.activity?.captureDraft(this.exportDraft())
        break
      }
      case "reference_snapshot_result": {
        void verifyStudioReferenceCopies(data, this.referenceCopyAbort.signal).then(snapshot => { if (!this.disposed) downloadJson(snapshot, "lumiswarm-reference-snapshot.json") }).catch(() => this.setRunStatus("Copy verification could not finish.", true))
        this.setRunStatus("Exported read-only references. Host-wide coverage is incomplete; Vacuum stays in preview mode.")
        break
      }
      case "swarm_output_download": {
        const dataUrl = String(data.dataUrl || "")
        if (!dataUrl.startsWith("data:image/")) {
          this.setRunStatus("SwarmUI did not return a downloadable image.", true)
          break
        }
        const anchor = document.createElement("a")
        anchor.href = dataUrl
        anchor.download = String(data.filename || `swarm-output-${Date.now()}.png`)
          .replace(/[^a-z0-9_.-]+/gi, "-")
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        this.setRunStatus("Downloaded the original SwarmUI output with embedded metadata.")
        break
      }
      case "output_metadata_result": {
        if (payload.requestId !== this.outputMetadataRequestId) break
        this.outputMetadataRequestId = ""
        const image = this.state.currentImage
        if (!image || String(image.id || "") !== String(data.imageId || "")) {
          this.pendingMetadataAction = ""
          break
        }
        image.details = data.details as GenerationDetails
        const action = this.pendingMetadataAction
        this.pendingMetadataAction = ""
        if (!this.get<HTMLElement>('[data-role="inspector"]').hidden) this.openInspector()
        if (action === "reuse") this.reuseCurrentParameters()
        if (action === "init") void this.useCurrentAsInit()
        break
      }
      case "swarm_workflow_result":
        if (payload.requestId !== this.workflowRequestId) break
        this.workflowRequestId = ""
        this.state.selectedWorkflow = data as SwarmWorkflowDetails
        this.initializeWorkflowValues(this.state.selectedWorkflow)
        if (this.pendingWorkflowRestore?.name === this.state.selectedWorkflow.name) {
          for (const [key, value] of Object.entries(this.pendingWorkflowRestore.values)) {
            this.workflowValues.set(key, value)
          }
          this.workflowEnabled.clear()
          for (const key of this.pendingWorkflowRestore.enabled) this.workflowEnabled.add(key)
          this.workflowImageValues.clear()
          for (const [key, value] of Object.entries(this.pendingWorkflowRestore.images)) {
            this.workflowImageValues.set(key, value)
          }
        }
        this.pendingWorkflowRestore = null
        this.renderWorkflowControls()
        if (this.workflowOpenOnLoad) this.openWorkflowSetup()
        this.workflowOpenOnLoad = true
        this.setRunStatus(`Loaded workflow “${this.state.selectedWorkflow.name}”.`)
        this.scheduleStudioProfileSync()
        break
      case "tagged_image_jobs_result": {
        const jobs = Array.isArray(data) ? data : []
        this.activeTaggedJobs.clear()
        this.activeTaggedAttempts.clear()
        for (const job of jobs) {
          const jobId = String(job?.clientJobId || "")
          const taggedJobId = String(job?.id || "")
          if (!jobId) continue
          if (job?.status === "queued" || job?.status === "generating") {
            if (
              !this.settledGenerationJobIds.has(jobId)
              && !this.settledTaggedJobIds.has(jobId)
            ) {
              this.activeTaggedJobs.set(jobId, job)
              if (taggedJobId) this.activeTaggedAttempts.set(taggedJobId, jobId)
            }
          } else if (job?.status === "ready" || job?.status === "failed" || job?.status === "cancelled") {
            this.rememberSettledTaggedJob(jobId)
          }
        }
        if (
          this.currentJobSource === "tagged"
          && this.currentJobId
          && !this.activeTaggedJobs.has(this.currentJobId)
        ) {
          this.settleTaggedJob(this.currentJobId)
        } else {
          const active = this.activeTaggedJobs.values().next().value
          if (active) this.adoptTaggedJob(active)
        }
        break
      }
      case "tagged_image_job": {
        const jobId = String(data.clientJobId || "")
        const taggedJobId = String(data.id || "")
        if ((data.status === "queued" || data.status === "generating") && jobId) {
          this.adoptTaggedJob(data)
        } else if (data.status === "ready" && !(data.inserted && data.error)) {
          this.settleTaggedJob(jobId, taggedJobId)
        } else if (data.status === "failed" || data.status === "cancelled" || (data.status === "ready" && data.inserted && data.error)) {
          const wasCurrent = this.currentJobSource === "tagged" && jobId === this.currentJobId
          const idle = this.settleTaggedJob(jobId, taggedJobId)
          if (wasCurrent && idle) {
            if (this.preGenerationImage) this.setCurrentImage(this.preGenerationImage)
            this.preGenerationImage = null
            this.setRunStatus(String(data.error || "Message illustration stopped."), data.status !== "cancelled")
          }
        }
        break
      }
      case "generation_started": {
        const jobId = String(payload.clientJobId || "")
        if (jobId && this.settledGenerationJobIds.has(jobId)) break
        if (!this.currentJobId || payload.clientJobId === this.currentJobId) {
          const source = (
            this.currentJobSource === "tagged"
            || this.activeTaggedJobs.has(jobId)
            || [...this.activeTaggedAttempts.values()].includes(jobId)
          ) ? "tagged" : "manual"
          this.generating = true
          this.currentJobId = jobId || this.currentJobId
          this.currentJobConnectionId = String(data.connectionId || this.currentJobConnectionId)
          this.currentJobSource = source
          this.setGenerating(true)
        }
        break
      }
      case "token_saved":
      case "token_cleared":
        this.acceptConnectionData(data)
        this.get<HTMLInputElement>('[data-role="metadata-token"]').value = ""
        this.setRunStatus(payload.type === "token_saved" ? "Metadata token saved and library refreshed." : "Metadata token cleared.")
        break
      case "upscale_options_result": {
        if (payload.requestId !== this.upscaleOptionsRequestId) break
        this.upscaleOptionsRequestId = ""
        this.upscaleSession?.updateOptions(data)
        break
      }
      case "upscale_workflow_result": {
        if (payload.requestId !== this.upscaleWorkflowRequestId) break
        this.upscaleWorkflowRequestId = ""
        this.upscaleSession?.updateWorkflow(data)
        break
      }
      case "upscale_output_result": {
        if (payload.requestId !== this.upscaleRequestId) break
        this.upscaleRequestId = ""
        this.acceptOutputPage(data)
        if (Array.isArray(data.outputFolders)) this.state.outputFolders = data.outputFolders
        const editAccept=this.editUpscaleAccept;this.editUpscaleAccept=null
        if(editAccept){void editAccept({id:data.id,url:data.url,src:data.url,label:"Enhanced artwork",details:data.record}).catch(error=>this.setRunStatus(String(error),true))}
        else if (this.state.currentImage?.id === data.sourceId) {
          this.setCurrentImage({ id: data.id, url: data.url, src: data.preview || data.url, label: data.record?.workflow || "Enhanced output", details: data.record })
          if (!this.get<HTMLElement>('[data-role="inspector"]').hidden) this.openInspector()
        }
        this.upscaleSession?.close()
        this.renderOutputs()
        this.updateAppendControls()
        this.setRunStatus("Enhanced output saved to the Output Library.")
        break
      }
      case "generation_result":
        if (payload.clientJobId && this.settledGenerationJobIds.has(String(payload.clientJobId))) break
        this.rememberSettledGenerationJob(String(payload.clientJobId || this.currentJobId))
        this.generating = false
        this.currentJobId = ""
        this.currentJobConnectionId = ""
        this.currentJobSource = ""
        this.setGenerating(false)
        this.acceptOutputPage(data)
        if (Array.isArray(data.outputFolders)) this.state.outputFolders = data.outputFolders
        if (this.inpaintJobId && payload.clientJobId === this.inpaintJobId) {
          this.inpaintJobId = ""
          const variant = String(data.result?.imageDataUrl || data.result?.imageUrl || data.record?.imageUrl || "")
          const variantId = String(data.result?.imageId || data.record?.imageId || "")
          this.inpaintSession?.finish(variant ? "Variant saved to the Output Library." : "The render did not return an image preview.", variant, variantId)
        } else if (data.result?.imageDataUrl || data.result?.imageUrl) {
          this.setCurrentImage({
            id: data.result.imageId || data.record?.imageId,
            src: data.result.imageDataUrl || data.result.imageUrl,
            url: data.result.imageUrl || data.result.imageDataUrl,
            label: `${data.result.model || "SwarmUI"} · just generated`,
            details: data.record || this.pendingGeneration,
          })
        }
        this.pendingGeneration = null
        this.preGenerationImage = null
        this.renderOutputs()
        this.updateActiveVisualPill()
        this.setRunStatus("Generation complete. Output saved to Lumiverse.")
        break
      case "tagged_generation_result": {
        const taggedJobId = String(data?.taggedJob?.clientJobId || "")
        const idle = this.settleTaggedJob(taggedJobId, String(data?.taggedJob?.id || ""))
        if (idle) this.preGenerationImage = null
        // Optional library refresh may be absent; preserve existing outputs.
        if (Array.isArray(data.outputs)) this.acceptOutputPage(data)
        if (Array.isArray(data.outputFolders)) this.state.outputFolders = data.outputFolders
        const imageSrc = String(data.result?.imageDataUrl || data.result?.imageUrl || data.record?.imageUrl || "")
        if (imageSrc && !this.generating) {
          this.setCurrentImage({
            id: data.result?.imageId || data.record?.imageId,
            src: imageSrc,
            url: data.result?.imageUrl || data.record?.imageUrl || imageSrc,
            label: `${data.result?.model || data.record?.model || "SwarmUI"} · message illustration`,
            details: data.record || null,
          })
        }
        this.renderOutputs()
        this.updateActiveVisualPill()
        this.setRunStatus(idle || this.currentJobSource !== "tagged"
          ? "Message illustration complete. Output synced to Studio."
          : "Message illustration complete. Rendering the remaining queued image…")
        break
      }
      case "generation_progress": {
        if (this.settledGenerationJobIds.has(String(payload.clientJobId || ""))) break
        const progress = this.activeTaggedJobs.has(String(payload.clientJobId || ""))
          ? this.taggedLivePreviews.accept(String(payload.clientJobId), data) : data
        if (!this.currentJobId || payload.clientJobId !== this.currentJobId) break
        const step = Number.isFinite(progress.step) ? Number(progress.step) : 0
        const totalSteps = Number.isFinite(progress.totalSteps) ? Number(progress.totalSteps) : 0
        if (this.inpaintJobId && payload.clientJobId === this.inpaintJobId) {
          this.inpaintSession?.progress(totalSteps > 0 ? `Rendering · ${step} / ${totalSteps}` : "Rendering in SwarmUI…", typeof data.preview === "string" ? data.preview : undefined)
        } else if (typeof progress.preview === "string" && progress.preview) {
          this.showLivePreview(progress.preview, step, totalSteps)
        }
        const phase = typeof progress.phase === "string" ? progress.phase : ""
        this.updateGenerationProgress(step, totalSteps, phase)
        this.setRunStatus(phase || "Rendering in SwarmUI…")
        break
      }
      case "generation_interrupt_requested":
        if (payload.clientJobId === this.currentJobId) {
          if (data.alreadySaved === true) { this.settleTaggedJob(String(payload.clientJobId || "")); break }
          if (data.waitingStopped === true || data.interrupted === false) {
            this.onMessage({ type: "generation_interrupted", clientJobId: payload.clientJobId })
            this.setRunStatus("Stopped waiting. SwarmUI cancellation is not confirmed; your previous output is safe.")
          } else this.setRunStatus("Interrupt requested — stopping SwarmUI…")
        }
        break
      case "generation_interrupted":
        if (!payload.clientJobId || payload.clientJobId === this.currentJobId) {
          if (this.inpaintJobId && (!payload.clientJobId || payload.clientJobId === this.inpaintJobId)) {
            this.inpaintJobId = ""
            this.inpaintSession?.finish("Render stopped. Your mask is still available.")
          }
          this.rememberSettledGenerationJob(String(payload.clientJobId || this.currentJobId))
          this.generating = false
          this.currentJobId = ""
          this.currentJobConnectionId = ""
          this.currentJobSource = ""
          this.pendingGeneration = null
          this.setGenerating(false)
          if (this.preGenerationImage) this.setCurrentImage(this.preGenerationImage)
          else this.clearCurrentImage()
          this.preGenerationImage = null
          this.setRunStatus("Generation wait stopped. Previous output kept; SwarmUI stop is not confirmed.")
        }
        break
      case "swarm_preset_added":
        this.acceptSwarmOptions(data.swarmOptions)
        this.addSelectedPreset(String(data.title || ""))
        this.setRunStatus(`Saved and selected Swarm preset “${data.title}”.`)
        break
      case "swarm_preset_deleted": {
        const title = String(data.title || "")
        this.state.selectedPresets = this.state.selectedPresets.filter((preset) => preset.title !== title)
        this.acceptSwarmOptions(data.swarmOptions)
        this.renderPresetManager()
        this.setRunStatus(`Deleted Swarm preset “${title}”.`)
        break
      }
      case "outputs_result":
        this.acceptOutputPage(data)
        this.renderOutputs()
        this.setRunStatus(`History refreshed: ${this.state.outputTotal} outputs.`)
        break
      case "character_visual_canon_result": {
        const folder = data.folder as OutputFolder | null
        if (folder?.id) {
          this.state.outputFolders = [
            folder,
            ...this.state.outputFolders.filter((candidate) => candidate.id !== folder.id),
          ]
          if (this.libraryVisualMode === "look") this.libraryLookId = String(data.activeLookId || folder.binding?.activeLookId || "")
          this.renderOutputLibrary()
          if (this.root.querySelector<HTMLElement>('[data-role="library-visual-profile"]')?.hidden === false) this.renderVisualProfile()
          this.updateActiveVisualPill()
          this.setRunStatus("Character look updated.")
        }
        break
      }
      case "library_outputs_page": {
        const pending = this.libraryInventoryPending
        if (!pending || payload.requestId !== this.libraryInventoryRequestId) break
        if (!Array.isArray(data.outputs) || data.offset !== pending.outputs.length || (!pending.started && !Array.isArray(data.folders))) {
          this.failLibraryInventory("Inventory pages were incomplete or out of order. Reopen Library to retry.")
          break
        }
        if (!pending.started) pending.folders = data.folders
        pending.outputs.push(...data.outputs)
        pending.total = Math.max(pending.total, Number(data.total) || 0, pending.outputs.length)
        const first = !pending.started
        pending.started = true
        this.libraryInventoryNotice = `${this.libraryLoaded ? "Refreshing" : "Loading"} inventory · ${pending.outputs.length}/${pending.total} loaded${this.libraryLoaded ? " · showing previous results" : " · partial results"}`
        this.updateLibraryInventoryStatus()
        // Warm opens keep the previous complete snapshot. A cold open can show
        // the first page immediately; subsequent paints are coalesced per frame.
        if (!this.libraryLoaded) {
          this.state.libraryOutputs = pending.outputs.slice()
          this.state.outputFolders = pending.folders
          if (first) this.renderOutputLibrary()
          else if (!this.libraryInventoryFrame) this.libraryInventoryFrame = window.requestAnimationFrame(() => {
            this.libraryInventoryFrame = 0
            this.renderOutputLibrary()
          })
        }
        break
      }
      case "library_outputs_result": {
        if (payload.requestId && payload.requestId !== this.libraryInventoryRequestId) break
        const pending = this.libraryInventoryPending
        if (data.incremental === true && (!pending?.started || data.received !== pending.outputs.length)) {
          this.failLibraryInventory("Inventory transfer was incomplete. Reopen Library to retry.")
          break
        }
        window.cancelAnimationFrame(this.libraryInventoryFrame)
        this.libraryInventoryFrame = 0
        this.state.libraryOutputs = data.incremental === true ? pending!.outputs : Array.isArray(data.outputs) ? data.outputs : []
        this.state.outputFolders = Array.isArray(data.folders) ? data.folders : this.state.outputFolders
        this.libraryLoaded = true
        this.libraryInventoryPending = null
        const total = Number(data.total) || this.state.libraryOutputs.length
        this.libraryInventoryNotice = total > this.state.libraryOutputs.length ? `Inventory limited · ${this.state.libraryOutputs.length}/${total} loaded` : ""
        this.updateLibraryInventoryStatus()
        const available = new Set(this.state.libraryOutputs.map((output) => String(output.id)))
        for (const imageId of this.librarySelection) {
          if (!available.has(imageId)) this.librarySelection.delete(imageId)
        }
        this.updateActiveVisualPill()
        this.renderOutputLibrary()
        break
      }
      case "cast_library_changed":
        if (!this.get<HTMLElement>('[data-role="output-library"]').hidden && isManagedExpressionFolder(this.libraryFolderId)) this.send("list_library_outputs")
        break
      case "cast_background_assets_changed":
        this.send("list_library_outputs")
        break
      case "output_folders_result":
        this.state.outputFolders = Array.isArray(data) ? data : []
        this.renderStyleOptions()
        if (this.pendingCreatedFolder) {
          const pending = this.pendingCreatedFolder
          const created = pending.bindingType === "character"
            ? this.activeVisualFolder()
            : this.state.outputFolders.find((folder) => folder.name.toLowerCase() === pending.name.toLowerCase())
          if (created) this.libraryFolderId = created.id
          this.pendingCreatedFolder = null
        }
        this.librarySelection.clear()
        this.librarySelectionMode = false
        this.renderOutputLibrary()
        this.updateActiveVisualPill()
        this.syncFavoriteControls()
        this.setRunStatus("Output folders updated.")
        break
      case "output_favorites_result": {
        this.state.outputFolders = Array.isArray(data.folders) ? data.folders : this.state.outputFolders
        const imageIds = Array.isArray(data.imageIds) ? data.imageIds.map(String) : []
        imageIds.forEach((imageId: string) => this.librarySelection.delete(imageId))
        if (!this.librarySelection.size) this.librarySelectionAnchorId = ""
        this.renderOutputLibrary()
        this.renderOutputs()
        this.syncFavoriteControls()
        this.setRunStatus(
          data.favorite
            ? `Added ${imageIds.length} output${imageIds.length === 1 ? "" : "s"} to Favorites.`
            : `Removed ${imageIds.length} output${imageIds.length === 1 ? "" : "s"} from Favorites.`,
        )
        break
      }
      case "output_appended_to_chat":
        this.setRunStatus(`Appended “${data.label || "output"}” to the active Lumiverse chat.`)
        break
      case "inline_finalize_completed": {
        const deleted = new Set<string>(Array.isArray(data.deletedIds) ? data.deletedIds.map(String) : [])
        this.state.outputs = this.state.outputs.filter(output => !deleted.has(String(output.id)))
        this.state.libraryOutputs = this.state.libraryOutputs.filter(output => !deleted.has(String(output.id)))
        for (const id of deleted) this.librarySelection.delete(id)
        if (deleted.has(this.librarySelectionAnchorId)) this.librarySelectionAnchorId = ""
        if (this.preGenerationImage?.id && deleted.has(this.preGenerationImage.id) && data.finalId && data.finalUrl) this.preGenerationImage = { id: String(data.finalId), src: String(data.finalUrl), url: String(data.finalUrl), label: "Finalized illustration", details: data.record || null }
        if (this.state.currentImage?.id && deleted.has(this.state.currentImage.id) && !this.generating && data.finalId && data.finalUrl) {
          this.setCurrentImage({ id: String(data.finalId), src: String(data.finalUrl), url: String(data.finalUrl), label: "Finalized illustration", details: data.record || null })
        }
        this.renderOutputs()
        this.renderOutputLibrary()
        this.refreshOutputs()
        if (!this.get<HTMLElement>('[data-role="output-library"]').hidden) this.send("list_library_outputs")
        break
      }
      case "output_deleted":
        this.acceptOutputPage(data)
        this.state.outputFolders = Array.isArray(data.folders) ? data.folders : this.state.outputFolders
        this.state.libraryOutputs = this.state.libraryOutputs.filter((output) => String(output.id) !== String(data.imageId))
        this.librarySelection.delete(String(data.imageId))
        if (this.state.currentImage?.id === data.imageId) this.clearCurrentImage()
        this.closeInspector()
        this.renderOutputs()
        this.renderOutputLibrary()
        this.setRunStatus("Output deleted from Lumiverse.")
        break
      case "outputs_bulk_deleted": {
        if (payload.requestId === this.libraryExpressionDeleteRequestId) this.libraryExpressionDeleteRequestId = ""
        this.acceptOutputPage(data)
        const deleted = new Set(Array.isArray(data.deletedIds) ? data.deletedIds : [])
        this.state.outputFolders = Array.isArray(data.folders) ? data.folders : this.state.outputFolders
        this.state.libraryOutputs = this.state.libraryOutputs.filter((output) => !deleted.has(String(output.id)))
        this.librarySelection.clear()
        if (this.state.currentImage?.id && deleted.has(this.state.currentImage.id)) this.clearCurrentImage()
        this.closeInspector()
        this.renderOutputs()
        this.renderOutputLibrary()
        const failedCount = Array.isArray(data.failedIds) ? data.failedIds.length : 0
        const protectedCount = Array.isArray(data.protectedIds) ? data.protectedIds.length : 0
        this.setRunStatus(
          failedCount
            ? protectedCount ? `Deleted ${deleted.size} outputs; ${protectedCount} protected or changed${failedCount > protectedCount ? `; ${failedCount - protectedCount} other failures` : ""}.` : `Deleted ${deleted.size} outputs; ${failedCount} could not be deleted.`
            : `Deleted ${deleted.size} outputs from Lumiverse.`,
          failedCount > 0,
        )
        if (data.expressionCleanup) this.send("list_library_outputs")
        break
      }
      case "stack_presets_result":
        this.state.stackPresets = Array.isArray(data) ? data : []
        this.renderStackPresets()
        if (!this.get<HTMLElement>('[data-role="output-library"]').hidden) this.renderOutputLibrary()
        this.updateActiveVisualPill()
        this.setRunStatus("Saved LoRA stacks updated.")
        break
      case "studio_error":
        if (payload.operation === "bulk_delete_outputs" && payload.requestId === this.libraryExpressionDeleteRequestId) {
          this.libraryExpressionDeleteRequestId = ""
          this.updateLibrarySelectionControls()
          this.send("list_library_outputs")
        }
        if (payload.operation === "select_inline_variant") break
        if (payload.operation === "load_inline_edit_source" && payload.requestId === this.inlineInpaint?.requestId) {
          this.failInlineEditSource(String(payload.error || "Could not load the inline illustration."))
          break
        }
        if (payload.operation === "list_library_outputs") {
          if (payload.requestId === this.libraryInventoryRequestId) this.failLibraryInventory(String(payload.error || "Could not load the Output Library."))
          break
        }
        if (payload.operation === "list_connection_workflows") {
          if (payload.requestId === this.workflowCatalogRequestId) {
            this.workflowCatalogRequestId = ""
            this.state.workflowError = String(payload.error || "Workflow discovery failed.")
            this.populateWorkflowSelect()
          }
          break
        }
        if (payload.operation === "load_connection") {
          if (payload.requestId !== this.connectionRequestId) break
          this.pendingConnectionAction = null
        }
        if (payload.operation === "upscale_output" && payload.requestId === this.upscaleRequestId) {
          this.upscaleRequestId = ""
          this.upscaleSession?.reportError(String(payload.error || payload.message || data?.message || "Upscale failed; check SwarmUI's backend logs."))
          this.updateAppendControls()
        }
        if (payload.operation === "load_upscale_options" && payload.requestId === this.upscaleOptionsRequestId) {
          this.upscaleOptionsRequestId = ""
          this.upscaleSession?.updateOptions({ models: [], workflows: [], modelError: String(payload.error || payload.message || "SwarmUI discovery failed.") })
        }
        if (payload.operation === "load_upscale_workflow" && payload.requestId === this.upscaleWorkflowRequestId) {
          this.upscaleWorkflowRequestId = ""
          this.upscaleSession?.reportError(String(payload.error || payload.message || "Could not read the workflow's image inputs."))
        }
        if (payload.operation === "preview") {
          const request = this.previewRequests.get(payload.requestId)
          this.previewRequests.delete(payload.requestId)
          if (request && request.connectionId === this.state.connection?.id) this.requestedPreviews.delete(request.name)
          break
        }
        if (payload.operation === "resolve_output_metadata" && this.outputMetadataRequestId) {
          const action = this.pendingMetadataAction
          this.outputMetadataRequestId = ""
          this.pendingMetadataAction = ""
          if (this.state.currentImage?.details) this.state.currentImage.details.metadataSource = "record-fallback"
          if (action === "reuse") this.reuseCurrentParameters()
          if (action === "init") void this.useCurrentAsInit()
          this.setRunStatus("Exact Swarm metadata was unavailable; used the saved Studio parameters instead.", true)
          break
        }
        if (payload.operation === "start_lora_download") {
          this.loraDownloadRequestId = ""
          this.loraDownloadActive = false
          this.setLoraDownloadStatus(payload.error || "SwarmUI could not start that download.", true)
        }
        if (payload.operation === "interrupt_generation" && this.inpaintJobId && payload.clientJobId === this.inpaintJobId) {
          this.inpaintSession?.stopFailed(payload.error || "SwarmUI could not stop the render.")
        }
        if (payload.operation === "create_output_folder") this.pendingCreatedFolder = null
        if (payload.operation === "load_swarm_workflow") {
          if (payload.requestId !== this.workflowRequestId) break
          this.workflowRequestId = ""
          const name = this.get<HTMLSelectElement>('[data-role="workflow-select"]').value
          this.pendingCatalogWorkflow = name ? { name, open: this.workflowOpenOnLoad, restore: this.pendingWorkflowRestore } : null
          this.state.selectedWorkflow = null
          this.workflowValues.clear()
          this.workflowEnabled.clear()
          this.workflowImageValues.clear()
          this.populateWorkflowSelect()
        }
        if (payload.operation === "generate") {
          if (this.inpaintJobId && payload.clientJobId === this.inpaintJobId) {
            this.inpaintJobId = ""
            this.inpaintSession?.finish(payload.error || "The region edit failed. Your mask is still available.")
          }
          this.rememberSettledGenerationJob(String(payload.clientJobId || this.currentJobId))
          this.generating = false
          this.currentJobId = ""
          this.currentJobConnectionId = ""
          this.currentJobSource = ""
          this.pendingGeneration = null
          this.setGenerating(false)
          if (this.preGenerationImage) this.setCurrentImage(this.preGenerationImage)
          this.preGenerationImage = null
        }
        this.setConnectionStatus("error")
        this.setRunStatus(payload.error || "Swarm Studio request failed.", true)
        if (payload.operation === "preview" && payload.name) {
          this.requestedPreviews.delete(payload.name)
        }
        break
    }
  }

  onImageGenerationEvent(type: "progress" | "complete" | "error", payload: any): void {
    if (payload?.extensionIdentifier && payload.extensionIdentifier !== "swarm_studio") return
    const attemptId = String(payload?.assetId || "")
    if (attemptId && this.settledGenerationJobIds.has(attemptId)) return
    if (type === "progress" && this.activeTaggedJobs.has(attemptId)) this.taggedLivePreviews.accept(attemptId, payload)
    if (!this.currentJobId || payload?.assetId !== this.currentJobId) return
    // A provider-complete event may precede the backend's saved result. Let
    // tagged job states own the handoff; native progress is still accepted.
    if (this.currentJobSource === "tagged" && type !== "progress") return

    if (type === "progress") {
      const step = Number.isFinite(payload?.step) ? Number(payload.step) : 0
      const totalSteps = Number.isFinite(payload?.totalSteps) ? Number(payload.totalSteps) : 0
      if (typeof payload?.preview === "string" && payload.preview) {
        this.showLivePreview(payload.preview, step, totalSteps)
      }
      this.updateGenerationProgress(step, totalSteps)
      this.setRunStatus("Rendering in SwarmUI…")
      return
    }

    if (type === "complete") {
      const completedJobId = this.currentJobId
      const completedSource = this.currentJobSource
      this.rememberSettledGenerationJob(completedJobId)
      const imageId = String(payload?.imageId || "")
      const imageUrl = String(
        payload?.imageUrl
        || (imageId ? `/api/v1/image-gen/results/${encodeURIComponent(imageId)}` : ""),
      )
      let idle = true
      if (completedSource === "tagged") {
        idle = this.settleTaggedJob(completedJobId)
      } else {
        this.generating = false
        this.currentJobId = ""
        this.currentJobConnectionId = ""
        this.currentJobSource = ""
        this.setGenerating(false)
      }
      this.updateGenerationProgress(1, 1)
      if (imageUrl) {
        this.setCurrentImage({
          id: imageId || undefined,
          src: imageUrl,
          url: imageUrl,
          label: `${this.pendingGeneration?.model || "SwarmUI"} · just generated`,
          details: this.pendingGeneration,
        })
      }
      if (idle) this.preGenerationImage = null
      this.setRunStatus(idle
        ? "Generation complete. Final output saved by Lumiverse."
        : "Generation complete. Rendering the remaining queued image…")
      return
    }

    this.generating = false
    this.rememberSettledGenerationJob(String(payload?.assetId || this.currentJobId))
    this.currentJobId = ""
    this.currentJobConnectionId = ""
    this.currentJobSource = ""
    this.setGenerating(false)
    if (this.preGenerationImage) this.setCurrentImage(this.preGenerationImage)
    this.preGenerationImage = null
    this.setRunStatus(payload?.message || "Image generation failed.", true)
  }

  private renderPermissions(): void {
    const missing: string[] = []
    if (!this.state.permissions.imageGen) missing.push("Image Generation (required)")
    if (!this.state.permissions.metadata) missing.push("CORS Proxy (LoRA metadata/previews)")
    if (!this.state.permissions.images) missing.push("Images (output history)")
    if (!this.state.permissions.chats) missing.push("Chats (chat/character ownership)")
    if (!this.state.permissions.chatMutation) missing.push("Chat Mutation (append outputs to chat)")
    const banner = this.get<HTMLElement>('[data-role="permission-banner"]')
    banner.dataset.visible = String(missing.length > 0)
    banner.textContent = missing.length
      ? `Grant these extension permissions in Lumiverse for the complete studio: ${missing.join(", ")}.`
      : ""
    this.updateAppendControls()
  }

  private populateConnections(): void {
    const select = this.get<HTMLSelectElement>('[data-role="connection"]')
    select.replaceChildren()
    if (!this.state.connections.length) {
      const option = element("option", "", "No SwarmUI connections configured")
      option.value = ""
      select.appendChild(option)
      this.setConnectionStatus("error")
      this.setRunStatus("Create a SwarmUI image generation connection in Lumiverse first.", true)
      return
    }

    for (const connection of this.state.connections) {
      const option = element("option", "", `${connection.name}${connection.is_default ? " · default" : ""}`)
      option.value = connection.id
      select.appendChild(option)
    }
    const preferred = this.state.connections.find((item) => item.id === this.pendingDraftRestore?.connectionId)
      || this.state.connections.find((item) => item.is_default)
      || this.state.connections[0]
    select.value = preferred.id
    if (this.deferConnectionDiscovery) {
      this.setRunStatus("Renderer discovery deferred while browsing Library.")
      return
    }
    this.loadConnection(preferred.id, true)
  }

  private ensureConnectionDiscovery(): void {
    if (!this.deferConnectionDiscovery || this.disposed) return
    this.deferConnectionDiscovery = false
    const id = this.get<HTMLSelectElement>('[data-role="connection"]').value
    if (id && this.state.connections.some(connection => connection.id === id)) this.loadConnection(id, true)
  }

  private loadConnection(connectionId: string, reuseCatalog = false): void {
    this.deferConnectionDiscovery = false
    this.connectionHydrated = false
    this.pendingConnectionAction = null
    this.workflowCatalogDeferred = false
    this.workflowCatalogRequestId = ""
    this.pendingCatalogWorkflow = null
    const connection = this.state.connections.find((item) => item.id === connectionId) || null
    this.state.connection = connection
    this.state.models = []
    this.state.checkpoints = []
    this.state.loras = []
    this.state.swarmPresets = []
    this.state.swarmParameters = []
    this.state.swarmWorkflows = []
    this.state.workflowError = ""
    this.state.selectedWorkflow = null
    this.workflowRequestId = ""
    this.workflowValues.clear()
    this.workflowEnabled.clear()
    this.workflowImageValues.clear()
    this.state.canManagePresets = false
    this.state.selectedPresets = []
    this.state.samplers = []
    this.state.schedulers = []
    this.previewObserver?.disconnect()
    this.requestedPreviews.clear()
    this.previewEpoch++
    this.previewCache.clear()
    this.previewRequests.clear()
    this.renderStack()
    this.setConnectionStatus("loading")
    this.setRunStatus(`Loading ${connection?.name || "SwarmUI"} models and LoRA metadata…`)
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="generate"]')) {
      button.disabled = true
    }
    this.renderLoras()
    this.populateWorkflowSelect()
    this.renderWorkflowControls()
    // Restored workflow drafts and non-Generate surfaces require their full catalog.
    this.connectionRequestId = this.send("load_connection", { connectionId, reuseCatalog, deferWorkflows: this.studioView === "generate" && !this.pendingDraftRestore?.workflow?.name && !this.pendingDraftRestore?.details.workflow })
  }

  private acceptConnectionData(data: any): void {
    this.state.connection = data.connection || this.state.connection
    this.state.models = Array.isArray(data.models) ? data.models : []
    this.state.checkpoints = Array.isArray(data.checkpoints) ? data.checkpoints : []
    this.state.loras = Array.isArray(data.loras) ? data.loras : []
    this.state.stack = this.state.stack.map((item) => ({
      ...item,
      lora: this.installedLora(item.lora.name) || item.lora,
    }))
    this.missingLoras = this.missingLoras.filter((item) => !this.installedLora(item.name))
    this.state.hasMetadataToken = Boolean(data.hasMetadataToken)
    this.acceptSwarmOptions(data.swarmOptions)
    this.populateModels()
    this.applyConnectionDefaults()
    this.applyStableSettings(this.studioDefaults)
    if (this.pendingDraftRestore && (!this.pendingDraftRestore.connectionId || this.pendingDraftRestore.connectionId === this.state.connection?.id)) {
      const draft = this.pendingDraftRestore
      this.pendingDraftRestore = null
      this.restoreDraft(draft)
    }
    this.hydrateActiveVisualStack(true)
    this.updateFamilyChip()
    this.showMetadataError(data.metadataError || "")
    this.renderLoras()
    this.renderStack()
    this.updateTokenStatus()
    this.setConnectionStatus(data.metadataError ? "warning" : "ready")
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="generate"]')) {
      button.disabled = !this.state.connection || !this.state.permissions.imageGen
    }
  }

  private acceptOutputPage(data: any): void {
    this.state.outputs = Array.isArray(data?.outputs)
      ? data.outputs
      : Array.isArray(data)
        ? data
        : []
    this.state.outputTotal = Math.max(this.state.outputs.length, Number(data?.total) || 0)
    this.state.outputOffset = Math.max(0, Number(data?.offset) || 0)
    this.state.outputLimit = Math.max(1, Number(data?.limit) || this.state.outputLimit || 12)
  }

  private acceptSwarmOptions(value: any): void {
    const previousSampler = this.root.querySelector<HTMLSelectElement>('[data-role="sampler"]')?.value || ""
    const previousScheduler = this.root.querySelector<HTMLSelectElement>('[data-role="scheduler"]')?.value || ""
    const fallbackSamplers = ["euler", "euler_ancestral", "dpmpp_2m", "dpmpp_2m_sde", "dpmpp_3m_sde", "uni_pc"]
    const fallbackSchedulers = ["normal", "karras", "exponential", "sgm_uniform", "simple", "ddim_uniform"]
    this.state.samplers = Array.isArray(value?.samplers) && value.samplers.length
      ? value.samplers
      : fallbackSamplers
    this.state.schedulers = Array.isArray(value?.schedulers) && value.schedulers.length
      ? value.schedulers
      : fallbackSchedulers
    this.state.swarmPresets = Array.isArray(value?.presets) ? value.presets : []
    this.state.swarmParameters = Array.isArray(value?.parameters) ? value.parameters : []
    this.workflowCatalogRequestId = ""
    this.workflowCatalogDeferred = value?.workflowCatalogDeferred === true
    this.state.swarmWorkflows = Array.isArray(value?.workflows) ? value.workflows : []
    this.state.workflowError = String(value?.workflowError || "")
    this.state.canManagePresets = Boolean(value?.canManagePresets)
    this.populateSimpleSelect("sampler", "Connection default", this.state.samplers, previousSampler)
    this.populateSimpleSelect("scheduler", "Connection default", this.state.schedulers, previousScheduler)

    const presetSelect = this.get<HTMLSelectElement>('[data-role="presets"]')
    presetSelect.replaceChildren()
    const blank = element("option", "", "Add a preset…")
    blank.value = ""
    presetSelect.appendChild(blank)
    for (const preset of this.state.swarmPresets) {
      const option = element("option", "", preset.title)
      option.value = preset.title
      option.title = preset.description
      presetSelect.appendChild(option)
    }
    presetSelect.value = ""
    const addPreset = this.get<HTMLButtonElement>('[data-role="add-swarm-preset"]')
    addPreset.hidden = !this.state.canManagePresets || !this.state.swarmParameters.length
    addPreset.title = addPreset.hidden
      ? "SwarmUI did not expose preset-management permission and a usable parameter schema."
      : "Save the current prompts and render controls as a SwarmUI preset"
    const managePresets = this.get<HTMLButtonElement>('[data-role="manage-swarm-presets"]')
    managePresets.hidden = !this.state.canManagePresets
    managePresets.disabled = !this.state.swarmPresets.length
    managePresets.title = !this.state.canManagePresets
      ? "Your SwarmUI account cannot manage presets."
      : this.state.swarmPresets.length
        ? "Rename or delete SwarmUI presets"
        : "No SwarmUI presets to manage yet"
    this.populateWorkflowSelect()
    this.resumeCatalogWorkflow()
    this.renderPresetStack()
  }

  private ensureWorkflowCatalog(): void {
    if (!this.workflowCatalogDeferred || this.workflowCatalogRequestId || !this.state.connection || this.disposed) return
    this.workflowCatalogRequestId = this.send("list_connection_workflows", { connectionId: this.state.connection.id })
    this.populateWorkflowSelect()
  }

  private resumeCatalogWorkflow(): void {
    const pending = this.pendingCatalogWorkflow
    if (!pending || this.workflowCatalogDeferred) return
    if (!this.state.swarmWorkflows.some(workflow => workflow.name === pending.name)) {
      this.setRunStatus(`Saved workflow “${pending.name}” is unavailable. Choose an installed workflow or Standard explicitly.`, true)
      return
    }
    this.pendingCatalogWorkflow = null
    this.get<HTMLSelectElement>('[data-role="workflow-select"]').value = pending.name
    this.selectWorkflow(pending.name, pending.open, pending.restore)
  }

  private populateWorkflowSelect(): void {
    const select = this.get<HTMLSelectElement>('[data-role="workflow-select"]')
    const selectedName = this.state.selectedWorkflow?.name || (this.workflowRequestId ? select.value : "")
    select.replaceChildren()
    const standard = element("option", "", "Standard Swarm generation")
    standard.value = ""
    select.appendChild(standard)
    if (this.workflowCatalogDeferred) {
      const load = element("option", "", this.workflowCatalogRequestId ? "Loading saved workflows…" : "Load saved workflows…")
      load.value = "__studio_load_workflows__"
      select.appendChild(load)
    }
    for (const workflow of this.state.swarmWorkflows) {
      const option = element("option", "", workflow.name)
      option.value = workflow.name
      option.title = workflow.description || "Saved Swarm Comfy workflow"
      select.appendChild(option)
    }
    if (this.pendingCatalogWorkflow) {
      const name = this.pendingCatalogWorkflow.name
      if (![...select.options].some(option => option.value === name)) {
        const pending = element("option", "", `${name} · ${this.workflowCatalogDeferred ? "pending discovery" : "unavailable"}`)
        pending.value = name
        select.appendChild(pending)
      }
      select.value = name
    } else if (selectedName && this.state.swarmWorkflows.some((workflow) => workflow.name === selectedName)) {
      select.value = selectedName
    } else {
      if (selectedName) {
        this.state.selectedWorkflow = null
        this.workflowValues.clear()
        this.workflowEnabled.clear()
        this.workflowImageValues.clear()
      }
      select.value = ""
    }
    this.renderWorkflowControls()
  }

  private selectWorkflow(name: string, openOnLoad = true, restore: WorkflowDraft | null = null): void {
    this.workflowRequestId = ""
    this.pendingCatalogWorkflow = null
    this.workflowOpenOnLoad = openOnLoad
    this.pendingWorkflowRestore = restore
    this.state.selectedWorkflow = null
    this.workflowValues.clear()
    this.workflowEnabled.clear()
    this.workflowImageValues.clear()
    if (!name) {
      this.pendingWorkflowRestore = null
      this.workflowOpenOnLoad = true
      this.closeWorkflowSetup()
      this.renderWorkflowControls()
      this.setRunStatus("Using Swarm’s standard generation pipeline.")
      return
    }
    if (!this.state.connection || !this.state.swarmWorkflows.some((workflow) => workflow.name === name)) {
      this.pendingCatalogWorkflow = { name, open: openOnLoad, restore }
      this.ensureWorkflowCatalog()
      this.populateWorkflowSelect()
      if (!this.workflowCatalogDeferred) this.setRunStatus(`Saved workflow “${name}” is unavailable. Choose an installed workflow or Standard explicitly.`, true)
      return
    }
    this.mountDeferredSurface("workflow-modal")
    const summary = this.state.swarmWorkflows.find((workflow) => workflow.name === name)!
    const badge = this.get<HTMLElement>('[data-role="workflow-badge"]')
    badge.dataset.active = "true"
    badge.textContent = "Loading…"
    this.get<HTMLElement>('[data-role="workflow-description"]').textContent = summary.description || "Loading workflow controls from SwarmUI…"
    this.get<HTMLElement>('[data-role="workflow-modal-title"]').textContent = summary.name
    this.get<HTMLElement>('[data-role="workflow-modal-description"]').textContent = summary.description || "Loading exposed workflow parameters from SwarmUI…"
    const fields = this.get<HTMLElement>('[data-role="workflow-fields"]')
    fields.replaceChildren(element("div", "ss-workflow-loading", "Reading exposed workflow parameters…"))
    this.workflowRequestId = this.send("load_swarm_workflow", {
      connectionId: this.state.connection.id,
      name,
    })
  }

  private initializeWorkflowValues(workflow: SwarmWorkflowDetails): void {
    this.workflowValues.clear()
    this.workflowEnabled.clear()
    this.workflowImageValues.clear()
    for (const parameter of workflow.parameters) {
      if (parameter.default !== undefined && parameter.default !== null) {
        this.workflowValues.set(parameter.id, parameter.default)
      }
      if (parameter.toggleable) this.workflowEnabled.add(parameter.id)
    }
  }

  private renderWorkflowControls(): void {
    const workflow = this.state.selectedWorkflow
    const badge = this.get<HTMLElement>('[data-role="workflow-badge"]')
    const description = this.get<HTMLElement>('[data-role="workflow-description"]')
    const configure = this.get<HTMLButtonElement>('[data-action="open-workflow-setup"]')
    if (!workflow) {
      configure.disabled = true
      const modal = this.root.querySelector<HTMLElement>('[data-role="workflow-modal"]')
      if (modal) {
        this.get<HTMLElement>('[data-role="workflow-fields"]').replaceChildren()
        this.get<HTMLElement>('[data-role="workflow-modal-title"]').textContent = "Workflow setup"
        this.get<HTMLElement>('[data-role="workflow-modal-description"]').textContent = "Select a saved SwarmUI workflow to edit the controls its author exposed."
      }
      badge.dataset.active = "false"
      badge.textContent = "Native"
      description.textContent = this.state.workflowError
        ? `Standard generation. Saved workflows unavailable: ${this.state.workflowError}`
        : "Use Swarm’s normal parameter pipeline, or select a saved Comfy workflow exposed to its Generate tab."
      return
    }

    this.mountDeferredSurface("workflow-modal")
    const modalTitle = this.get<HTMLElement>('[data-role="workflow-modal-title"]')
    const modalDescription = this.get<HTMLElement>('[data-role="workflow-modal-description"]')
    const root = this.get<HTMLElement>('[data-role="workflow-fields"]')
    root.replaceChildren()
    configure.disabled = false
    modalTitle.textContent = workflow.name
    badge.dataset.active = "true"
    const customParameters = workflow.parameters.filter((parameter) => parameter.visible && !isWorkflowCoreParameter(parameter.id))
    badge.textContent = `Comfy · ${customParameters.length} extra`
    description.textContent = workflow.description
      || "Studio’s normal controls feed the recognized workflow inputs; workflow-specific inputs appear below."
    modalDescription.textContent = workflow.description
      || "Studio’s normal controls feed recognized roles. Only workflow-specific controls are listed below."

    if (!customParameters.length) {
      root.appendChild(element("div", "ss-empty", "This workflow uses Studio’s existing prompt and generation controls."))
      return
    }

    const groups = new Map<string, { group: SwarmWorkflowGroup | null; parameters: SwarmWorkflowParameter[] }>()
    for (const parameter of customParameters) {
      const key = parameter.group?.id || (parameter.advanced ? "__advanced" : "__workflow")
      const current = groups.get(key) || { group: parameter.group, parameters: [] }
      current.parameters.push(parameter)
      groups.set(key, current)
    }
    for (const [key, entry] of groups) {
      const details = element("details", "ss-workflow-group")
      details.open = entry.group?.open === true || (!entry.group?.advanced && key !== "__advanced")
      const summary = element(
        "summary",
        "",
        entry.group?.name || (key === "__advanced" ? "Advanced workflow controls" : "Workflow controls"),
      )
      details.appendChild(summary)
      if (entry.group?.description) {
        details.appendChild(element("p", "ss-workflow-group-description", entry.group.description))
      }
      const grid = element("div", "ss-workflow-field-grid")
      for (const parameter of entry.parameters) grid.appendChild(this.createWorkflowField(parameter))
      details.appendChild(grid)
      root.appendChild(details)
    }
  }

  private openWorkflowSetup(): void {
    if (!this.state.selectedWorkflow) return
    const modal = this.get<HTMLElement>('[data-role="workflow-modal"]')
    modal.hidden = false
    requestAnimationFrame(() => modal.querySelector<HTMLButtonElement>('[data-action="close-workflow-setup"]')?.focus())
  }

  private closeWorkflowSetup(): void {
    const modal = this.root.querySelector<HTMLElement>('[data-role="workflow-modal"]')
    if (modal) modal.hidden = true
  }

  private createWorkflowField(parameter: SwarmWorkflowParameter): HTMLElement {
    const field = element("div", "ss-workflow-field")
    const wide = parameter.type === "image" || parameter.viewType === "prompt" || parameter.viewType === "big"
    field.dataset.wide = String(wide)
    field.dataset.enabled = String(!parameter.toggleable || this.workflowEnabled.has(parameter.id))
    const head = element("div", "ss-workflow-field-head")
    const label = element("label", "", parameter.name || parameter.id)
    label.title = parameter.description || parameter.id
    head.appendChild(label)
    if (parameter.toggleable) {
      const toggle = element("input", "ss-workflow-toggle")
      toggle.type = "checkbox"
      toggle.checked = this.workflowEnabled.has(parameter.id)
      toggle.title = `Include ${parameter.name || parameter.id}`
      toggle.setAttribute("aria-label", toggle.title)
      toggle.addEventListener("change", () => {
        if (toggle.checked) this.workflowEnabled.add(parameter.id)
        else this.workflowEnabled.delete(parameter.id)
        field.dataset.enabled = String(toggle.checked)
      })
      head.appendChild(toggle)
    }
    field.appendChild(head)

    const currentValue = this.workflowValues.get(parameter.id) ?? parameter.default ?? ""
    const type = parameter.type.toLowerCase()
    if (type === "image") {
      const input = element("input", "ss-input")
      input.type = "file"
      input.accept = "image/*"
      input.addEventListener("change", () => {
        const file = input.files?.[0]
        if (!file) {
          this.workflowImageValues.delete(parameter.id)
          return
        }
        if (!file.type.startsWith("image/") || file.size > 4_000_000) {
          input.value = ""
          this.workflowImageValues.delete(parameter.id)
          this.setRunStatus("Workflow images must be image files under 4 MB.", true)
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          this.workflowImageValues.set(parameter.id, String(reader.result || ""))
          this.setRunStatus(`Workflow image ready · ${file.name}`)
        }
        reader.onerror = () => this.setRunStatus(`Could not read ${file.name}.`, true)
        reader.readAsDataURL(file)
      })
      field.appendChild(input)
    } else if ((type === "dropdown" || type === "model") && parameter.values.length) {
      const select = element("select", "ss-select")
      const choices = parameter.values.map((value) => String(Array.isArray(value) ? value[0] : value))
      const defaultString = String(currentValue)
      if (defaultString && !choices.includes(defaultString)) choices.unshift(defaultString)
      for (const choice of choices) {
        const option = element("option", "", choice)
        option.value = choice
        select.appendChild(option)
      }
      select.value = defaultString || choices[0] || ""
      this.workflowValues.set(parameter.id, select.value)
      select.addEventListener("change", () => this.workflowValues.set(parameter.id, select.value))
      field.appendChild(select)
    } else if (type === "boolean") {
      const input = element("input")
      input.type = "checkbox"
      input.checked = currentValue === true || String(currentValue).toLowerCase() === "true"
      this.workflowValues.set(parameter.id, input.checked)
      input.addEventListener("change", () => this.workflowValues.set(parameter.id, input.checked))
      field.appendChild(input)
    } else if (type === "integer" || type === "decimal") {
      const input = element("input", "ss-input")
      input.type = "number"
      if (parameter.min !== null) input.min = String(parameter.min)
      if (parameter.max !== null) input.max = String(parameter.max)
      input.step = String(parameter.step && parameter.step > 0 ? parameter.step : type === "integer" ? 1 : .01)
      input.value = Number.isFinite(Number(currentValue)) ? String(currentValue) : "0"
      this.workflowValues.set(parameter.id, Number(input.value))
      input.addEventListener("input", () => {
        const value = Number(input.value)
        if (Number.isFinite(value)) this.workflowValues.set(parameter.id, type === "integer" ? Math.trunc(Number(value)) : value)
      })
      field.appendChild(input)
    } else if (parameter.viewType === "prompt" || parameter.viewType === "big") {
      const input = element("textarea", "ss-textarea")
      input.value = String(currentValue)
      input.addEventListener("input", () => this.workflowValues.set(parameter.id, input.value))
      field.appendChild(input)
    } else {
      const input = element("input", "ss-input")
      input.value = String(currentValue)
      input.addEventListener("input", () => this.workflowValues.set(parameter.id, input.value))
      field.appendChild(input)
    }
    if (parameter.description) field.appendChild(element("div", "ss-field-help", parameter.description))
    return field
  }

  private workflowRawOverrides(): Record<string, unknown> {
    const workflow = this.state.selectedWorkflow
    if (!workflow) return {}
    const result: Record<string, unknown> = { comfyuicustomworkflow: workflow.name }
    for (const parameter of workflow.parameters) {
      if (!parameter.visible || isWorkflowCoreParameter(parameter.id)) continue
      if (parameter.toggleable && !this.workflowEnabled.has(parameter.id)) continue
      if (parameter.type === "image") {
        const imageValue = this.workflowImageValues.get(parameter.id)
        if (imageValue) result[parameter.id] = imageValue
        continue
      }
      let value = this.workflowValues.get(parameter.id)
      if (typeof value === "string") value = value.slice(0, 65_536)
      if (typeof value === "number") {
        if (!Number.isFinite(value)) continue
        if (parameter.min !== null) value = Math.max(parameter.min, Number(value))
        if (parameter.max !== null) value = Math.min(parameter.max, Number(value))
        if (parameter.type === "integer") value = Math.trunc(Number(value))
      }
      if (value !== undefined && value !== null) result[parameter.id] = value
    }
    return result
  }

  private addSelectedPreset(title: string): void {
    if (!title || this.state.selectedPresets.some((preset) => preset.title === title)) return
    this.state.selectedPresets.push({ title, enabled: true })
    this.renderPresetStack()
  }

  private moveSelectedPreset(index: number, delta: number): void {
    if (!Number.isInteger(index)) return
    const target = index + delta
    if (index < 0 || target < 0 || index >= this.state.selectedPresets.length || target >= this.state.selectedPresets.length) return
    const [preset] = this.state.selectedPresets.splice(index, 1)
    this.state.selectedPresets.splice(target, 0, preset)
    this.renderPresetStack()
  }

  private removeSelectedPreset(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.state.selectedPresets.length) return
    this.state.selectedPresets.splice(index, 1)
    this.renderPresetStack()
  }

  private buildCurrentPresetParamMap(): Record<string, string> {
    const schemaIds = new Map(
      this.state.swarmParameters.map((parameter) => [parameter.id.toLowerCase(), parameter.id]),
    )
    const paramMap: Record<string, string> = {}
    const add = (id: string, value: unknown) => {
      const schemaId = schemaIds.get(id.toLowerCase())
      if (!schemaId || value === undefined || value === null || String(value).trim() === "") return
      paramMap[schemaId] = String(value)
    }
    add("prompt", this.get<HTMLTextAreaElement>('[data-role="positive"]').value.trim())
    add("negativeprompt", this.get<HTMLTextAreaElement>('[data-role="negative"]').value.trim())
    add("model", this.get<HTMLInputElement>('[data-role="unet"]').value.trim() || this.get<HTMLSelectElement>('[data-role="model"]').value)
    add("width", Math.trunc(numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024)))
    add("height", Math.trunc(numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024)))
    add("steps", Math.trunc(numberValue(this.get<HTMLInputElement>('[data-role="steps"]'), 20)))
    add("cfgscale", numberValue(this.get<HTMLInputElement>('[data-role="cfg"]'), 7))
    add("seed", Math.trunc(numberValue(this.get<HTMLInputElement>('[data-role="seed"]'), -1)))
    add("sampler", this.get<HTMLSelectElement>('[data-role="sampler"]').value)
    add("scheduler", this.get<HTMLSelectElement>('[data-role="scheduler"]').value)
    add("vae", this.get<HTMLInputElement>('[data-role="vae"]').value)
    add("cliplmodel", this.get<HTMLInputElement>('[data-role="clip-l"]').value)
    add("clipgmodel", this.get<HTMLInputElement>('[data-role="clip-g"]').value)
    add("txxlmodel", this.get<HTMLInputElement>('[data-role="t5"]').value)
    add("qwenmodel", this.get<HTMLInputElement>('[data-role="qwen-model"]').value)
    const enabledLoras = this.state.stack.filter((item) => item.enabled)
    if (enabledLoras.length) {
      add("loras", serializeSwarmPresetList(enabledLoras.map((item) => item.lora.name)))
      add(
        "loraweights",
        serializeSwarmPresetList(enabledLoras.map((item) => clamp(Number(item.weight) || 1, -10, 10))),
      )
    }
    if (this.state.selectedWorkflow) add("comfyuicustomworkflow", this.state.selectedWorkflow.name)
    return paramMap
  }

  private openSavePresetModal(): void {
    if (!this.state.connection || !this.state.canManagePresets || !this.state.swarmParameters.length) return
    this.pendingPresetParamMap = this.buildCurrentPresetParamMap()
    if (!Object.keys(this.pendingPresetParamMap).length) {
      this.setRunStatus("SwarmUI's schema did not expose any of Studio's current controls.", true)
      return
    }
    this.mountDeferredSurface("save-preset-modal")
    this.get<HTMLInputElement>('[data-role="save-preset-name"]').value = ""
    this.get<HTMLInputElement>('[data-role="save-preset-description"]').value = ""
    const fields = this.get<HTMLElement>('[data-role="save-preset-fields"]')
    fields.replaceChildren()
    const schemaById = new Map(this.state.swarmParameters.map((parameter) => [parameter.id, parameter]))
    const refreshCount = () => {
      const boxes = [...fields.querySelectorAll<HTMLInputElement>('input[data-role="save-preset-param"]')]
      this.get<HTMLElement>('[data-role="save-preset-selected-count"]').textContent = `${boxes.filter(box => box.checked).length} of ${boxes.length} included`
    }
    for (const [index, [id, value]] of Object.entries(this.pendingPresetParamMap).entries()) {
      const parameter = schemaById.get(id)
      const normalized = id.toLowerCase().replace(/[^a-z0-9]/g, "")
      const fullValue = String(value)
      const row = element("div", "ss-save-param")
      const label = element("label", "ss-save-param-line")
      const checkbox = element("input")
      checkbox.type = "checkbox"
      checkbox.checked = normalized !== "seed"
      checkbox.dataset.role = "save-preset-param"
      checkbox.dataset.paramId = id
      checkbox.addEventListener("change", refreshCount)
      const copy = element("span", "ss-save-param-copy")
      const shownValue = fullValue.replace(/\s+/g, " ").trim()
      copy.append(element("strong", "", parameter?.name || id), element("span", "", shownValue))
      label.append(checkbox, copy)
      row.append(label)
      if (fullValue.length > 88 || fullValue.includes("\n")) {
        const details = element("pre", "ss-save-param-full", fullValue)
        details.id = `ss-save-param-detail-${index}`
        details.hidden = true
        const expand = element("button", "ss-save-param-expand", "More")
        expand.type = "button"
        expand.setAttribute("aria-expanded", "false")
        expand.setAttribute("aria-controls", details.id)
        expand.setAttribute("aria-label", `Show full value for ${parameter?.name || id}`)
        expand.addEventListener("click", () => {
          const show = details.hidden
          details.hidden = !show
          expand.textContent = show ? "Less" : "More"
          expand.setAttribute("aria-expanded", String(show))
        })
        row.append(expand, details)
      }
      fields.appendChild(row)
    }
    const bulk = (checked: boolean) => {
      for (const input of fields.querySelectorAll<HTMLInputElement>('input[data-role="save-preset-param"]')) input.checked = checked
      refreshCount()
    }
    this.get<HTMLButtonElement>('[data-role="save-preset-select-all"]').onclick = () => bulk(true)
    this.get<HTMLButtonElement>('[data-role="save-preset-clear"]').onclick = () => bulk(false)
    refreshCount()
    this.updatePresetViewport()
    this.get<HTMLElement>('[data-role="save-preset-modal"]').hidden = false
    this.get<HTMLInputElement>('[data-role="save-preset-name"]').focus()
  }

  private closeSavePresetModal(): void {
    const modal = this.root.querySelector<HTMLElement>('[data-role="save-preset-modal"]')
    if (modal) modal.hidden = true
    this.pendingPresetParamMap = {}
  }

  private openPresetManager(): void {
    if (!this.state.connection || !this.state.canManagePresets) return
    this.mountDeferredSurface("preset-manager-modal")
    this.renderPresetManager()
    this.get<HTMLElement>('[data-role="preset-manager-modal"]').hidden = false
  }

  private closePresetManager(): void {
    const modal = this.root.querySelector<HTMLElement>('[data-role="preset-manager-modal"]')
    if (modal) modal.hidden = true
  }

  private renderPresetManager(): void {
    const list = this.root.querySelector<HTMLElement>('[data-role="preset-manager-list"]')
    if (!list) return
    list.replaceChildren()
    if (!this.state.swarmPresets.length) {
      list.appendChild(element("div", "ss-empty", "No SwarmUI presets on this connection."))
      return
    }
    for (const preset of this.state.swarmPresets) {
      const row = element("div", "ss-preset-manager-row")
      const copy = element("div", "ss-preset-manager-copy")
      copy.append(
        element("strong", "", preset.title),
        element("span", "", preset.description || "No description"),
      )
      const remove = element("button", "ss-button ss-button-danger", "Delete")
      remove.dataset.action = "delete-swarm-preset"
      remove.dataset.presetTitle = preset.title
      remove.title = `Delete ${preset.title} from SwarmUI`
      row.append(copy, remove)
      list.appendChild(row)
    }
  }

  private deleteSwarmPreset(title: string): void {
    const preset = this.state.swarmPresets.find((candidate) => candidate.title === title)
    if (!preset || !this.state.connection || !this.state.canManagePresets) return
    if (!window.confirm(`Delete Swarm preset “${preset.title}”? This cannot be undone.`)) return
    this.send("delete_swarm_preset", {
      connectionId: this.state.connection.id,
      title: preset.title,
    })
    this.setRunStatus(`Deleting Swarm preset “${preset.title}”…`)
  }

  private confirmSavePreset(): void {
    if (!this.state.connection || !this.state.canManagePresets) return
    const title = this.get<HTMLInputElement>('[data-role="save-preset-name"]').value.trim()
    if (!title) {
      this.setRunStatus("Give the Swarm preset a name first.", true)
      return
    }
    const description = this.get<HTMLInputElement>('[data-role="save-preset-description"]').value.trim()
    const paramMap: Record<string, string> = {}
    for (const input of this.root.querySelectorAll<HTMLInputElement>('[data-role="save-preset-param"]')) {
      const id = input.dataset.paramId || ""
      if (input.checked && id && this.pendingPresetParamMap[id] !== undefined) paramMap[id] = this.pendingPresetParamMap[id]
    }
    if (!Object.keys(paramMap).length) {
      this.setRunStatus("Choose at least one value to save in the preset.", true)
      return
    }
    this.send("add_swarm_preset", {
      connectionId: this.state.connection.id,
      title,
      description,
      paramMap,
    })
    this.closeSavePresetModal()
    this.setRunStatus(`Saving SwarmUI preset “${title}”…`)
  }

  private applySelectedPreset(index: number): void {
    const selected = this.state.selectedPresets[index]
    const preset = selected && this.state.swarmPresets.find((candidate) => candidate.title === selected.title)
    if (!preset) return
    const normalized = new Map(
      Object.entries(preset.paramMap).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ""), { key, value }]),
    )
    const take = (...ids: string[]): string => {
      for (const id of ids) {
        const value = normalized.get(id.toLowerCase().replace(/[^a-z0-9]/g, ""))?.value
        if (value !== undefined) return String(value)
      }
      return ""
    }
    const setInput = (role: string, value: string) => {
      if (!value) return
      this.get<HTMLInputElement>(`[data-role="${role}"]`).value = value
    }
    const setSelect = (role: string, value: string) => {
      if (!value) return
      const select = this.get<HTMLSelectElement>(`[data-role="${role}"]`)
      if (![...select.options].some((option) => option.value === value)) {
        const option = element("option", "", `${value} · preset`)
        option.value = value
        select.appendChild(option)
      }
      select.value = value
    }
    setInput("positive", take("prompt"))
    setInput("negative", take("negativeprompt", "negative_prompt"))
    setSelect("model", take("model"))
    setInput("width", take("width"))
    setInput("height", take("height"))
    setInput("steps", take("steps"))
    setInput("cfg", take("cfgscale", "cfg"))
    setInput("seed", take("seed"))
    setSelect("sampler", take("sampler"))
    setSelect("scheduler", take("scheduler"))
    setInput("vae", take("vae"))
    if(take("model"))this.get<HTMLInputElement>('[data-role="unet"]').value=take("unet")
    else setInput("unet",take("unet"))
    setInput("clip-l", take("cliplmodel"))
    setInput("clip-g", take("clipgmodel"))
    setInput("t5", take("txxlmodel"))
    setInput("qwen-model",take("qwenmodel"))

    const extracted = lorasFromSwarmPreset(preset.paramMap)
    for (const candidate of extracted) {
      const installed = this.installedLora(candidate.name)
      const existing = this.state.stack.find((item) => this.sameLoraName(item.lora.name, candidate.name))
      if (existing) {
        if (installed) existing.lora = installed
        existing.weight = candidate.weight
        existing.enabled = true
      } else {
        const lora = installed || manualLora(candidate.name)
        this.state.stack.push({ lora, weight: candidate.weight, enabled: true, useTrigger: false })
      }
    }
    this.missingLoras = this.missingLoras.filter((item) => !this.installedLora(item.name))

    const handled = new Set([
      "prompt", "negativeprompt", "model", "width", "height", "steps", "cfgscale", "cfg", "seed",
      "sampler", "scheduler", "vae", "unet", "cliplmodel", "clipgmodel", "txxlmodel", "qwenmodel", "loras", "loraweights",
    ])
    let raw: Record<string, unknown> = {}
    try {
      raw = JSON.parse(this.get<HTMLTextAreaElement>('[data-role="raw-override"]').value || "{}")
    } catch {
      raw = {}
    }
    for (const [key, value] of Object.entries(preset.paramMap)) {
      if (!handled.has(key.toLowerCase().replace(/[^a-z0-9]/g, ""))) raw[key] = value
    }
    this.get<HTMLTextAreaElement>('[data-role="raw-override"]').value = Object.keys(raw).length ? JSON.stringify(raw, null, 2) : ""
    this.state.selectedPresets.splice(index, 1)
    this.get<HTMLSelectElement>('[data-role="aspect"]').value = "custom"
    this.renderPresetStack()
    this.renderStack()
    this.updatePreviewAspect(
      numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024),
      numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024),
    )
    this.updateContextControls()
    this.setRunStatus(`Applied “${preset.title}” to Studio and removed it from the preset stack${extracted.length ? ` · ${extracted.length} LoRA${extracted.length === 1 ? "" : "s"} moved into the LoRA stack` : ""}.`)
  }

  private renderPresetStack(): void {
    const root = this.get<HTMLElement>('[data-role="preset-stack"]')
    root.replaceChildren()
    if (!this.state.selectedPresets.length) {
      root.appendChild(element("div", "ss-empty ss-preset-empty", "No presets selected."))
      this.updateResolvedPresetSummary()
      return
    }
    this.state.selectedPresets.forEach((selected, index) => {
      const row = element("div", "ss-preset-row")
      const toggle = element("input")
      toggle.type = "checkbox"
      toggle.checked = selected.enabled
      toggle.dataset.role = "preset-enabled"
      toggle.dataset.presetIndex = String(index)
      toggle.setAttribute("aria-label", `Enable ${selected.title}`)
      const name = element("span", "ss-preset-name", selected.title)
      const metadata = this.state.swarmPresets.find((preset) => preset.title === selected.title)
      name.title = metadata?.description || selected.title
      const up = element("button", "ss-icon-button", "↑")
      up.dataset.action = "preset-up"
      up.dataset.presetIndex = String(index)
      up.disabled = index === 0
      up.title = "Apply earlier"
      const down = element("button", "ss-icon-button", "↓")
      down.dataset.action = "preset-down"
      down.dataset.presetIndex = String(index)
      down.disabled = index === this.state.selectedPresets.length - 1
      down.title = "Apply later"
      const apply = element("button", "ss-button ss-preset-apply", "Apply")
      apply.dataset.action = "preset-apply"
      apply.dataset.presetIndex = String(index)
      apply.disabled = !metadata
      apply.title = "Apply these values to Studio, then remove this preset to prevent duplicate LoRA weights"
      const remove = element("button", "ss-icon-button ss-button-danger", "×")
      remove.dataset.action = "preset-remove"
      remove.dataset.presetIndex = String(index)
      remove.title = "Remove preset"
      row.append(toggle, name, up, down, apply, remove)
      root.appendChild(row)
    })
    this.updateResolvedPresetSummary()
  }

  private populateSimpleSelect(
    role: string,
    blankLabel: string,
    values: string[],
    selected: string,
  ): void {
    const select = this.get<HTMLSelectElement>(`[data-role="${role}"]`)
    select.replaceChildren()
    const blank = element("option", "", blankLabel)
    blank.value = ""
    select.appendChild(blank)
    if (selected && !values.includes(selected)) {
      const current = element("option", "", `${selected} · connection`)
      current.value = selected
      select.appendChild(current)
    }
    for (const value of values) {
      const option = element("option", "", value)
      option.value = value
      select.appendChild(option)
    }
    select.value = selected
  }

  private populateModels(): void {
    const select = this.get<HTMLSelectElement>('[data-role="model"]')
    select.replaceChildren()
    const connectionModel = String(this.state.connection?.model || "")
    const models = [...this.state.models]
    if (connectionModel && !models.some((model) => model.id === connectionModel)) {
      models.unshift({ id: connectionModel, label: `${connectionModel} · connection` })
    }
    if (!models.length) {
      const option = element("option", "", connectionModel || "No models returned")
      option.value = connectionModel
      select.appendChild(option)
      return
    }
    for (const model of models) {
      const option = element("option", "", model.label || model.id)
      option.value = model.id
      select.appendChild(option)
    }
    select.value = connectionModel || models[0].id
  }

  private applyConnectionDefaults(): void {
    const defaults = this.state.connection?.default_parameters || {}
    const assign = (role: string, key: string, fallback: unknown) => {
      const input = this.get<HTMLInputElement | HTMLSelectElement>(`[data-role="${role}"]`)
      const value = defaults[key] ?? fallback
      if (value !== undefined && value !== null) input.value = String(value)
    }
    assign("width", "width", 1024)
    assign("height", "height", 1024)
    assign("steps", "steps", 20)
    assign("cfg", "cfgScale", 7)
    assign("seed", "seed", -1)
    assign("sampler", "sampler", "")
    assign("scheduler", "scheduler", "")
    this.get<HTMLInputElement>('[data-role="vae"]').value=""
    this.get<HTMLInputElement>('[data-role="vae"]').placeholder=defaults.vae?`Connection default · ${defaults.vae}`:"Inherit tool / connection defaults"
    assign("unet", "unet", "")
    this.get<HTMLInputElement>('[data-role="clip-l"]').value=""
    this.get<HTMLInputElement>('[data-role="clip-l"]').placeholder=defaults.clipLModel?`Connection default · ${defaults.clipLModel}`:"Inherit tool / connection defaults"
    this.get<HTMLInputElement>('[data-role="clip-g"]').value=""
    this.get<HTMLInputElement>('[data-role="clip-g"]').placeholder=defaults.clipGModel?`Connection default · ${defaults.clipGModel}`:"Inherit tool / connection defaults"
    this.get<HTMLInputElement>('[data-role="t5"]').value=""
    this.get<HTMLInputElement>('[data-role="t5"]').placeholder=defaults.t5XXLModel?`Connection default · ${defaults.t5XXLModel}`:"Inherit tool / connection defaults"
    this.get<HTMLInputElement>('[data-role="qwen-model"]').value=""
    this.get<HTMLInputElement>('[data-role="qwen-model"]').placeholder=defaults.qwenModel?`Connection default · ${defaults.qwenModel}`:"Inherit tool / connection defaults"
    assign("denoise", "denoise", .6)
    this.setDimensions(
      Number(defaults.width) || 1024,
      Number(defaults.height) || 1024,
    )
    this.get<HTMLElement>('[data-role="denoise-label"]').textContent =
      Number(this.get<HTMLInputElement>('[data-role="denoise"]').value || .6).toFixed(2)
    this.updateSizeLinkControl()
    this.updateContextControls()
  }

  private setDimensions(width: number, height: number): void {
    const safeWidth = roundModelSize(width)
    const safeHeight = roundModelSize(height)
    this.get<HTMLInputElement>('[data-role="width"]').value = String(safeWidth)
    this.get<HTMLInputElement>('[data-role="height"]').value = String(safeHeight)
    const ratio = safeWidth / safeHeight
    let best = ""
    let bestDistance = Number.POSITIVE_INFINITY
    for (const [key, preset] of Object.entries(ASPECT_PRESETS)) {
      const distance = Math.abs(ratio - preset.width / preset.height)
      if (distance < bestDistance) {
        best = key
        bestDistance = distance
      }
    }
    const aspect = this.get<HTMLSelectElement>('[data-role="aspect"]')
    aspect.value = bestDistance <= .035 ? best : "custom"
    const preset = ASPECT_PRESETS[best]
    const scale = preset
      ? 1024 * (safeWidth >= safeHeight ? safeWidth / preset.width : safeHeight / preset.height)
      : Math.max(safeWidth, safeHeight)
    this.get<HTMLInputElement>('[data-role="size-slider"]').value = String(clamp(Math.round(scale), 256, 2048))
    this.get<HTMLElement>('[data-role="custom-size"]').hidden = aspect.value !== "custom"
    this.updateSizeReadout()
    this.updatePreviewAspect(safeWidth, safeHeight)
    this.updateContextControls()
  }

  private applyAspectSelection(): void {
    const aspect = this.get<HTMLSelectElement>('[data-role="aspect"]').value
    const custom = aspect === "custom"
    this.get<HTMLElement>('[data-role="custom-size"]').hidden = !custom
    this.get<HTMLElement>('[data-role="size-scale-field"]').hidden =
      custom && !this.get<HTMLInputElement>('[data-role="link-size"]').checked
    if (!custom) this.applyAspectScale()
  }

  private toggleSizeLink(): void {
    const link = this.get<HTMLInputElement>('[data-role="link-size"]')
    link.checked = !link.checked
    this.updateSizeLinkControl()
    this.applyAspectSelection()
  }

  private updateSizeLinkControl(): void {
    const linked = this.get<HTMLInputElement>('[data-role="link-size"]').checked
    const button = this.get<HTMLButtonElement>('[data-role="size-link"]')
    button.dataset.linked = String(linked)
    button.setAttribute("aria-pressed", String(linked))
    button.title = linked
      ? "Width and height are linked; click to edit them independently"
      : "Width and height are independent; click to link them"
  }

  private applyAspectScale(): void {
    const aspect = this.get<HTMLSelectElement>('[data-role="aspect"]').value
    const scale = numberValue(this.get<HTMLInputElement>('[data-role="size-slider"]'), 1024)
    if (aspect !== "custom") {
      const dimensions = dimensionsForAspect(aspect, scale)
      this.get<HTMLInputElement>('[data-role="width"]').value = String(dimensions.width)
      this.get<HTMLInputElement>('[data-role="height"]').value = String(dimensions.height)
      this.updatePreviewAspect(dimensions.width, dimensions.height)
    } else if (this.get<HTMLInputElement>('[data-role="link-size"]').checked) {
      const longest = Math.max(
        numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024),
        numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024),
      )
      const factor = longest > 0 ? scale / longest : 1
      const width = roundModelSize(numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024) * factor)
      const height = roundModelSize(numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024) * factor)
      this.get<HTMLInputElement>('[data-role="width"]').value = String(width)
      this.get<HTMLInputElement>('[data-role="height"]').value = String(height)
      this.updatePreviewAspect(width, height)
    }
    this.updateSizeReadout()
    this.updateContextControls()
  }

  private updateLinkedCustomDimension(axis: "width" | "height", value: number): void {
    if (
      this.get<HTMLSelectElement>('[data-role="aspect"]').value !== "custom"
      || !this.get<HTMLInputElement>('[data-role="link-size"]').checked
      || !Number.isFinite(value)
    ) return
    if (axis === "width") {
      this.get<HTMLInputElement>('[data-role="height"]').value =
        String(roundModelSize(value / this.previewAspect))
    } else {
      this.get<HTMLInputElement>('[data-role="width"]').value =
        String(roundModelSize(value * this.previewAspect))
    }
  }

  private updateSizeReadout(): void {
    const width = numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024)
    const height = numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024)
    this.get<HTMLElement>('[data-role="size-readout"]').textContent = `${width} × ${height}`
  }

  private resolvedPrompts(): { prompt: string; negativePrompt: string; presets: string[] } {
    const presets = this.state.selectedPresets.filter((selected) => selected.enabled)
    const titles = presets.map((preset) => preset.title)
    return {
      prompt: this.finalPrompt(),
      negativePrompt: this.finalNegativePrompt(),
      presets: titles,
    }
  }

  private updateResolvedPresetSummary(): void {
    const status = this.get<HTMLElement>('[data-role="preset-resolved"]')
    const pill = this.get<HTMLElement>('[data-role="active-preset-pill"]')
    const enabled = this.state.selectedPresets.filter((preset) => preset.enabled)
    if (!enabled.length) {
      status.textContent = "No enabled Swarm presets; prompts pass through unchanged."
      pill.hidden = true
      pill.textContent = ""
      return
    }
    pill.hidden = false
    pill.textContent = enabled.length === 1 ? enabled[0].title : `${enabled.length} presets`
    pill.title = enabled.map((preset) => preset.title).join(" → ")
    status.textContent =
      `${enabled.length} preset${enabled.length === 1 ? "" : "s"} applied in order: ${enabled.map((preset) => preset.title).join(" → ")}. Studio sends native preset directives alongside the complete composed prompt so Swarm preserves both.`
  }

  private refreshMetadata(): void {
    if (!this.state.connection) return
    this.state.loras = []
    this.state.checkpoints = []
    this.previewObserver?.disconnect()
    this.requestedPreviews.clear()
    this.previewEpoch++
    this.previewCache.clear()
    this.previewRequests.clear()
    this.renderLoras()
    this.setConnectionStatus("loading")
    this.setRunStatus("Refreshing SwarmUI LoRA metadata…")
    this.send("refresh_metadata", { connectionId: this.state.connection.id })
  }

  private toggleConfigPopover(button: HTMLElement): void {
    const popover = this.get<HTMLElement>('[data-role="config-popover"]')
    popover.hidden = !popover.hidden
    if (popover.hidden) this.stopDiagnosticPolling()
    button.setAttribute("aria-expanded", String(!popover.hidden))
    if (!popover.hidden) {
      this.setSettingsTab(
        this.root.querySelector<HTMLElement>('[data-action="settings-tab"][data-active="true"]')
          ?.dataset.settingsTab || "general",
      )
      window.setTimeout(() => {
        this.root.querySelector<HTMLElement>('[data-action="settings-tab"][data-active="true"]')?.focus()
      }, 0)
    }
  }

  private closeConfigPopover(): void {
    const popover = this.root.querySelector<HTMLElement>('[data-role="config-popover"]')
    if (!popover) return
    popover.hidden = true
    this.stopDiagnosticPolling()
    this.root.querySelector<HTMLElement>('[data-action="toggle-config"]')
      ?.setAttribute("aria-expanded", "false")
  }

  private setSettingsTab(tab: string): void {
    const selected = ["general", "generation", "stage-direction", "theme", "metadata", "diagnostics"].includes(tab) ? tab : "general"
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-action="settings-tab"]')) {
      const active = button.dataset.settingsTab === selected
      button.dataset.active = String(active)
      button.setAttribute("aria-selected", String(active))
    }
    for (const panel of this.root.querySelectorAll<HTMLElement>("[data-settings-panel]")) {
      panel.hidden = panel.dataset.settingsPanel !== selected
    }
    if (selected === "generation") void this.loadInlineRecipeChoices()
    if (selected === "diagnostics") this.startDiagnosticPolling()
    else this.stopDiagnosticPolling()
    if(selected==='stage-direction'){
      const reload=this.root.querySelector<HTMLButtonElement>('[data-stage-direction-reload]');if(reload)reload.onclick=()=>this.loadStageDirectionSettings()
      if(!this.stageDirectionRequest)this.loadStageDirectionSettings()
    }
  }

  private renderInlineRecipeChoices(): void {
    const select=this.root.querySelector<HTMLSelectElement>('[data-role="inline-finalize-recipe"]'),summary=this.root.querySelector<HTMLElement>('[data-role="inline-finalize-recipe-summary"]')
    if(!select||!summary)return
    const chosen=this.behavior.inlineFinalizeRecipe||"",recipes=this.inlineRecipeChoices||[]
    const issue=(recipe:FinalizeRecipe)=>{try{automaticFinalizeStages(recipe);return ""}catch(error){return error instanceof Error?error.message:String(error)}}
    select.innerHTML=`<option value="">Saved AI Upscale setup</option>${recipes.map(recipe=>`<option value="${finalizeEscape(recipe.name)}" ${issue(recipe)?"disabled":""}>${finalizeEscape(recipe.name)}${issue(recipe)?" · manual only":""}</option>`).join("")}${chosen&&!recipes.some(recipe=>recipe.name===chosen)?`<option value="${finalizeEscape(chosen)}" disabled>${finalizeEscape(chosen)} · ${this.inlineRecipeChoices?"missing":"not loaded"}</option>`:""}`
    select.value=chosen;select.disabled=this.inlineRecipeLoading
    const recipe=recipes.find(item=>item.name===chosen)
    summary.textContent=this.inlineRecipeLoading?"Loading saved recipes…":chosen?(recipe?(issue(recipe)||recipe.stages.filter(stage=>stage.enabled).map(stage=>FINALIZE_LABELS[stage.kind]).join(" → ")+". Draft stays visible until the chain succeeds."):"Selected recipe unavailable. The draft stays in chat; choose another recipe or saved AI Upscale."):"Uses the connection’s saved AI Upscale setup. Select a saved recipe to run refinement and other provider-side stages."
  }
  private async loadInlineRecipeChoices(): Promise<void>{
    if(this.inlineRecipeLoading)return
    this.inlineRecipeLoading=true;this.renderInlineRecipeChoices()
    try{const data=await this.editRequest<FinalizeRecipe[]>("finalize_recipes",{});this.inlineRecipeChoices=Array.isArray(data)?data.map(finalizeRecipe):[]}
    catch{this.inlineRecipeChoices=null}
    finally{this.inlineRecipeLoading=false;if(!this.disposed)this.renderInlineRecipeChoices()}
  }
  private async cancelRemainingJobs(): Promise<void> {
    const button = this.get<HTMLButtonElement>('[data-action="cancel-remaining-jobs"]')
    const status = this.get<HTMLElement>('[data-role="diagnostic-cancel-status"]')
    if (button.disabled) return
    button.disabled = true
    status.textContent = "Cancelling Studio jobs…"
    try {
      await this.editRequest("cancel_remaining_studio_jobs", {}, undefined, undefined, 30_000)
      status.textContent = "Studio jobs cancelled. Provider-side cancellation depends on the connection."
      this.refreshDiagnostics()
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error)
    } finally {
      button.disabled = false
    }
  }

  private diagnosticStatus(text: string): void {
    const el = this.root.querySelector('[data-role="diagnostic-status"]')
    if (el && el.textContent !== text) el.textContent = text
  }
  private diagnosticExportStatus(text: string): void {
    const el = this.root.querySelector('[data-role="diagnostic-export-status"]')
    if (el) el.textContent = text
  }
  private diagnosticPanelOpen(): boolean {
    return !this.disposed && this.root.querySelector<HTMLElement>('[data-role="config-popover"]')?.hidden === false
      && this.root.querySelector<HTMLElement>('[data-settings-panel="diagnostics"]')?.hidden === false
  }
  private stopDiagnosticPolling(): void {
    window.clearInterval(this.diagnosticTimer); this.diagnosticTimer = 0
    window.clearTimeout(this.diagnosticTimeout); this.diagnosticTimeout = 0
    this.diagnosticRequest = ""
  }
  private startDiagnosticPolling(): void {
    this.stopDiagnosticPolling()
    if (!this.diagnosticPanelOpen()) return
    this.refreshDiagnostics()
    if (this.diagnosticLive) this.diagnosticTimer = window.setInterval(() => this.refreshDiagnostics(), 3000)
  }
  private refreshDiagnostics(): void {
    if (!this.diagnosticPanelOpen() || this.diagnosticRequest) return
    const requestId = createRequestId(); this.diagnosticRequest = requestId
    this.diagnosticTimeout = window.setTimeout(() => {
      if (this.diagnosticRequest !== requestId) return
      this.diagnosticRequest = ""; this.diagnosticStatus("No capture response. Existing trace retained; Refresh to retry.")
    }, 8000)
    try {
      this.ctx.sendToBackend({ type: "read_studio_diagnostics", requestId, captureId: this.diagnosticCaptureId, after: this.diagnosticCursor })
    } catch {
      window.clearTimeout(this.diagnosticTimeout); this.diagnosticRequest = ""
      this.diagnosticStatus("Could not contact the extension. Existing trace retained.")
    }
  }
  private receiveDiagnostics(data: any): void {
    if (!data || !Array.isArray(data.lines) || !Number.isSafeInteger(data.lastSequence) || typeof data.captureId !== "string") {
      this.diagnosticStatus("Invalid capture response. Existing trace retained."); return
    }
    if (!data.available) {
      this.diagnosticLines = []; this.diagnosticCaptureId = ""; this.diagnosticCursor = -1
      this.renderDiagnosticTrace(); this.diagnosticStatus("This host did not supply an account scope. Unscoped events remain console-only."); return
    }
    const incoming = data.lines.filter((line: unknown): line is string => typeof line === "string" && line.startsWith("[Swarm Studio "))
    const reset = data.reset || data.captureId !== this.diagnosticCaptureId
    const retained = Math.min(1000, Math.max(0, data.lastSequence - (Number(data.dropped) || 0)))
    const changed = reset || incoming.length > 0 || this.diagnosticLines.length > retained
    if (changed) this.diagnosticLines = retained ? [...(reset ? [] : this.diagnosticLines), ...incoming].slice(-retained) : []
    this.diagnosticCaptureId = data.captureId; this.diagnosticCursor = data.lastSequence
    if (changed) this.renderDiagnosticTrace()
    const dropped = Number(data.dropped) || 0
    const state = this.diagnosticLive ? "Live view" : "Paused view"
    this.diagnosticStatus(`${state} · ${this.diagnosticLines.length} events retained${dropped ? ` · ${dropped} older events rolled off` : ""}${this.diagnosticLines.length ? "" : " · No events captured yet"}`)
  }
  private renderDiagnosticTrace(): void {
    const raw = this.get<HTMLTextAreaElement>('[data-role="diagnostic-raw"]')
    const nearBottom = raw.scrollHeight - raw.scrollTop - raw.clientHeight < 32
    const top = raw.scrollTop, start = raw.selectionStart, end = raw.selectionEnd
    raw.value = this.diagnosticLines.join("\n")
    if (this.root.contains(raw) && raw.matches(":focus")) raw.setSelectionRange(Math.min(start, raw.value.length), Math.min(end, raw.value.length))
    raw.scrollTop = nearBottom ? raw.scrollHeight : top
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="diagnostic-copy"],[data-action="diagnostic-export"]')) button.disabled = !this.diagnosticLines.length
    const attempts = new Map<string, { stage: string; first?: number; total?: number; tail?: number; tailSource?: string; socket?: number; fetch?: number; save?: number; starts?: Record<string, number>; latest: string; at: number }>()
    for (const line of this.diagnosticLines) {
      try {
        const event = JSON.parse(line.slice(line.indexOf("] ") + 2))
        if (!event.attemptId || typeof event.action !== "string") continue
        const attemptId = String(event.attemptId)
        const row = attempts.get(attemptId) || { stage: "", latest: "", at: 0 }
        row.stage = typeof event.stage === "string" ? event.stage : row.stage || (line.startsWith("[Swarm Studio inline]") ? "inline_illustration" : "")
        if (event.action === "provider-first-progress" && Number.isFinite(event.sinceDispatchMs)) row.first = event.sinceDispatchMs
        if (event.action === "provider-summary") {
          if (Number.isFinite(event.firstProgressMs)) row.first = event.firstProgressMs
          if (Number.isFinite(event.sinceDispatchMs)) row.total = event.sinceDispatchMs
          if (Number.isFinite(event.nativeLastProgressToSavedMs)) {
            row.tail = event.nativeLastProgressToSavedMs; row.tailSource = "Native"
          } else if (Number.isFinite(event.lastProgressToResultMs)) {
            row.tail = event.lastProgressToResultMs; row.tailSource = "Received"
          }
        }
        if (event.action === "native-provider-trace") {
          const starts = row.starts ||= {}
          const elapsed = Number.isFinite(event.providerElapsedMs) ? event.providerElapsedMs : event.hostElapsedMs
          const action = event.nativeAction
          if (Number.isFinite(elapsed)) {
            for (const [begin, end, column] of [["socket-cleanup-start", "socket-cleanup-complete", "socket"], ["image-fetch-start", "image-fetch-complete", "fetch"], ["host-persist-start", "host-persist-complete", "save"]] as const) {
              if (action === begin) starts[begin] = elapsed
              if (action === end && starts[begin] !== undefined) row[column] = Math.max(0, elapsed - starts[begin])
            }
          }
        }
        row.latest = (event.action === "native-provider-trace" ? event.nativeAction : event.action) + (event.action === "provider-summary" && typeof event.outcome === "string" ? ` · ${event.outcome}` : "")
        row.at = Number(event.atMs) || row.at
        attempts.set(attemptId, row)
      } catch { /* A malformed record must not prevent trace export. */ }
    }
    const table = this.get<HTMLElement>('[data-role="diagnostic-attempts"]'); table.replaceChildren()
    const duration = (ms?: number) => ms === undefined ? "—" : `${(ms / 1000).toFixed(2)} s`
    for (const [id, row] of [...attempts].sort((a,b) => b[1].at - a[1].at).slice(0,12)) {
      const tr = document.createElement("tr")
      for (const value of [`${row.stage || "attempt"} · ${id.slice(0,8)}`, duration(row.first), duration(row.total), row.tail === undefined ? "—" : `${row.tailSource} · ${duration(row.tail)}`, duration(row.socket), duration(row.fetch), duration(row.save), row.latest]) {
        const td = document.createElement("td"); td.textContent = value; tr.appendChild(td)
      }
      table.appendChild(tr)
    }
    if (!attempts.size) { const tr = document.createElement("tr"), td = document.createElement("td"); td.colSpan = 8; td.textContent = "No provider attempts captured yet."; tr.appendChild(td); table.appendChild(tr) }
  }
  private async copyDiagnosticTrace(): Promise<void> {
    if (!this.diagnosticLines.length) return
    try { await navigator.clipboard.writeText(this.diagnosticLines.join("\n") + "\n"); this.diagnosticExportStatus("Trace copied.") }
    catch {
      const raw = this.get<HTMLTextAreaElement>('[data-role="diagnostic-raw"]'); raw.focus(); raw.select()
      this.diagnosticExportStatus("Clipboard unavailable. Trace selected; copy it manually.")
    }
  }
  private saveDiagnosticTrace(): void {
    if (!this.diagnosticLines.length) return
    let url = ""
    try {
      url = URL.createObjectURL(new Blob([this.diagnosticLines.join("\n") + "\n"], { type: "text/plain;charset=utf-8" }))
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `lumiswarm-timing-${new Date().toISOString().replace(/[:.]/g,"-")}.txt`
      this.get<HTMLElement>('[data-settings-panel="diagnostics"]').appendChild(anchor); try { anchor.click() } finally { anchor.remove() }
      this.diagnosticExportStatus("Download requested. If your host blocks downloads, use Copy trace.")
    } catch { this.diagnosticExportStatus("Download unavailable. Use Copy trace or select the raw text.") }
    finally { if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1000) }
  }

  private stageDirectionStatus(text:string){const status=this.root.querySelector('[data-stage-direction-status]');if(status)status.textContent=text}
  private stageDirectionBusy(busy:boolean){for(const control of this.root.querySelectorAll<HTMLButtonElement|HTMLInputElement>('[data-stage-direction-body] button,[data-stage-direction-body] input,[data-stage-direction-reload]')){if(busy){control.dataset.stageWasDisabled=String(control.disabled);control.disabled=true}else if(control.dataset.stageWasDisabled!==undefined){control.disabled=control.dataset.stageWasDisabled==='true';delete control.dataset.stageWasDisabled}}}
  private sendStageDirection(type:string,data:Record<string,unknown>={}){
    if(this.stageDirectionRequest)return
    const id=createRequestId();this.stageDirectionRequest=id;this.stageDirectionBusy(true)
    this.stageDirectionStatus(type==='load_stage_direction'?'Loading Stage Direction…':'Saving Stage Direction…')
    this.stageDirectionTimer=window.setTimeout(()=>{if(this.stageDirectionRequest===id){this.stageDirectionRequest='';this.stageDirectionBusy(false);this.stageDirectionStatus('No response from Lumiverse. Reload before retrying.')}},12000)
    try{this.ctx.sendToBackend({type,requestId:id,...data})}catch{window.clearTimeout(this.stageDirectionTimer);this.stageDirectionRequest='';this.stageDirectionBusy(false);this.stageDirectionStatus('Could not contact Lumiverse. Reload to retry.')}
  }
  private loadStageDirectionSettings(){this.sendStageDirection('load_stage_direction')}
  private renderStageDirection(){
    const body=this.root.querySelector<HTMLElement>('[data-stage-direction-body]');if(!body)return
    const data=this.stageDirectionData;if(!data){body.textContent='No settings loaded.';return}
    if(this.stageDirectionScope==='chat'&&!data.chatId||this.stageDirectionScope==='cast'&&!data.groupId)this.stageDirectionScope='global'
    const scope=this.stageDirectionScope,owned=data[scope],config=cleanStageDirection(owned||(scope==='chat'?data.cast:null)||data.global)
    const segment=(key:string,title:string,options:[string,string][],current:string)=>`<fieldset class="ss-stage-segment"><legend>${title}</legend><div>${options.map(([value,label])=>`<label><input type="radio" name="stage-${key}" data-stage-field="${key}" value="${value}" ${value===current?'checked':''}><span>${label}</span></label>`).join('')}</div></fieldset>`
    const switches:[keyof StageDirectionConfig,string,string][]=[['scenery','Scenery','Saved locations, even without scene cards.'],['lighting','Lighting','Persistent time of day and mood.'],['weather','Atmosphere','Weather and environmental particles.'],['fx','Stage FX','One-shot expressive and physical effects.'],['generate','Generate missing backgrounds','May spend image generations. Requires a saved Cast.'],['continuity','Continuity reminder','Optional dynamic hint after history; may reduce cache reuse.']]
    body.innerHTML=`<section class="ss-config-section ss-stage-scope"><div class="ss-config-section-head"><strong>Stage Direction</strong><span>Independent story staging for every dialogue layout.</span></div><div class="ss-stage-scope-tabs" role="group" aria-label="Settings scope">${(['global','cast','chat'] as const).map(s=>`<button type="button" data-stage-scope="${s}" aria-pressed="${s===scope}" ${s==='cast'&&!data.groupId||s==='chat'&&!data.chatId?'disabled':''}>${s==='global'?'Global':s==='cast'?'This Cast':'This chat'}</button>`).join('')}</div><p class="ss-muted ss-tiny" data-stage-scope-caption></p></section>
    <section class="ss-config-section"><div class="ss-config-section-head"><strong>Direction capabilities</strong><span>Only the enabled instructions enter the protocol.</span></div>${switches.slice(0,5).map(([key,title,desc])=>`<label class="ss-stage-toggle"><span><strong>${title}</strong><small>${desc}</small></span><input type="checkbox" data-stage-field="${key}" ${config[key]?'checked':''}></label>`).join('')}${segment('frequency','Direction frequency',[['minimal','Minimal'],['natural','Natural'],['expressive','Expressive']],config.frequency)}</section>
    <section class="ss-config-section"><div class="ss-config-section-head"><strong>Prompt integration</strong><span>Off by default. Before history keeps the protocol prefix stable as chat grows.</span></div>${segment('mode','Injection mode',[['off','Disabled'],['auto','Automatic'],['macro','Macro']],config.mode)}<div data-stage-auto>${segment('position','Position',[['before','Before history'],['depth','At depth'],['after','After history']],config.position)}<label class="ss-stage-depth" data-stage-depth>Depth (history messages from end)<input type="number" min="0" max="100" data-stage-field="depth" value="${config.depth}"></label>${segment('role','Send as',[['system','System'],['user','User'],['assistant','Assistant']],config.role)}<label class="ss-stage-toggle"><span><strong>${switches[5][1]}</strong><small>${switches[5][2]}</small></span><input type="checkbox" data-stage-field="continuity" ${config.continuity?'checked':''}></label></div><div class="ss-stage-macros" data-stage-macro><p class="ss-muted ss-tiny">Place these in your preset. Macro mode disables automatic injection; put state near the end of history.</p>${['protocol','locations','state'].map(k=>`<button type="button" data-stage-copy="${k}"><code>{{swarm_stage_${k}}}</code><span>Copy</span></button>`).join('')}</div></section>
    <div class="ss-stage-save"><button type="button" data-stage-inherit ${scope==='global'||!owned?'hidden':''}>Use inherited settings</button><button type="button" data-stage-save>Save ${scope==='global'?'global':scope==='cast'?'Cast':'chat'} settings</button></div>`
    body.querySelector('[data-stage-scope-caption]')!.textContent=(scope==='cast'?data.groupName:scope==='chat'?'Current conversation':'All conversations')+' · '+(owned?'Saved settings':'Inheriting '+(scope==='chat'&&data.cast?'Cast':'global')+' settings. Save to create an override.')+(scope==='global'?' · Cast and chat overrides take precedence.':'')
    const read=()=>{const raw:Record<string,unknown>={...config};for(const field of body.querySelectorAll<HTMLInputElement>('[data-stage-field]')){const key=field.dataset.stageField!;if(field.type==='radio'&&!field.checked)continue;raw[key]=field.type==='checkbox'?field.checked:field.type==='number'?Number(field.value):field.value}return cleanStageDirection(raw)}
    const paint=()=>{const next=read();body.querySelector<HTMLElement>('[data-stage-auto]')!.hidden=next.mode!=='auto';body.querySelector<HTMLElement>('[data-stage-macro]')!.hidden=next.mode!=='macro';body.querySelector<HTMLElement>('[data-stage-depth]')!.hidden=next.position!=='depth';const generate=body.querySelector<HTMLInputElement>('[data-stage-field=generate]')!;generate.disabled=!next.scenery}
    for(const input of body.querySelectorAll<HTMLInputElement>('[data-stage-field]'))input.addEventListener('change',()=>{paint();this.stageDirectionStatus('Unsaved changes. Save before switching scope.')})
    for(const button of body.querySelectorAll<HTMLButtonElement>('[data-stage-scope]'))button.onclick=(event)=>{event.stopPropagation();this.stageDirectionScope=button.dataset.stageScope as typeof scope;this.renderStageDirection();this.stageDirectionStatus('Editing selected scope. Unsaved changes from the previous scope were discarded.')}
    for(const button of body.querySelectorAll<HTMLButtonElement>('[data-stage-copy]'))button.onclick=()=>{const value='{{swarm_stage_'+button.dataset.stageCopy+'}}';if(navigator.clipboard)void navigator.clipboard.writeText(value).then(()=>this.stageDirectionStatus('Macro copied.'),()=>this.stageDirectionStatus(value));else this.stageDirectionStatus(value)}
    const save=(inherit=false)=>{const active=this.ctx.getActiveChat?.()?.chatId;if(scope!=='global'&&active&&active!==data.chatId){this.stageDirectionStatus('The chat changed. Reload before saving.');return}this.sendStageDirection('save_stage_direction',{scope,chatId:data.chatId,groupId:data.groupId,config:read(),expected:owned,inherit})}
    body.querySelector<HTMLButtonElement>('[data-stage-save]')!.onclick=event=>{event.stopPropagation();save()};body.querySelector<HTMLButtonElement>('[data-stage-inherit]')!.onclick=event=>{event.stopPropagation();save(true)};paint()
  }

  private resetTagProtocol(): void {
    const input = this.get<HTMLTextAreaElement>('[data-role="tag-protocol-prompt"]')
    input.value = DEFAULT_SWARM_IMAGE_PROTOCOL_PROMPT
    input.focus()
    this.setRunStatus("Protocol editor reset to the Studio default. Save current to apply it.")
  }

  private saveTagProtocol(): void {
    const input = this.get<HTMLTextAreaElement>('[data-role="tag-protocol-prompt"]')
    const protocolPrompt = input.value.trim() || DEFAULT_SWARM_IMAGE_PROTOCOL_PROMPT
    input.value = protocolPrompt
    this.onBehaviorChange({ ...this.behavior, protocolPrompt })
    this.setRunStatus("Inline image protocol saved.")
  }

  private async copyTagProtocol(): Promise<void> {
    try {
      const family = this.behavior.tagPromptFamily
      await navigator.clipboard.writeText(swarmImageProtocolExample(family))
      this.setRunStatus(`${promptFamilyLabel(family)} image-tag protocol example copied.`)
    } catch {
      this.setRunStatus("The browser blocked clipboard access.", true)
    }
  }

  private acceptCharacterBaseTags(value: any): void {
    const source = value?.source === "studio" || value?.source === "lumiverse"
      ? value.source
      : "none"
    this.state.characterBaseTags = {
      characterId: String(value?.characterId || ""),
      characterName: String(value?.characterName || ""),
      tags: String(value?.tags || ""),
      source,
    }
    const editor = this.root.querySelector<HTMLElement>('[data-role="character-base-tags-editor"]')
    const input = this.root.querySelector<HTMLTextAreaElement>('[data-role="character-base-tags"]')
    const status = this.root.querySelector<HTMLElement>('[data-role="character-base-tags-status"]')
    const canEdit = Boolean(this.state.characterBaseTags.characterId && this.state.permissions?.characters !== false)
    if (editor) editor.setAttribute("aria-disabled", String(!canEdit))
    if (input) {
      input.disabled = !canEdit
      input.value = this.state.characterBaseTags.tags
    }
    for (const button of this.root.querySelectorAll<HTMLButtonElement>(
      '[data-action="save-character-base-tags"], [data-action="clear-character-base-tags"]',
    )) button.disabled = !canEdit
    if (status) {
      status.textContent = !canEdit
        ? "Open a character chat"
        : this.state.characterBaseTags.source === "studio"
          ? `${this.state.characterBaseTags.characterName || "Character"} · Studio`
          : this.state.characterBaseTags.source === "lumiverse"
            ? `${this.state.characterBaseTags.characterName || "Character"} · Lumiverse fallback`
            : `${this.state.characterBaseTags.characterName || "Character"} · not set`
    }
  }

  private saveCharacterBaseTags(): void {
    const state = this.state.characterBaseTags
    if (!state.characterId) {
      this.setRunStatus("Open a character chat before saving base tags.", true)
      return
    }
    const tags = this.get<HTMLTextAreaElement>('[data-role="character-base-tags"]').value
    this.send("set_character_base_tags", { characterId: state.characterId, tags })
    this.setRunStatus(`Saving base tags for ${state.characterName || "this character"}…`)
  }

  private clearCharacterBaseTags(): void {
    const state = this.state.characterBaseTags
    if (!state.characterId) return
    this.get<HTMLTextAreaElement>('[data-role="character-base-tags"]').value = ""
    this.send("set_character_base_tags", { characterId: state.characterId, tags: "" })
    this.setRunStatus(`Clearing Studio base tags for ${state.characterName || "this character"}…`)
  }

  private saveToken(): void {
    if (!this.state.connection) return
    const token = this.get<HTMLInputElement>('[data-role="metadata-token"]').value.trim()
    if (!token) {
      this.setRunStatus("Enter the swarm_token value before saving.", true)
      return
    }
    this.setRunStatus("Saving encrypted metadata token and testing SwarmUI…")
    this.send("save_metadata_token", { connectionId: this.state.connection.id, token })
  }

  private clearToken(): void {
    if (!this.state.connection) return
    this.setRunStatus("Clearing metadata token and retrying anonymously…")
    this.send("clear_metadata_token", { connectionId: this.state.connection.id })
  }

  private updateTokenStatus(): void {
    this.get<HTMLElement>('[data-role="token-status"]').textContent = this.state.hasMetadataToken
      ? "Encrypted token saved"
      : "Anonymous metadata"
  }

  private showMetadataError(message: string): void {
    const status = this.get<HTMLElement>('[data-role="metadata-error"]')
    status.hidden = !message
    status.textContent = message
  }

  private selectedCheckpointMetadata(): CheckpointMetadata | null {
    const select = this.get<HTMLSelectElement>('[data-role="model"]')
    const selected = normalizeModelName(select.value)
    if (!selected) return null
    return this.state.checkpoints.find((item) => normalizeModelName(item.name) === selected)
      || this.state.checkpoints.find((item) => {
        const candidate = normalizeModelName(item.name)
        return candidate.endsWith(selected) || selected.endsWith(candidate)
      })
      || null
  }

  private selectedModelFamily(): ModelFamily {
    const select = this.get<HTMLSelectElement>('[data-role="model"]')
    const option = select.selectedOptions[0]
    const checkpoint = this.selectedCheckpointMetadata()
    return inferModelFamily(
      checkpoint?.compatClass || "",
      checkpoint?.architecture || "",
      checkpoint?.title || "",
      checkpoint?.name || "",
      select.value,
      option?.textContent || "",
    )
  }

  private loraFamily(lora: LoraMetadata): ModelFamily {
    return inferModelFamily(
      lora.compatClass,
      lora.architecture,
      lora.name,
      lora.title,
      ...lora.tags,
    )
  }

  private isLoraCompatible(lora: LoraMetadata): boolean {
    const checkpoint = this.selectedCheckpointMetadata()
    const select = this.get<HTMLSelectElement>('[data-role="model"]')
    return modelSignalsCompatible(
      checkpoint?.compatClass || "",
      lora.compatClass,
      [
        checkpoint?.compatClass || "",
        checkpoint?.architecture || "",
        checkpoint?.title || "",
        checkpoint?.name || "",
        select.value,
        select.selectedOptions[0]?.textContent || "",
      ],
      [lora.compatClass, lora.architecture, lora.name, lora.title, ...lora.tags],
    )
  }

  private updateFamilyChip(): void {
    const checkpoint = this.selectedCheckpointMetadata()
    const family = this.selectedModelFamily()
    const exact = checkpoint?.compatClass || checkpoint?.architecture || ""
    this.get<HTMLElement>('[data-role="family-chip"]').textContent = exact
      ? `${familyLabel(family)} · ${exact}`
      : `${familyLabel(family)} · inferred`
  }

  private closeLoraSortMenu(): void {
    const menu = this.root.querySelector<HTMLElement>('[data-role="lora-sort-menu"]')
    const button = this.root.querySelector<HTMLButtonElement>('[data-role="lora-sort-button"]')
    if (menu) menu.hidden = true
    if (button) button.setAttribute("aria-expanded", "false")
  }

  private toggleLoraSortMenu(): void {
    const menu = this.get<HTMLElement>('[data-role="lora-sort-menu"]')
    const button = this.get<HTMLButtonElement>('[data-role="lora-sort-button"]')
    menu.hidden = !menu.hidden
    button.setAttribute("aria-expanded", String(!menu.hidden))
  }

  private selectLoraSort(value: string): void {
    const sort = value === "name" || value === "newest" ? value : "title"
    const select = this.get<HTMLSelectElement>('[data-role="lora-sort"]')
    select.value = sort
    const label = sort === "name" ? "Filename" : sort === "newest" ? "Newest" : "Title"
    const button = this.get<HTMLButtonElement>('[data-role="lora-sort-button"]')
    button.title = `Sort LoRAs: ${label}`
    button.setAttribute("aria-label", `Sort LoRAs: ${label}`)
    for (const choice of this.root.querySelectorAll<HTMLElement>('[data-action="select-lora-sort"]')) {
      choice.dataset.selected = String(choice.dataset.sortValue === sort)
    }
    this.closeLoraSortMenu()
    this.renderLoras()
    this.persistWorkspaceState()
  }

  private toggleLoraFolders(force?: boolean): void {
    this.loraFoldersOpen = force ?? !this.loraFoldersOpen
    const browser = this.get<HTMLElement>('[data-role="lora-browser"]')
    const sidebar = this.get<HTMLElement>('[data-role="lora-folder-sidebar"]')
    const toggle = this.get<HTMLButtonElement>('[data-role="lora-folder-toggle"]')
    browser.dataset.foldersOpen = String(this.loraFoldersOpen)
    sidebar.hidden = !this.loraFoldersOpen
    toggle.dataset.active = String(this.loraFoldersOpen)
    toggle.setAttribute("aria-expanded", String(this.loraFoldersOpen))
    if (this.loraFoldersOpen) this.renderLoraFolders()
    this.persistWorkspaceState()
  }

  private selectLoraFolder(value: string): void {
    this.selectedLoraFolder = value === "__all__" ? null : value === "__root__" ? "" : value
    if (window.matchMedia("(max-width: 720px)").matches) this.toggleLoraFolders(false)
    this.renderLoras()
    this.persistWorkspaceState()
  }

  private renderLoraFolders(): void {
    const tree = this.get<HTMLElement>('[data-role="lora-folder-tree"]')
    const counts = new Map<string, number>()
    let rootCount = 0
    for (const lora of this.state.loras) {
      const folder = loraFolderPath(lora.name)
      if (!folder) {
        rootCount += 1
        continue
      }
      const parts = folder.split("/")
      for (let index = 1; index <= parts.length; index += 1) {
        const path = parts.slice(0, index).join("/")
        counts.set(path, (counts.get(path) || 0) + 1)
      }
    }
    if (
      this.selectedLoraFolder !== null
      && this.selectedLoraFolder !== ""
      && !counts.has(this.selectedLoraFolder)
    ) this.selectedLoraFolder = null

    const treeKey = JSON.stringify([this.state.connection?.id, rootCount, [...counts], this.state.loras.length])
    if (this.folderTreeKey === treeKey) {
      for (const button of tree.querySelectorAll<HTMLElement>("[data-folder-path]")) {
        const selected = button.dataset.folderPath === (this.selectedLoraFolder === null ? "__all__" : this.selectedLoraFolder || "__root__")
        button.dataset.selected = String(selected)
        button.setAttribute("aria-selected", String(selected))
      }
      return
    }
    this.folderTreeKey = treeKey
    tree.replaceChildren()
    const addRow = (
      label: string,
      path: string | null,
      count: number,
      depth: number,
      kind: "all" | "root" | "folder",
    ) => {
      const button = element("button", "ss-lora-folder-row")
      button.type = "button"
      button.dataset.action = "select-lora-folder"
      button.dataset.folderPath = path === null ? "__all__" : path || "__root__"
      button.dataset.selected = String(this.selectedLoraFolder === path)
      button.dataset.kind = kind
      button.setAttribute("role", "treeitem")
      button.setAttribute("aria-selected", String(this.selectedLoraFolder === path))
      button.style.setProperty("--ss-folder-depth", String(depth))
      button.title = path === null ? "Show every LoRA" : path || "LoRAs stored at the model root"
      const icon = element("span")
      icon.innerHTML = kind === "all" ? FOLDER_TREE_ICON : FOLDER_ICON
      button.append(icon, element("span", "", label), element("small", "", String(count)))
      tree.appendChild(button)
    }

    addRow("All LoRAs", null, this.state.loras.length, 0, "all")
    if (rootCount || this.selectedLoraFolder === "") addRow("Root", "", rootCount, 0, "root")
    for (const [path, count] of [...counts].sort(([left], [right]) =>
      left.localeCompare(right, undefined, { sensitivity: "base", numeric: true })
    )) {
      const parts = path.split("/")
      addRow(parts.at(-1) || path, path, count, Math.max(0, parts.length - 1), "folder")
    }
  }

  private filteredLoras(): LoraMetadata[] {
    const query = this.get<HTMLInputElement>('[data-role="lora-search"]').value.trim().toLowerCase()
    const sort = this.get<HTMLSelectElement>('[data-role="lora-sort"]').value
    const compatibility = this.get<HTMLSelectElement>('[data-role="lora-filter"]').value
    const items = this.state.loras.filter((lora) => {
      if (this.selectedLoraFolder !== null) {
        const folder = loraFolderPath(lora.name)
        if (this.selectedLoraFolder === "") {
          if (folder) return false
        } else if (
          folder !== this.selectedLoraFolder
          && !folder.startsWith(`${this.selectedLoraFolder}/`)
        ) return false
      }
      if (compatibility === "compatible" && !this.isLoraCompatible(lora)) return false
      return matchesKeywordQuery(query, [
        lora.name,
        lora.title,
        lora.author,
        lora.description,
        lora.architecture,
        lora.className,
        lora.compatClass,
        lora.resolution,
        lora.license,
        lora.date,
        lora.usageHint,
        lora.triggerPhrase,
        lora.hash,
        this.loraFamily(lora),
        lora.local ? "local" : "remote",
        lora.tags,
      ])
    })
    return items.sort((a, b) => {
      if (sort === "newest") return (b.timeModified || b.timeCreated || 0) - (a.timeModified || a.timeCreated || 0)
      if (sort === "name") return a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
      return a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
    })
  }

  private renderLoras(): void {
    // Data may arrive while Generate or another Styles page is visible. Defer
    // library DOM work until it has a real viewport; never remount on navigation.
    if (this.studioView !== "styles") { this.lorasDirty = true; return }
    this.lorasDirty = false
    const grid = this.get<HTMLElement>('[data-role="lora-grid"]')
    this.renderLoraFolders()
    const filterKey = JSON.stringify([this.state.connection?.id, this.selectedLoraFolder,
      this.get<HTMLInputElement>('[data-role="lora-search"]').value,
      this.get<HTMLSelectElement>('[data-role="lora-sort"]').value,
      this.get<HTMLSelectElement>('[data-role="lora-filter"]').value, this.selectedModelFamily()])
    if (filterKey !== this.loraFilterKey) { this.loraPage = 0; grid.scrollTop = 0; this.loraFilterKey = filterKey }
    const items = this.state.connection ? this.filteredLoras() : []
    const pageCount = Math.max(1, Math.ceil(items.length / 60))
    this.loraPage = clamp(this.loraPage, 0, pageCount - 1)
    const visible = items.slice(this.loraPage * 60, (this.loraPage + 1) * 60)
    this.get<HTMLElement>('[data-role="lora-count"]').textContent = `${items.length} of ${this.state.loras.length} models`
    this.get<HTMLElement>('[data-role="lora-page-status"]').textContent = items.length ? `${this.loraPage * 60 + 1}–${this.loraPage * 60 + visible.length} of ${items.length}` : "0 models"
    this.get<HTMLButtonElement>('[data-action="lora-page-prev"]').disabled = this.loraPage === 0
    this.get<HTMLButtonElement>('[data-action="lora-page-next"]').disabled = this.loraPage >= pageCount - 1
    this.updateDockSummary()
    if (!this.previewObserver && typeof IntersectionObserver !== "undefined") {
      this.previewObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting || this.studioView !== "styles") continue
          const image = entry.target as HTMLImageElement
          const name = image.dataset.name || ""
          const previewRef = image.dataset.previewRef || ""
          this.previewObserver?.unobserve(image)
          if (!name || !previewRef || this.requestedPreviews.has(name)) continue
          this.requestedPreviews.add(name)
          this.send("preview", { connectionId: this.state.connection?.id, name, previewRef })
        }
      }, { root: grid, rootMargin: "120px" })
    }
    const wanted = new Set(visible.map(lora => lora.name))
    for (const [name, cached] of this.loraCards) {
      if (wanted.has(name)) continue
      const image = cached.node.querySelector<HTMLImageElement>("[data-preview-ref]")
      if (image) this.previewObserver?.unobserve(image)
      cached.node.remove()
      this.loraCards.delete(name)
    }
    for (const empty of grid.querySelectorAll(".ss-empty")) empty.remove()
    visible.forEach((lora, index) => {
      const signature = JSON.stringify([this.state.connection?.id, lora, this.isLoraCompatible(lora)])
      let cached = this.loraCards.get(lora.name)
      if (cached?.signature !== signature) {
        const image = cached?.node.querySelector<HTMLImageElement>("[data-preview-ref]")
        if (image) this.previewObserver?.unobserve(image)
        cached?.node.remove()
        cached = { signature, node: this.makeLoraCard(lora) }
        this.loraCards.set(lora.name, cached)
      }
      const node = cached!.node
      const pendingPreview = node.querySelector<HTMLImageElement>("img[data-preview-ref]")
      if (pendingPreview && !pendingPreview.getAttribute("src") && !this.requestedPreviews.has(lora.name)) this.previewObserver?.observe(pendingPreview)
      const add = node.querySelector<HTMLButtonElement>(".ss-add-button")!
      const inStack = this.state.stack.some(item => item.lora.name === lora.name)
      if (add.disabled !== inStack) {
        add.disabled = inStack
        add.textContent = inStack ? "Stacked" : "Add"
        add.classList.toggle("ss-button-primary", !inStack)
      }
      if (grid.children[index] !== node) grid.insertBefore(node, grid.children[index] || null)
    })
    if (!visible.length) grid.appendChild(element("div", "ss-empty", !this.state.connection
      ? "Choose a SwarmUI connection in Generate to load its LoRA library."
      : this.state.loras.length ? "No LoRAs match this folder and search. Try All model families or clear the search." : "No LoRA metadata was returned."))
  }

  private makeLoraCard(lora: LoraMetadata): HTMLElement {
    const card = element("article", "ss-lora-card")
    card.dataset.loraName = lora.name
    const title = lora.title || labelFromName(lora.name)
    card.title = title
    const preview = element("div", "ss-lora-preview")
    preview.appendChild(element("div", "ss-lora-placeholder", "◇"))
    const cached = this.previewCache.get(lora.name)
    if (cached || lora.previewRef) {
      const image = element("img")
      image.alt = `${title} preview`
      image.dataset.name = lora.name
      image.dataset.loraImage = lora.name
      if (lora.previewRef) image.dataset.previewRef = lora.previewRef
      preview.appendChild(image)
      if (cached) this.revealDecodedPreview(image, cached)
      else this.previewObserver?.observe(image)
    }
    const body = element("div", "ss-lora-body")
    body.appendChild(element("div", "ss-lora-title", title))
    const footer = element("div", "ss-lora-footer")
    const inStack = this.state.stack.some(item => item.lora.name === lora.name)
    const add = element("button", `ss-button ss-add-button${inStack ? "" : " ss-button-primary"}`, inStack ? "Stacked" : "Add")
    add.disabled = inStack
    add.addEventListener("click", () => this.addLora(lora))
    const more = element("button", "ss-icon-button ss-lora-more", "⋯")
    more.title = `Metadata for ${title}`
    more.setAttribute("aria-label", `Metadata for ${title}`)
    more.addEventListener("click", () => this.openLoraMetadata(lora))
    footer.append(add, more)
    body.appendChild(footer)
    card.append(preview, body)
    return card
  }

  private revealDecodedPreview(image: HTMLImageElement, dataUrl: string): void {
    const pending = this.previewLoads.get(image)
    if (pending?.url === dataUrl && pending.epoch === this.previewEpoch) return
    const load = { url: dataUrl, epoch: this.previewEpoch }
    this.previewLoads.set(image, load)
    const preload = document.createElement("img")
    preload.src = dataUrl
    void preload.decode().then(() => {
      // A connection change, newer response, removed card or disposal invalidates this decode.
      if (this.disposed || !image.isConnected || load.epoch !== this.previewEpoch || this.previewLoads.get(image) !== load) return
      if (image.getAttribute("src") !== dataUrl) image.src = dataUrl
      image.hidden = false
      image.dataset.loaded = "true"
    }).catch(() => {
      // Keep the placeholder (or previous decoded bitmap) instead of revealing a broken image.
      if (this.previewLoads.get(image) === load) this.previewLoads.delete(image)
    })
  }

  private updatePreviewImages(name: string, dataUrl: string): void {
    for (const image of this.root.querySelectorAll<HTMLImageElement>("[data-lora-image]")) {
      if (image.dataset.loraImage === name) this.revealDecodedPreview(image, dataUrl)
    }
  }

  private addLora(lora: LoraMetadata): void {
    if (this.state.stack.some((item) => item.lora.name === lora.name)) return
    this.state.stack.push({
      lora,
      weight: clamp(Number(lora.defaultWeight) || 1, -10, 10),
      enabled: true,
      useTrigger: false,
    })
    this.renderStack()
  }

  private toggleLoraDownloader(force?: boolean, focus = true): void {
    const search = this.get<HTMLInputElement>('[data-role="lora-search"]')
    const entry = this.get<HTMLElement>('[data-role="lora-download-entry"]')
    const shouldOpen = force ?? (entry.hidden === true)
    if (!shouldOpen && this.loraDownloadActive) {
      this.cancelLoraDownload()
      return
    }
    entry.hidden = !shouldOpen
    search.hidden = shouldOpen
    entry.closest(".ss-library-tools")?.classList.toggle("ss-download-open", shouldOpen)
    const toggle = this.get<HTMLButtonElement>('[data-action="toggle-lora-download"]')
    toggle.dataset.active = String(shouldOpen)
    toggle.querySelector("span")!.textContent = shouldOpen ? "Searching" : "Download"
    if (shouldOpen && focus) this.get<HTMLInputElement>('[data-role="lora-download-url"]').focus()
  }

  private startManualLoraDownload(): void {
    const url = this.get<HTMLInputElement>('[data-role="lora-download-url"]').value.trim()
    const name = this.get<HTMLInputElement>('[data-role="lora-download-name"]').value.trim()
    if (!url || !this.state.connection) {
      this.setLoraDownloadStatus(url ? "Choose a SwarmUI connection first." : "Paste a download URL first.", true)
      return
    }
    this.startLoraDownloadBatch([{ name, title: name, sourceUrl: url, weight: 1, enabled: true, useTrigger: false }])
  }

  private downloadSelectedMissingLoras(): void {
    const selected = [...this.root.querySelectorAll<HTMLInputElement>('[data-role="missing-lora-download"]:checked')]
      .map((input) => this.missingLoras[Number(input.dataset.index)])
      .filter((item): item is StackPresetItem => Boolean(item?.sourceUrl))
    if (!selected.length) {
      this.setLoraDownloadStatus("Select at least one LoRA with a source URL.", true)
      return
    }
    this.startLoraDownloadBatch(selected)
  }

  private startLoraDownloadBatch(items: StackPresetItem[]): void {
    if (!items.length) return
    if (!this.state.connection) {
      this.setLoraDownloadStatus("Choose a SwarmUI connection before downloading weights.", true)
      return
    }
    if (this.loraDownloadActive) {
      this.setLoraDownloadStatus("A LoRA download is already running. Cancel it before starting another.", true)
      return
    }
    this.loraDownloadActive = true
    this.setLoraDownloadStatus(`Preparing ${items.length === 1 ? items[0].title || labelFromName(items[0].name) : `${items.length} LoRA downloads`}…`, false, 0)
    this.loraDownloadRequestId = this.send("start_lora_download", {
      connectionId: this.state.connection.id,
      items: items.map((item) => ({
        url: item.sourceUrl,
        name: item.name,
        title: item.title || labelFromName(item.name),
      })),
    })
  }

  private cancelLoraDownload(): void {
    this.loraDownloadRequestId = ""
    if (this.loraDownloadActive) this.send("cancel_lora_download", { jobId: this.loraDownloadJobId })
    this.loraDownloadActive = false
    this.setLoraDownloadStatus("", false)
    this.toggleLoraDownloader(false)
  }

  private setLoraDownloadStatus(message: string, error = false, progress = 0): void {
    const bar = this.get<HTMLElement>('[data-role="lora-download-progress"]')
    bar.hidden = !message
    bar.style.setProperty("--ss-download-progress", `${Math.round(clamp(progress, 0, 1) * 100)}%`)
    bar.title = message
    const modalStatus = this.root.querySelector<HTMLElement>('[data-role="missing-lora-download-status"]')
    if (modalStatus) {
      modalStatus.textContent = message
      modalStatus.style.color = error ? "#ff8b96" : ""
    }
    const adapterStatus = this.root.querySelector<HTMLElement>('[data-role="anima-download-status"]')
    if (adapterStatus) adapterStatus.textContent = message
    const adapterButton = this.root.querySelector<HTMLButtonElement>('[data-action="download-anima-reference"]')
    if (adapterButton) adapterButton.disabled = this.loraDownloadActive
    if (message) this.setRunStatus(message, error)
  }

  private renderStack(): void {
    for (const role of ["stack-list", "generate-stack-list"]) {
      const list = this.get<HTMLElement>(`[data-role="${role}"]`)
      for (const child of [...list.children] as HTMLElement[]) {
        if (child.dataset.stackName ? !this.state.stack.some(item => item.lora.name === child.dataset.stackName) : this.state.stack.length > 0) child.remove()
      }
      this.state.stack.forEach((item, index) => {
        let row = [...list.children].find(child => (child as HTMLElement).dataset.stackName === item.lora.name) as HTMLElement | undefined
        if (!row) row = this.makeStackRow(item, index)
        const installed = Boolean(this.installedLora(item.lora.name))
        row.dataset.disabled = String(!item.enabled)
        row.dataset.missing = String(!installed)
        row.dataset.incompatible = String(installed && !this.isLoraCompatible(item.lora))
        const image = row.querySelector<HTMLImageElement>('.ss-stack-preview img')!
        const cached = this.previewCache.get(item.lora.name)
        if (cached) {
          this.revealDecodedPreview(image, cached)
          image.alt = `${item.lora.title || labelFromName(item.lora.name)} preview`
        } else {
          this.previewLoads.delete(image)
          delete image.dataset.loaded
          if (image.hasAttribute("src")) image.removeAttribute("src")
          image.hidden = true
          if (installed && item.lora.previewRef && !this.requestedPreviews.has(item.lora.name)) {
            this.requestedPreviews.add(item.lora.name)
            this.send("preview", { connectionId: this.state.connection?.id, name: item.lora.name, previewRef: item.lora.previewRef })
          }
        }
        const weight = row.querySelector<HTMLInputElement>('.ss-stack-weight')!
        if (weight.value !== String(item.weight)) weight.value = String(item.weight)
        row.querySelector<HTMLElement>('.ss-stack-name strong')!.textContent = item.lora.title || labelFromName(item.lora.name)
        if (list.children[index] !== row) list.insertBefore(row, list.children[index] || null)
      })
      if (!this.state.stack.length && !list.firstElementChild) list.appendChild(element("div", "ss-empty", "Add LoRAs from the library."))
    }
    this.patchLoraStackButtons()
    const enabled = this.state.stack.filter((item) => item.enabled).length
    this.get<HTMLElement>('[data-role="stack-count"]').textContent = `${enabled} enabled · ${this.state.stack.length} stacked`
    this.get<HTMLButtonElement>('[data-action="clear-stack"]').disabled = this.state.stack.length === 0
    this.get<HTMLElement>('[data-role="command-stack-summary"]').textContent = enabled
      ? `${enabled} LoRA${enabled === 1 ? "" : "s"} enabled`
      : "No LoRAs enabled"
    this.get<HTMLElement>('[data-role="generate-stack-count"]').textContent = `${enabled} enabled`
    this.updateDockSummary()
    this.updateTriggerSummary()
  }

  private patchLoraStackButtons(): void {
    const names = new Set(this.state.stack.map(item => item.lora.name))
    for (const [name, entry] of this.loraCards) {
      const button = entry.node.querySelector<HTMLButtonElement>(".ss-add-button")
      if (!button) continue
      const inStack = names.has(name)
      if (button.disabled !== inStack) {
        button.disabled = inStack
        button.textContent = inStack ? "Stacked" : "Add"
        button.classList.toggle("ss-button-primary", !inStack)
      }
    }
  }

  private makeStackRow(item: StackItem, index: number): HTMLElement {
    const key = item.lora.name
    const currentItem = () => this.state.stack.find(entry => entry.lora.name === key) || item
    const currentIndex = () => this.state.stack.findIndex(entry => entry.lora.name === key)
    const row = element("div", "ss-stack-row")
    row.dataset.stackName = key
    row.dataset.disabled = String(!item.enabled)
    const installed = Boolean(this.installedLora(key))
    row.dataset.missing = String(!installed)
    row.dataset.incompatible = String(installed && !this.isLoraCompatible(item.lora))

    const drag = element("button", "ss-icon-button ss-stack-drag", "⠿")
    drag.type = "button"
    drag.title = "Drag to reorder · arrow keys also supported"
    drag.setAttribute("aria-label", `Reorder ${item.lora.title || labelFromName(key)}. Drag or use the up and down arrow keys.`)
    drag.addEventListener("pointerdown", event => {
      if (event.pointerType === "mouse" && event.button !== 0) return
      event.preventDefault()
      drag.setPointerCapture(event.pointerId)
      const from = currentIndex(), startY = event.clientY
      let active = false, destination = from
      const rows = () => [...(row.parentElement?.querySelectorAll<HTMLElement>(".ss-stack-row") || [])]
      const move = (pointer: PointerEvent) => {
        if (!active && Math.abs(pointer.clientY - startY) < 5) return
        active = true
        row.classList.add("ss-stack-dragging")
        const list = rows()
        destination = list.findIndex(node => pointer.clientY < node.getBoundingClientRect().top + node.getBoundingClientRect().height / 2)
        if (destination < 0) destination = list.length - 1
        list.forEach((node, n) => node.classList.toggle("ss-stack-drop-target", n === destination && n !== from))
      }
      const finish = (pointer: PointerEvent, cancelled: boolean) => {
        drag.removeEventListener("pointermove", move)
        drag.removeEventListener("pointerup", up)
        drag.removeEventListener("pointercancel", cancel)
        if (drag.hasPointerCapture(pointer.pointerId)) drag.releasePointerCapture(pointer.pointerId)
        row.classList.remove("ss-stack-dragging")
        rows().forEach(node => node.classList.remove("ss-stack-drop-target"))
        if (!cancelled && active && from >= 0 && destination !== from) this.moveStack(from, destination - from)
      }
      const up = (pointer: PointerEvent) => finish(pointer, false)
      const cancel = (pointer: PointerEvent) => finish(pointer, true)
      drag.addEventListener("pointermove", move)
      drag.addEventListener("pointerup", up)
      drag.addEventListener("pointercancel", cancel)
    })
    drag.addEventListener("keydown", event => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
      event.preventDefault()
      const before = currentIndex()
      if (before < 0 || (event.key === "ArrowUp" && before === 0) || (event.key === "ArrowDown" && before === this.state.stack.length - 1)) return
      this.moveStack(before, event.key === "ArrowUp" ? -1 : 1)
      const target = this.get<HTMLElement>('[data-role="stack-list"]')
        .querySelectorAll<HTMLButtonElement>(".ss-stack-drag")[before + (event.key === "ArrowUp" ? -1 : 1)]
      target?.focus({ preventScroll: true })
    })

    const preview = element("div", "ss-stack-preview")
    const image = element("img")
    image.dataset.loraImage = key
    image.alt = ""
    image.hidden = true
    preview.appendChild(image)
    const name = element("div", "ss-stack-name")
    const label = item.lora.title || labelFromName(key)
    name.appendChild(element("strong", "", label))
    name.title = `${label}\n${key}`
    const weight = element("input", "ss-input ss-stack-weight") as HTMLInputElement
    weight.type = "number"
    weight.min = "-10"
    weight.max = "10"
    weight.step = "0.05"
    weight.value = String(item.weight)
    weight.title = "LoRA weight"
    weight.setAttribute("aria-label", `Weight for ${label}`)
    weight.addEventListener("change", () => {
      currentItem().weight = clamp(numberValue(weight, currentItem().weight), -10, 10)
      weight.value = String(currentItem().weight)
      this.renderStack()
    })
    const actions = element("div", "ss-stack-actions")
    const more = element("button", "ss-icon-button ss-stack-more", "⋯")
    more.type = "button"
    more.title = "LoRA metadata and options"
    more.setAttribute("aria-label", `Details and options for ${label}`)
    more.addEventListener("click", () => this.openLoraMetadata(currentItem().lora, key))
    actions.appendChild(more)
    row.append(drag, preview, name, weight, actions)
    return row
  }

  private moveStack(index: number, direction: number): void {
    const target = index + direction
    if (index < 0 || target < 0 || target >= this.state.stack.length) return
    const [item] = this.state.stack.splice(index, 1)
    this.state.stack.splice(target, 0, item)
    this.renderStack()
    const status = this.root.querySelector<HTMLElement>('[data-role="lora-order-status"]')
    if (status) status.textContent = `${item.lora.title || labelFromName(item.lora.name)} moved to ${target + 1} of ${this.state.stack.length}`
  }

  private openLoraMetadata(lora: LoraMetadata, stackKey?: string): void {
    const layer = this.get<HTMLElement>('[data-role="lora-meta-layer"]')
    const dialog = this.get<HTMLElement>('[data-role="lora-meta-dialog"]')
    dialog.replaceChildren()
    const head = element("header", "ss-lora-meta-header")
    head.appendChild(element("strong", "", lora.title || labelFromName(lora.name)))
    const close = element("button", "ss-icon-button", "×")
    close.title = "Close LoRA metadata"
    close.setAttribute("aria-label", "Close LoRA metadata")
    close.addEventListener("click", () => { layer.hidden = true })
    head.appendChild(close)
    const info = element("dl", "ss-lora-meta-grid")
    const pairs: Array<[string,string]> = [
      ["File", lora.name],
      ["Author", lora.author || "Unknown"],
      ["Architecture", lora.architecture || "Unknown"],
      ["Compatibility", lora.compatClass || "Not specified"],
      ["Trigger", lora.triggerPhrase || "None"],
      ["Tags", lora.tags.join(", ") || "None"],
      ["Default weight", lora.defaultWeight.toFixed(2)],
      ["Description", lora.description || lora.usageHint || "No description provided"],
    ]
    for (const [label, value] of pairs) {
      const field = element("dd", "", value)
      if (label === "Description") {
        const template = document.createElement("template")
        template.innerHTML = value
        const appendDescription = (source: Node, target: Node): void => {
          for (const child of source.childNodes) {
            if (child.nodeType === window.Node.TEXT_NODE) {
              target.appendChild(document.createTextNode(child.textContent || ""))
            } else if (child.nodeType === window.Node.ELEMENT_NODE && !["SCRIPT", "STYLE"].includes(child.nodeName)) {
              if (["P", "BR", "STRONG", "B", "EM", "I", "UL", "OL", "LI", "CODE", "BLOCKQUOTE"].includes(child.nodeName)) {
                const formatted = document.createElement(child.nodeName)
                appendDescription(child, formatted)
                target.appendChild(formatted)
              } else appendDescription(child, target)
            }
          }
        }
        field.replaceChildren()
        appendDescription(template.content, field)
      }
      info.append(element("dt", "", label), field)
    }
    dialog.append(head, info)
    const controls = element("div", "ss-lora-meta-controls")
    if (stackKey) {
      const item = () => this.state.stack.find(entry => entry.lora.name === stackKey)
      for (const [caption, property] of [["Enabled", "enabled"], ["Use trigger", "useTrigger"]] as const) {
        const field = element("label", "ss-lora-meta-toggle")
        const input = element("input") as HTMLInputElement
        input.type = "checkbox"
        input.checked = Boolean(item()?.[property])
        input.disabled = property === "useTrigger" && !lora.triggerPhrase
        input.addEventListener("change", () => { const found = item(); if (!found) return; found[property] = input.checked; this.renderStack() })
        field.append(input, document.createTextNode(caption))
        controls.appendChild(field)
      }
      const remove = element("button", "ss-button ss-button-danger", "Remove from stack")
      remove.addEventListener("click", () => { const index = this.state.stack.findIndex(entry => entry.lora.name === stackKey); if (index >= 0) { this.state.stack.splice(index,1); this.renderStack() } layer.hidden = true })
      controls.appendChild(remove)
    } else {
      const add = element("button", "ss-button ss-button-primary", "Add to stack")
      const inStack = () => this.state.stack.some(entry => entry.lora.name === lora.name)
      add.disabled = inStack()
      add.addEventListener("click", () => { this.addLora(lora); layer.hidden = true })
      controls.appendChild(add)
    }
    dialog.appendChild(controls)
    layer.onclick = event => { if (event.target === layer) layer.hidden = true }
    layer.hidden = false
    close.focus({ preventScroll: true })
  }

  private updateDockSummary(): void {
    const target = this.root.querySelector<HTMLElement>('[data-role="dock-summary"]')
    if (!target) return
    target.textContent = `${this.state.loras.length} models · ${this.state.stack.length} stacked`
  }

  private renderStackPresets(): void {
    this.renderStyleOptions()
    for (const select of this.root.querySelectorAll<HTMLSelectElement>(
      '[data-role="stack-preset"], [data-role="mobile-stack-preset"]',
    )) {
      const selected = select.value
      select.replaceChildren()
      const placeholder = element("option", "", this.state.stackPresets.length ? "Saved stacks…" : "No saved stacks")
      placeholder.value = ""
      select.appendChild(placeholder)
      for (const preset of this.state.stackPresets) {
        const option = element("option", "", `${preset.name} · ${preset.items.length}`)
        option.value = preset.id
        select.appendChild(option)
      }
      if (selected && this.state.stackPresets.some((preset) => preset.id === selected)) {
        select.value = selected
      }
    }
    this.updatePresetButtons()
  }

  private setStackPresetSelection(presetId: string): void {
    for (const select of this.root.querySelectorAll<HTMLSelectElement>(
      '[data-role="stack-preset"], [data-role="mobile-stack-preset"]',
    )) {
      select.value = [...select.options].some((option) => option.value === presetId) ? presetId : ""
    }
    this.updatePresetButtons()
  }

  private updatePresetButtons(): void {
    const selected = Boolean(this.get<HTMLSelectElement>('[data-role="stack-preset"]').value)
    this.get<HTMLButtonElement>('[data-action="load-stack"]').disabled = !selected
    this.get<HTMLButtonElement>('[data-action="delete-stack"]').disabled = !selected
  }

  private saveStackPreset(): void {
    if (!this.state.stack.length) {
      this.setRunStatus("Add at least one LoRA before saving a stack.", true)
      return
    }
    const select = this.get<HTMLSelectElement>('[data-role="stack-preset"]')
    const existing = this.state.stackPresets.find((preset) => preset.id === select.value)
    const name = window.prompt("Save LoRA stack as", existing?.name || "")
    if (!name?.trim()) return
    this.send("save_stack_preset", {
      preset: {
        id: existing?.id || "",
        name: name.trim(),
        items: this.state.stack.map((item) => ({
          name: item.lora.name,
          title: item.lora.title,
          weight: item.weight,
          enabled: item.enabled,
          useTrigger: item.useTrigger,
          sourceUrl: item.lora.sourceUrl,
        })),
      },
    })
    this.setRunStatus(`Saving LoRA stack “${name.trim()}”…`)
  }

  private loadStackPreset(requestedPresetId?: string, announce = true): void {
    const presetId = requestedPresetId || this.get<HTMLSelectElement>('[data-role="stack-preset"]').value
    const preset = this.state.stackPresets.find((item) => item.id === presetId)
    if (!preset) return
    this.state.stack = preset.items.map((item) => {
      const lora = this.installedLora(item.name) || manualLora(item.name, item.title, item.sourceUrl)
      return {
        lora,
        weight: clamp(Number(item.weight) || 1, -10, 10),
        enabled: item.enabled !== false,
        useTrigger: Boolean(item.useTrigger && lora.triggerPhrase),
      }
    })
    this.setStackPresetSelection(preset.id)
    this.renderStack()
    this.scheduleStudioProfileSync()
    if (announce) this.setRunStatus(`Loaded LoRA stack “${preset.name}”.`)
  }

  private stackName(): string {
    const selectedId = this.get<HTMLSelectElement>('[data-role="stack-preset"]').value
    return this.state.stackPresets.find((preset) => preset.id === selectedId)?.name || "Swarm Studio stack"
  }

  private stackExportItems(): StackPresetItem[] {
    return this.state.stack.map((item) => ({
      name: item.lora.name,
      title: item.lora.title,
      weight: clamp(Number(item.weight) || 1, -10, 10),
      enabled: item.enabled,
      useTrigger: Boolean(item.useTrigger),
      sourceUrl: safeHttpUrl(item.lora.sourceUrl),
    }))
  }

  private exportStack(): void {
    if (!this.state.stack.length) {
      this.setRunStatus("Add at least one LoRA before exporting a stack.", true)
      return
    }
    const name = this.stackName()
    downloadJson({
      version: 1,
      type: "swarm_studio_lora_stack",
      exported_at: Math.floor(Date.now() / 1000),
      stack: { name, items: this.stackExportItems() },
    }, `${name}-swarm-studio.json`)
    this.setRunStatus(`Exported LoRA stack “${name}”.`)
  }

  private async applyLumiverseStack(): Promise<void> {
    const enabled = this.state.stack.filter((item) => item.enabled)
    if (!enabled.length) {
      this.setRunStatus("Enable at least one LoRA before applying this stack to Lumiverse Image Gen.", true)
      return
    }
    const name = this.stackName()
    const baseTags = enabled
      .filter((item) => item.useTrigger && item.lora.triggerPhrase)
      .map((item) => item.lora.triggerPhrase.trim())
      .filter(Boolean)
      .join(", ")
    const button = this.get<HTMLButtonElement>('[data-action="apply-lumi-stack"]')
    button.disabled = true
    this.setRunStatus(`Applying “${name}” to Lumiverse Image Gen…`)
    try {
      const exportResponse = await fetch("/api/v1/image-gen/export", {
        method: "POST",
        credentials: "include",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          include_settings: true,
          include_presets: false,
          include_connections: false,
          include_parameters: false,
        }),
      })
      const exported = await exportResponse.json().catch(() => ({}))
      if (!exportResponse.ok) throw new Error(String(exported?.error || `Could not read Lumiverse Image Gen settings (${exportResponse.status}).`))
      const existing = Array.isArray(exported?.settings?.loraPresets) ? exported.settings.loraPresets : []
      const sameName = existing.find((preset: any) => String(preset?.name || "").trim().toLowerCase() === name.trim().toLowerCase())
      const id = String(sameName?.id || `swarm-studio-${createRequestId()}`)
      const nextPreset = {
        id,
        name,
        loras: enabled.map((item) => ({
          lora_name: item.lora.name,
          weight_model: clamp(Number(item.weight) || 1, -10, 10),
          weight_clip: clamp(Number(item.weight) || 1, -10, 10),
        })),
        ...(baseTags ? { base_tags: baseTags } : {}),
      }
      const merged = existing.filter((preset: any) => String(preset?.id || "") !== id && String(preset?.name || "").trim().toLowerCase() !== name.trim().toLowerCase())
      merged.push(nextPreset)
      const importResponse = await fetch("/api/v1/image-gen/import", {
        method: "POST",
        credentials: "include",
        headers: { "Accept": "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({
          version: 1,
          type: "lumiverse_image_gen_config",
          exported_at: Math.floor(Date.now() / 1000),
          settings: { loraPresets: merged, activeLoraPresetId: id },
        }),
      })
      const imported = await importResponse.json().catch(() => ({}))
      if (!importResponse.ok) throw new Error(String(imported?.error || `Lumiverse rejected the stack (${importResponse.status}).`))
      this.setRunStatus(`Applied and activated “${name}” in Lumiverse Image Gen. Reopen the native tab if it was already open so it reloads the saved settings.`)
    } catch (error) {
      this.setRunStatus(error instanceof Error ? error.message : "Could not apply this stack to Lumiverse Image Gen.", true)
    } finally {
      button.disabled = false
    }
  }

  private importedStackPayload(payload: unknown): { name: string; items: StackPresetItem[] } {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("The selected file is not a JSON object.")
    }
    const record = payload as Record<string, any>
    let name = "Imported LoRA stack"
    let rawItems: any[] = []
    if (record.type === "swarm_studio_lora_stack") {
      const stack = record.stack && typeof record.stack === "object" ? record.stack : {}
      name = String(stack.name || name).trim().slice(0, 80) || name
      rawItems = Array.isArray(stack.items) ? stack.items : []
    } else {
      const settings = record.settings && typeof record.settings === "object" ? record.settings : record
      const presets = Array.isArray(settings.loraPresets)
        ? settings.loraPresets
        : Array.isArray(record.loraPresets)
          ? record.loraPresets
          : []
      const activeId = String(settings.activeLoraPresetId || record.activeLoraPresetId || "")
      const loraPreset = presets.find((preset: any) => String(preset?.id || "") === activeId) || presets[0]
        || (Array.isArray(record.loras) ? record : null)
      if (loraPreset) {
        name = String(loraPreset.name || name).trim().slice(0, 80) || name
        rawItems = Array.isArray(loraPreset.loras) ? loraPreset.loras : []
      } else if (Array.isArray(record.items)) {
        name = String(record.name || name).trim().slice(0, 80) || name
        rawItems = record.items
      }
    }
    if (!rawItems.length) throw new Error("No LoRAs were found in that stack or Lumiverse Image Gen config.")
    const items = rawItems.slice(0, 64).map((raw, index): StackPresetItem => {
      const nameValue = String(raw?.name || raw?.lora_name || "").trim().slice(0, 500)
      if (!nameValue) throw new Error(`LoRA entry ${index + 1} is missing its filename.`)
      const weightValue = Number(raw?.weight ?? raw?.weight_model)
      return {
        name: nameValue,
        title: String(raw?.title || "").trim().slice(0, 200),
        weight: Number.isFinite(weightValue) ? clamp(weightValue, -10, 10) : 1,
        enabled: raw?.enabled !== false,
        useTrigger: Boolean(raw?.useTrigger),
        sourceUrl: safeHttpUrl(raw?.sourceUrl || raw?.source_url || raw?.civitai_url),
      }
    })
    return { name, items }
  }

  private async importStackFile(file: File): Promise<void> {
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("Stack files must be 2 MB or smaller.")
      const imported = this.importedStackPayload(JSON.parse(await file.text()))
      this.state.stack = imported.items.map((item) => {
        const lora = this.installedLora(item.name) || manualLora(item.name, item.title, item.sourceUrl)
        return {
          lora,
          weight: item.weight,
          enabled: item.enabled,
          useTrigger: Boolean(item.useTrigger && lora.triggerPhrase),
        }
      })
      this.missingLoras = imported.items.filter((item) => !this.installedLora(item.name))
      this.renderStack()
      this.scheduleStudioProfileSync()
      this.setRunStatus(`Imported “${imported.name}” with ${imported.items.length} LoRA${imported.items.length === 1 ? "" : "s"}.`)
      if (this.missingLoras.length) this.showMissingLoras()
    } catch (error) {
      this.setRunStatus(error instanceof Error ? error.message : "Could not import that LoRA stack.", true)
    }
  }

  private normalizedLoraName(name: string): string {
    return String(name || "")
      .trim()
      .replace(/^<lora:/i, "")
      .replace(/:[+-]?(?:\d+(?:\.\d*)?|\.\d+)>$/i, "")
      .replace(/>$/, "")
      .replace(/\\/g, "/")
      .replace(/^\/+/, "")
      .toLowerCase()
  }

  private loraNameParts(name: string): { full: string; stem: string; base: string; baseStem: string } {
    const full = this.normalizedLoraName(name)
    const stem = full.replace(/\.(?:safetensors|ckpt|pt|pth|bin)$/i, "")
    const base = full.split("/").pop() || full
    const baseStem = base.replace(/\.(?:safetensors|ckpt|pt|pth|bin)$/i, "")
    return { full, stem, base, baseStem }
  }

  private loraMatchScore(left: string, right: string): number {
    const a = this.loraNameParts(left)
    const b = this.loraNameParts(right)
    if (!a.full || !b.full) return 0
    if (a.full === b.full) return 100
    if (a.stem === b.stem) return 80
    if (a.base === b.base) return 60
    if (a.baseStem === b.baseStem) return 40
    return 0
  }

  private sameLoraName(left: string, right: string): boolean {
    return this.loraMatchScore(left, right) > 0
  }

  private installedLora(name: string): LoraMetadata | null {
    let bestScore = 0
    let best: LoraMetadata[] = []
    for (const item of this.state.loras) {
      const score = this.loraMatchScore(name, item.name)
      if (score > bestScore) {
        bestScore = score
        best = [item]
      } else if (score > 0 && score === bestScore) {
        best.push(item)
      }
    }
    return bestScore > 0 && best.length === 1 ? best[0] : null
  }

  private showMissingLoras(): void {
    this.mountDeferredSurface("missing-lora-modal")
    const list = this.get<HTMLElement>('[data-role="missing-lora-list"]')
    list.replaceChildren()
    this.missingLoras.forEach((item, index) => {
      const row = element("div", "ss-missing-lora-row")
      const select = element("input") as HTMLInputElement
      select.type = "checkbox"
      select.dataset.role = "missing-lora-download"
      select.dataset.index = String(index)
      const details = element("div")
      details.append(element("strong", "", item.title || labelFromName(item.name)), element("span", "", item.name))
      const sourceUrl = safeHttpUrl(item.sourceUrl)
      select.checked = Boolean(sourceUrl)
      select.disabled = !sourceUrl
      row.append(select, details)
      if (sourceUrl) {
        const link = element("a", "", "Source ↗") as HTMLAnchorElement
        link.href = sourceUrl
        link.target = "_blank"
        link.rel = "noopener noreferrer"
        row.appendChild(link)
      } else {
        row.appendChild(element("span", "", "No source URL"))
      }
      list.appendChild(row)
    })
    this.setLoraDownloadStatus("", false)
    this.get<HTMLElement>('[data-role="missing-lora-modal"]').hidden = false
  }

  private closeMissingLoras(): void {
    const modal = this.root.querySelector<HTMLElement>('[data-role="missing-lora-modal"]')
    if (modal) modal.hidden = true
  }

  private async copyMissingLoras(): Promise<void> {
    if (!this.missingLoras.length) return
    const text = this.missingLoras
      .map((item) => `${item.name}${safeHttpUrl(item.sourceUrl) ? `\t${safeHttpUrl(item.sourceUrl)}` : ""}`)
      .join("\n")
    try {
      await navigator.clipboard.writeText(text)
      this.setRunStatus("Missing LoRA filenames and source links copied for SwarmUI’s Model Downloader.")
    } catch {
      this.setRunStatus("The browser blocked clipboard access.", true)
    }
  }

  private deleteStackPreset(): void {
    const select = this.get<HTMLSelectElement>('[data-role="stack-preset"]')
    const preset = this.state.stackPresets.find((item) => item.id === select.value)
    if (!preset || !window.confirm(`Delete saved LoRA stack “${preset.name}”?`)) return
    this.send("delete_stack_preset", { presetId: preset.id })
    this.setRunStatus(`Deleting LoRA stack “${preset.name}”…`)
  }

  private async saveNativePrompts(character: boolean): Promise<void> {
    if (!this.nativeImageGenReady || this.nativeSavePending) return
    const binding = this.activeVisualFolder()?.binding
    if (character && !binding) return
    const look = binding?.looks.find(item => item.id === binding.activeLookId)
    if (character && binding?.activeLookId && !look) { this.setRunStatus("The active look no longer exists.", true); return }
    this.nativeSavePending = true
    try {
      const style = this.selectedRenderStyle()
      const result = await upsertStudioNativePreset({ kind: character ? "character" : "main", characterId: binding?.characterId,
        lookId: character ? look?.id : undefined, name: character ? `Studio character · ${this.activeVisualFolder()?.name} · ${look?.name || "base"}` : "Studio Image Gen",
        prompt: character ? [binding?.positivePrompt, look?.outfitPrompt, style?.positiveAppend].filter(Boolean).join(", ") : this.get<HTMLTextAreaElement>('[data-role="positive"]').value,
        negativePrompt: character ? [binding?.negativePrompt, look?.negativePrompt, style?.negativeAppend].filter(Boolean).join(", ") : this.get<HTMLTextAreaElement>('[data-role="negative"]').value })
      if (!this.disposed) this.setRunStatus(`Saved native prompt preset. Renderer settings remain in Studio.${result.warnings.length ? " " + result.warnings.join("; ") : ""}`)
    } catch (error) {
      if (!this.disposed) this.setRunStatus(error instanceof Error ? error.message : String(error), true)
    } finally { this.nativeSavePending = false }
  }

  private recipeEditorMarkup(prefix: string): string {
    return `<details class="ss-lookbook-advanced"><summary>Advanced settings</summary><div class="ss-style-editor ss-lookbook-recipe"><label class="ss-lookbook-style-pick">Render Style<select class="ss-select" data-role="${prefix}-recipe-style"></select></label>${["width", "height", "steps", "cfg", "sampler", "scheduler"].map(key => `<label>${key === "cfg" ? "CFG" : key[0].toUpperCase() + key.slice(1)}<input class="ss-input" data-role="${prefix}-recipe-${key}" placeholder="Inherit" ${["sampler", "scheduler"].includes(key) ? "" : 'type="number" step="any"'}></label>`).join("")}</div></details>`
  }

  private populateRecipeEditor(prefix: string, target: { generationRecipe?: GenerationRecipe; styleId?: string } | null | undefined): void {
    const select = this.get<HTMLSelectElement>(`[data-role="${prefix}-recipe-style"]`)
    select.replaceChildren()
    const choices = [{ id: "", name: "Inherit Style" }, ...this.renderStyles]
    if (target?.styleId && !choices.some(item => item.id === target.styleId)) choices.push({ id: target.styleId, name: "Reference missing" })
    for (const item of choices) { const option = element("option", "", item.name); option.value = item.id; select.appendChild(option) }
    select.value = target?.styleId || ""
    const recipe = sanitizeGenerationRecipe(target?.generationRecipe) as Record<string, unknown>
    for (const key of ["width", "height", "steps", "cfg", "sampler", "scheduler"]) this.get<HTMLInputElement>(`[data-role="${prefix}-recipe-${key}"]`).value = String(recipe[key] ?? "")
    this.updateRecipeSummary()
  }

  private readRecipeEditor(prefix: string): { generationRecipe: GenerationRecipe; styleId: string } {
    const recipe: Record<string, unknown> = {}
    for (const key of ["width", "height", "steps", "cfg", "sampler", "scheduler"]) {
      const value = this.get<HTMLInputElement>(`[data-role="${prefix}-recipe-${key}"]`).value
      if (value !== "") recipe[key] = ["sampler", "scheduler"].includes(key) ? value : Number(value)
    }
    return { generationRecipe: sanitizeGenerationRecipe(recipe), styleId: this.get<HTMLSelectElement>(`[data-role="${prefix}-recipe-style"]`).value }
  }

  private captureStableSettings(): StudioGenerationDefaults {
    const recipe: Record<string, unknown> = {}
    for (const key of ["width", "height", "steps", "cfg", "sampler", "scheduler"]) {
      const value = this.get<HTMLInputElement>(`[data-role="${key}"]`).value
      recipe[key] = ["sampler", "scheduler"].includes(key) ? value : Number(value)
    }
    return { version: 1, ...sanitizeGenerationRecipe(recipe), checkpoint: this.get<HTMLSelectElement>('[data-role="model"]').value }
  }

  private applyStableSettings(value: unknown): void {
    const settings = sanitizeStudioDefaults(value)
    if (!settings) return
    for (const [key, value] of Object.entries(sanitizeGenerationRecipe(settings))) {
      const input = this.get<HTMLInputElement | HTMLSelectElement>(`[data-role="${key}"]`)
      if (input instanceof HTMLSelectElement && ![...input.options].some(option => option.value === String(value))) {
        const option = element("option", "", String(value)); option.value = String(value); input.appendChild(option)
      }
      input.value = String(value)
    }
    if (settings.checkpoint) {
      const select = this.get<HTMLSelectElement>('[data-role="model"]')
      if (![...select.options].some(option => option.value === settings.checkpoint)) {
        const option = element("option", "", settings.checkpoint); option.value = settings.checkpoint; select.appendChild(option)
      }
      select.value = settings.checkpoint
    }
    this.setDimensions(Number(this.get<HTMLInputElement>('[data-role="width"]').value), Number(this.get<HTMLInputElement>('[data-role="height"]').value))
    this.updateFamilyChip()
    this.scheduleStudioProfileSync()
  }

  private renderStyleSelection(): {id:string;source:RenderStyleReceipt["source"];style:StudioRenderStyle|undefined} {
    const binding = this.activeVisualFolder()?.binding
    const look = binding?.enabled ? binding.looks.find(item => item.id === binding.activeLookId) : undefined
    const id = look?.styleId || (binding?.enabled ? binding.styleId : "") || this.activeRenderStyleId
    const source = look?.styleId ? "look" : binding?.enabled && binding.styleId ? "character" : "workspace"
    return {id,source,style:this.renderStyles.find(item => item.id === id)}
  }

  private selectedRenderStyle(): StudioRenderStyle | undefined { return this.renderStyleSelection().style }

  private currentStyleReceipt(): RenderStyleReceipt | undefined {
    const {style,source}=this.renderStyleSelection()
    return renderStyleReceipt(style,source)
  }

  private renderActiveStyle(): void {
    const status=this.root.querySelector<HTMLElement>('[data-role="style-active-status"]')
    const pill=this.root.querySelector<HTMLButtonElement>('[data-role="active-style-pill"]')
    const panel=this.root.querySelector<HTMLElement>('[data-role="style-provenance"]')
    if(!status||!pill||!panel)return
    const {id,source,style}=this.renderStyleSelection()
    const workspace=this.renderStyles.find(item=>item.id===this.activeRenderStyleId)
    const workspaceLabel=workspace?.name||(this.activeRenderStyleId?"Missing reference":"None")
    status.textContent=`Workspace Style: ${workspaceLabel}${source!=="workspace"?` · Effective: ${style?.name||"Missing reference"} (${source} override)`:""}`
    status.dataset.active=String(Boolean(style))
    const apply=this.get<HTMLButtonElement>('[data-action="style-apply"]')
    const selected=this.get<HTMLSelectElement>('[data-role="render-style"]').value
    apply.dataset.applied=String(Boolean(selected && selected===this.activeRenderStyleId))
    apply.setAttribute("aria-pressed",apply.dataset.applied)
    const applied=apply.dataset.applied==="true"
    apply.querySelector<HTMLElement>(".ss-desktop-label")!.textContent=applied?"✓ Applied":"Apply Style"
    apply.querySelector<HTMLElement>(".ss-mobile-label")!.textContent=applied?"✓ Applied":"Apply"
    this.get<HTMLButtonElement>('[data-action="style-clear"]').disabled=!this.activeRenderStyleId
    pill.hidden=!id
    pill.textContent=`Style: ${style?.name||"Missing reference"}`
    pill.title=`Effective Generate style (${source}); click for additions and overrides.`
    pill.dataset.enabled=String(Boolean(style))
    panel.replaceChildren(element("strong","ss-lore-provenance-title",style?.name||"No resolved Style"),element("p","ss-muted",`Source: ${source} · Workspace: ${workspaceLabel}`))
    if(style){
      const stack=this.state.stackPresets.find(item=>item.id===style.loraStackId)
      for(const [label,value] of [["Positive addition",style.positiveAppend],["Negative addition",style.negativeAppend],["LoRA stack",stack?.name||(style.loraStackId?"Missing reference":"None")],["Render overrides",[style.checkpoint,...Object.entries(style.recipe||{}).map(([key,value])=>`${key}: ${value}`)].filter(Boolean).join(" · ")]]) {
        panel.append(element("strong","ss-lore-provenance-book",label||""),element("p","ss-style-provenance-value",value||"None"))
      }
      panel.append(element("p","ss-muted","Inline requests inherit the workspace Style unless a character or requested look supplies its own. The actual saved image records the resolved inline Style."))
    }else panel.append(element("p","ss-muted","The referenced Style is unavailable."))
    const manage=element("button","ss-button","Manage Styles");manage.type="button";manage.onclick=()=>{panel.hidePopover();this.setStudioView("styles");if(id&&style){this.get<HTMLSelectElement>('[data-role="render-style"]').value=id;this.editRenderStyle()}};panel.append(manage)
  }

  private toggleStyleProvenance(trigger: HTMLElement): void {
    const panel=this.get<HTMLElement>('[data-role="style-provenance"]')
    if(panel.matches(":popover-open")){panel.hidePopover();return}
    this.renderActiveStyle()
    panel.ontoggle=()=>trigger.setAttribute("aria-expanded",String(panel.matches(":popover-open")))
    panel.showPopover()
    const rect=trigger.getBoundingClientRect()
    panel.style.left=`${Math.max(8,Math.min(rect.left,window.innerWidth-panel.offsetWidth-8))}px`
    panel.style.top=`${rect.bottom+panel.offsetHeight+8<=window.innerHeight?rect.bottom+5:Math.max(8,rect.top-panel.offsetHeight-5)}px`
  }

  private effectiveRecipe(): GenerationRecipe & { checkpoint?: string } {
    const binding = this.activeVisualFolder()?.binding
    return resolveGenerationConfig({ provider: this.state.connection?.default_parameters, studioDefaults: this.studioDefaults,
      liveProfile: this.captureStableSettings(), style: this.selectedRenderStyle(),
      characterBase: binding?.enabled ? binding : undefined,
      characterLook: binding?.enabled ? binding.looks.find(item => item.id === binding.activeLookId) : undefined })
  }

  private renderStyleOptions(): void {
    const select = this.root.querySelector<HTMLSelectElement>('[data-role="render-style"]')
    if (!select) return
    const previous = select.value
    select.replaceChildren()
    for (const item of [{ id: "", name: "New Style" }, ...this.renderStyles]) {
      const option = element("option", "", item.name); option.value = item.id; select.appendChild(option)
    }
    select.value = this.renderStyles.some(item => item.id === previous) ? previous : ""
    select.onchange = () => this.editRenderStyle()
    const stack = this.get<HTMLSelectElement>('[data-role="style-stack"]')
    const stackId = stack.value
    stack.replaceChildren()
    for (const item of [{ id: "", name: "No stack" }, ...this.state.stackPresets]) {
      const option = element("option", "", item.name); option.value = item.id; stack.appendChild(option)
    }
    stack.value = stackId
    const binding = this.activeVisualFolder()?.binding
    const native = this.get<HTMLButtonElement>('[data-action="save-native-main"]')
    native.disabled = !this.nativeImageGenReady
    native.title = this.nativeImageGenReady ? "Save compatible prompts; leaves the active native preset unchanged" : "Lumiverse Image Gen is unavailable"
    this.get<HTMLElement>('[data-action="save-native-character"]').hidden = !this.nativeImageGenReady || !binding
    this.get<HTMLElement>('[data-role="active-character-actions"]').hidden = !binding
    this.get<HTMLElement>('[data-role="active-character-actions-label"]').textContent = this.activeVisualFolder()?.name || "Active character"
    const look = binding?.looks.find(item => item.id === binding.activeLookId)
    this.get<HTMLElement>('[data-action="save-look-recipe"] span')!.textContent = look ? `Save current recipe to ${look.name}` : "Save current recipe to active look"
    this.get<HTMLElement>('[data-action="save-base-recipe"]').hidden = !binding
    this.get<HTMLElement>('[data-action="save-look-recipe"]').hidden = !binding?.looks.some(item => item.id === binding.activeLookId)
    this.renderActiveStyle()
  }

  private editRenderStyle(): void {
    const style = this.renderStyles.find(item => item.id === this.get<HTMLSelectElement>('[data-role="render-style"]').value)
    for (const [role, value] of Object.entries({ "style-name": style?.name, "style-stack": style?.loraStackId, "style-checkpoint": style?.checkpoint, "style-positive": style?.positiveAppend, "style-negative": style?.negativeAppend })) {
      const input = this.get<HTMLInputElement | HTMLSelectElement>(`[data-role="${role}"]`)
      if (input instanceof HTMLSelectElement && value && ![...input.options].some(option => option.value === value)) {
        const option = element("option", "", "Reference missing"); option.value = value; input.appendChild(option)
      }
      input.value = value || ""
    }
    this.fillStyleRecipe(style?.recipe || {})
    const stack = this.state.stackPresets.find(item => item.id === style?.loraStackId)
    this.get<HTMLElement>('[data-role="style-summary"]').textContent = style ? `${style.name} · ${stack?.items.length || 0} LoRAs · ${style.recipe?.width || "inherit"} × ${style.recipe?.height || "inherit"} · ${style.recipe?.steps ?? "inherit"} steps · CFG ${style.recipe?.cfg ?? "inherit"}${style.loraStackId && !stack ? " · Stack reference missing" : ""}` : "Create a reusable Style; raw LoRA stacks remain separate."
    this.renderActiveStyle()
  }

  private updateRecipeSummary(): void {
    const parts = ["checkpoint", "width", "height", "steps", "cfg", "sampler", "scheduler"].flatMap(key => {
      const value = this.get<HTMLInputElement>(`[data-role="style-${key === "checkpoint" ? key : `render-${key}`}"]`).value
      return value ? [`${key === "cfg" ? "CFG" : key}: ${value}`] : []
    })
    this.get<HTMLElement>('[data-role="recipe-summary"]').textContent = parts.join(" · ") || "Inherits current settings"
  }

  private fillStyleRecipe(recipe: GenerationRecipe): void {
    for (const key of ["width", "height", "steps", "cfg", "sampler", "scheduler"] as const) this.get<HTMLInputElement>(`[data-role="style-render-${key}"]`).value = String(recipe[key] ?? "")
  }

  private handleRenderAction(action: string): void {
    const settings = this.captureStableSettings()
    const value = (role: string) => this.get<HTMLInputElement>(`[data-role="${role}"]`).value
    if (action === "save-defaults") this.send("save_studio_defaults", { defaults: settings })
    if (action === "restore-defaults") this.applyStableSettings(this.studioDefaults)
    if (action === "clear-defaults") {
      this.studioDefaults = null
      this.send("save_studio_defaults", { defaults: null })
      this.applyConnectionDefaults()
      this.get<HTMLSelectElement>('[data-role="model"]').value = this.state.connection?.model || ""
      this.scheduleStudioProfileSync()
    }
    if (action === "save-base-recipe" || action === "save-look-recipe") this.send("save_active_render_recipe", { destination: action === "save-look-recipe" ? "look" : "base", recipe: settings, checkpoint: settings.checkpoint, styleId: this.selectedRenderStyle()?.id || "" })
    if (action === "style-new") { this.get<HTMLSelectElement>('[data-role="render-style"]').value = ""; this.editRenderStyle() }
    if (action === "style-collapse") {
      const columns = this.get<HTMLElement>('[data-role="styles-columns"]')
      const collapsed = columns.dataset.collapsed !== "true"
      columns.dataset.collapsed = String(collapsed)
      const button = this.get<HTMLButtonElement>('[data-action="style-collapse"]')
      button.setAttribute("aria-expanded", String(!collapsed))
      button.setAttribute("aria-label", collapsed ? "Expand Styles editor" : "Collapse Styles editor")
      button.textContent = collapsed ? "›" : "Styles ‹"
    }
    if (action === "style-capture") {
      this.fillStyleRecipe(settings)
      this.get<HTMLInputElement>('[data-role="style-checkpoint"]').value = settings.checkpoint || ""
      this.updateRecipeSummary()
    }
    if (action === "style-save" || action === "style-duplicate") {
      if (!value("style-name").trim()) throw new Error("Give the Style a name.")
      const recipe: Record<string, unknown> = {}
      for (const key of ["width", "height", "steps", "cfg", "sampler", "scheduler"]) {
        const raw = value(`style-render-${key}`)
        if (raw !== "") recipe[key] = ["sampler", "scheduler"].includes(key) ? raw : Number(raw)
      }
      const style = { id: action === "style-duplicate" ? createRequestId() : value("render-style") || createRequestId(), name: value("style-name") + (action === "style-duplicate" ? " copy" : ""), recipe: sanitizeGenerationRecipe(recipe), checkpoint: value("style-checkpoint"), loraStackId: value("style-stack"), positiveAppend: value("style-positive"), negativeAppend: value("style-negative") }
      this.send("save_render_style", { style })
    }
    if (action === "style-delete" && value("render-style")) this.send("delete_render_style", { id: value("render-style") })
    if (action === "style-clear") { this.activeRenderStyleId = ""; this.renderActiveStyle(); this.updateTriggerSummary(); this.scheduleStudioProfileSync(); this.setRunStatus("Workspace Style cleared. Character and look overrides remain.") }
    if (action === "style-apply") {
      const style = this.renderStyles.find(item => item.id === value("render-style"))
      if (!style) throw new Error("Save or select a Style first.")
      this.activeRenderStyleId = style.id
      this.applyStableSettings({ ...style.recipe, checkpoint: style.checkpoint })
      this.renderActiveStyle()
      this.updateTriggerSummary()
      this.setRunStatus(`Applied ${style.name}${style.loraStackId && !this.state.stackPresets.some(item => item.id === style.loraStackId) ? " · Stack reference missing" : ""}.`)
    }
  }

  private focusStyleColumn(section?: string): void {
    this.root.querySelector<HTMLElement>(`[data-style-column="${section === "stacks" || section === "library" ? section : "saved"}"]`)?.scrollIntoView?.({ block: "nearest" })
  }

  private renderLoreProvenance(): void {
    const trigger = this.get<HTMLButtonElement>('[data-action="lore-provenance"]')
    const panel = this.get<HTMLElement>('[data-role="lore-provenance"]')
    const count = this.manualLoreSelection.size
    trigger.setAttribute("aria-label", `Lore provenance, ${count} selected`)
    trigger.dataset.selected = String(count > 0)
    this.get<HTMLElement>('[data-role="lore-provenance-count"]').textContent = String(count)
    panel.replaceChildren(element("strong", "ss-lore-provenance-title", "Provenance"))
    const sources = new Map<string, ManualLoreSelection[]>()
    for (const item of this.manualLoreSelection.values()) {
      if (!sources.has(item.bookId)) sources.set(item.bookId, [])
      sources.get(item.bookId)!.push(item)
    }
    if (!count) panel.append(element("p", "ss-muted", "No lore selected. Choose saved visual identities in Lore."))
    const labels: Record<string,string> = {location:"Locations",character:"Characters",creature:"Creatures",outfit:"Outfits",object:"Objects",style:"Styles"}
    for (const items of sources.values()) {
      const source = element("section", "ss-lore-provenance-source")
      source.append(element("div", "ss-lore-provenance-book", `Source: ${items[0].bookName}`))
      const groups = new Map<string, ManualLoreSelection[]>()
      for (const item of items) { if (!groups.has(item.entityType)) groups.set(item.entityType, []); groups.get(item.entityType)!.push(item) }
      for (const [type, group] of groups) {
        const heading = element("div", "ss-lore-provenance-heading")
        heading.append(element("span", "", labels[type] || "Other"), element("span", "ss-lore-provenance-rule"), element("span", "", `(${group.length})`))
        const list = element("ul", "ss-lore-provenance-list")
        for (const item of group) list.append(element("li", "", item.name))
        source.append(heading, list)
      }
      panel.append(source)
    }
    const open = element("button", "ss-button", "Manage in Lore")
    open.type = "button"; open.addEventListener("click", () => { panel.hidePopover(); this.openVisualLore() }); panel.append(open)
  }

  private toggleLoreProvenance(trigger: HTMLElement): void {
    const panel = this.get<HTMLElement>('[data-role="lore-provenance"]')
    if (panel.matches(":popover-open")) { panel.hidePopover(); return }
    this.renderLoreProvenance()
    panel.ontoggle = () => trigger.setAttribute("aria-expanded", String(panel.matches(":popover-open")))
    panel.showPopover()
    const rect = trigger.getBoundingClientRect(), width = panel.offsetWidth, height = panel.offsetHeight
    panel.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`
    panel.style.top = `${rect.bottom + height + 8 <= window.innerHeight ? rect.bottom + 5 : Math.max(8, rect.top - height - 5)}px`
  }

  openVisualLore(): void { this.setStudioView("lore") }
  openVisuals(): void { this.setStudioView("visuals") }

  private setStudioView(view?: string, autoSource=true): void {
    const previousView = this.studioView
    const styleProvenance=this.root.querySelector<HTMLElement>('[data-role="style-provenance"]')
    if(styleProvenance?.matches(":popover-open"))styleProvenance.hidePopover()
    const provenance = this.root.querySelector<HTMLElement>('[data-role="lore-provenance"]')
    if (provenance?.matches(":popover-open")) provenance.hidePopover()
    if (this.bootstrapRequestId && this.state.connections.length) this.ensureConnectionDiscovery()
    this.studioView = view === "finalize" ? "finalize" : view === "edit" ? "edit" : view === "cast" ? "cast" : view === "styles" ? "styles" : view === "lore" ? "lore" : view === "visuals" ? "visuals" : "generate"
    if (this.studioView !== "generate") this.ensureWorkflowCatalog()
    if (this.studioView === "edit") this.ensureEditWorkspace()
    if (this.studioView === "finalize") this.ensureFinalizeWorkspace().activate(autoSource)
    if (this.studioView === "visuals" && !this.chatVisualsWorkspace) {
      this.chatVisualsWorkspace = new ChatVisualsController(this.ctx, this.get<HTMLElement>('[data-studio-page="visuals"]'), () => this.exportDraft()?.stack || null, () => this.openLibrary())
      this.chatVisualsWorkspace.refresh()
    }
    if (this.studioView === "lore") {
      if (!this.visualLore) this.visualLore = new VisualLorebookHostController(this.ctx, this.get<HTMLElement>('[data-role="visual-lore-root"]'), (initial, choose) => this.openExpressionImagePicker("reference", "", initial, choose), this.manualLoreSelection, () => this.renderLoreProvenance())
      if (previousView !== "lore") this.visualLore.resume()
      else this.visualLore.activate()
    }
    if (this.studioView === "cast") {
      if (!this.castWorkspace) this.castWorkspace = new StudioCastWorkspace(this.ctx, this.get<HTMLElement>('[data-studio-page="cast"]'), () => this.state.outputFolders, options => this.openFolderExpressions(options), (initial, choose, folderId) => this.openExpressionImagePicker("reference", folderId||"", initial, choose),()=>this.castRecipeContext(), (image,target)=>this.openArtworkEditor(image,target),entry=>this.openToolSettings(entry))
      else this.castWorkspace.render()
    }
    const shell = this.get<HTMLElement>(".ss-shell")
    shell.dataset.studioView = this.studioView
    if (this.studioView === "generate" || this.studioView === "styles") {
      const current = shell.dataset.mobileTab || "create"
      const inStyles = ["style", "loras", "stack"].includes(current)
      const selected = this.studioView === "styles" ? (inStyles ? current : "style") : (inStyles ? "create" : current)
      this.applyMobilePanes(selected)
    }
    for (const page of this.root.querySelectorAll<HTMLElement>("[data-studio-page]")) page.hidden = page.dataset.studioPage !== this.studioView
    for (const button of this.root.querySelectorAll<HTMLElement>('[data-action="studio-view"]')) button.setAttribute("aria-current", button.dataset.view === this.studioView ? "page" : "false")
    if (this.studioView === "styles" && this.lorasDirty) this.renderLoras()
  }

  openToolSettings(entry:ToolSettingsOpen):void {
    const connection=entry.connectionId!==undefined?this.state.connections.find(c=>c.id===entry.connectionId):this.state.connection
    const currentModel=this.get<HTMLInputElement>('[data-role="unet"]').value.trim()||this.effectiveRecipe().checkpoint||this.get<HTMLSelectElement>('[data-role="model"]').value||this.state.connection?.model||""
    const model=entry.model||(connection?.id===this.state.connection?.id?currentModel:connection?.model)||""
    const method=entry.method||this.get<HTMLSelectElement>('[data-role="reference-adapter"]').value
    if(!this.toolSettings)this.toolSettings=new StudioToolSettings(this.get<HTMLDialogElement>('[data-role="tool-settings-dialog"]'),(type,data)=>this.editRequest(type,data,undefined,undefined,45_000))
    this.toolSettings.show(entry,{connectionId:connection?.id||"",connectionName:connection?.name||"",model,method,currentJob:!!connection?.id&&connection.id===this.state.connection?.id&&model===currentModel})
  }

  private editRequest<T>(type:string,data:Record<string,unknown>,progress?:(update:any)=>void,signal?:AbortSignal, idleMs=240_000):Promise<T> {
    return new Promise((resolve,reject)=>{
      if(this.disposed||signal?.aborted){reject(new Error("Editor closed."));return}
      const requestId=createRequestId();let timer=0;let stopping=false
      const cleanup=()=>{window.clearTimeout(timer);this.expressionRequests.delete(requestId);signal?.removeEventListener("abort",stop)}
      const fail=(error:Error)=>{cleanup();reject(error)}
      const deadline=(ms=idleMs)=>{window.clearTimeout(timer);timer=window.setTimeout(()=>fail(new Error("No response from Studio ("+type+"). Check Output Library before retrying.")),ms)}
      const stop=()=>{if(stopping)return;stopping=true;deadline(12_000);try{this.ctx.sendToBackend({type:"stop_folder_expression",requestId})}catch(error){fail(error instanceof Error?error:new Error(String(error)))}}
      this.expressionRequests.set(requestId,{resolve:value=>{cleanup();resolve(value as T)},reject:fail,progress:update=>{if(!stopping){deadline();progress?.(update)}},stop:signal?stop:undefined})
      signal?.addEventListener("abort",stop,{once:true});deadline()
      try{this.ctx.sendToBackend({type,requestId,...data})}catch(error){fail(error instanceof Error?error:new Error(String(error)))}
    })
  }

  // Acknowledge each bounded chunk before sending the next. Only commit creates an image.
  private async saveEditPNG(png:string,sourceId:string,label:string,progress:(message:string)=>void, options: {operation?: "finalize-despill"; workspaceId?: string; signal?: AbortSignal} = {}):Promise<{id:string;url:string;record?:GenerationDetails}> {
    const format=png.startsWith("data:image/webp;base64,")?"WebP":"PNG"
    if(png.length>EDIT_DATA_LIMIT)throw new Error(`${format} exceeds the local editor upload limit.`)
    options.signal?.throwIfAborted()
    const uploadId=createRequestId(),chunkSize=96*1024
    let committing=false,phase=`Preparing ${format} transfer`
    const status=(message:string)=>{phase=message;progress(message)}
    try {
      for(let offset=0;offset<png.length;offset+=chunkSize){
        options.signal?.throwIfAborted()
        const chunk=png.slice(offset,offset+chunkSize)
        status(`Transferring ${format} · ${Math.floor(offset/png.length*100)}%`)
        const ack=await this.editRequest<{received:number}>("edit_png_chunk",{uploadId,offset,total:png.length,chunk},undefined,undefined,15_000)
        if(ack?.received!==offset+chunk.length)throw new Error(`${format} transfer acknowledgement mismatch. Retry or download the image.`)
      }
      options.signal?.throwIfAborted()
      // Once committed, storage may complete despite Stop. Keep the result; never retry automatically.
      committing=true;status(`Saving ${format} in Lumiverse…`)
      return await this.editRequest("save_local_edit",{uploadId,sourceId,label,operation:options.operation,workspaceId:options.workspaceId},update=>status(String(update.message||`Saving ${format} in Lumiverse…`)),undefined,60_000)
    } catch(error) {
      // Never automatically repeat a commit whose storage outcome may be unknown.
      if(!committing&&!this.disposed)try{this.ctx.sendToBackend({type:"discard_edit_png",uploadId})}catch{}
      const reason=error instanceof Error?error.message:String(error)
      throw new Error(`${phase} — ${reason}`)
    }
  }

  private finalizeProcessingServices(workspaceId:string,refreshOutputs=true):FinalizeProcessingServices {
    return {
      protect:(ids,release)=>this.ctx.sendToBackend({type:"finalize_protect",workspaceId,ids,release}),
      source:id=>this.editRequest<GenerationDetails|null>("postproduction_source",{imageId:id}),
      capabilities:connectionId=>this.editRequest<FinalizeCapabilities>("postproduction_capabilities",{connectionId}),
      recipes:()=>this.editRequest<FinalizeRecipe[]>("finalize_recipes",{}),
      run:async(image,stage,config,connectionId,signal,progress)=>{
        if(!this.state.permissions.imageGen||!this.state.permissions.images)throw new Error("Grant Images and Image Generation permissions.")
        const result=await this.editRequest<{id:string;url:string;record?:GenerationDetails}>("finalize_stage",{imageId:image.id,connectionId,stage,config,workspaceId:workspaceId},update=>progress(update.totalSteps?`${update.step||0}/${update.totalSteps}`:"Processing…",update.preview),signal)
        if(refreshOutputs)this.send("list_library_outputs");return {id:result.id,url:result.url,src:result.url,label:FINALIZE_LABELS[stage.kind],details:result.record}
      },
      despill:async(image,stage,signal,progress)=>{if(!image.id)throw new Error("Choose a saved source image.");progress("Encoding despill PNG…");const png=await finalizeDespillPixels(image,stage,signal);const result=await this.saveEditPNG(png,image.id,"Finalize despill",progress,{operation:"finalize-despill",workspaceId:workspaceId,signal});if(refreshOutputs)try{this.send("list_library_outputs")}catch{}return {id:result.id,url:result.url,src:result.url,label:"Despill",details:result.record}},
      optimize:async(image,force,signal)=>{
        if(!force&&!this.behavior.autoOptimize)return {image,optimized:false,reason:"disabled"}
        signal.throwIfAborted();const result=await this.editRequest<StudioDeliveryResult>("optimize_delivery_image",{imageId:image.id,force,workspaceId:workspaceId});signal.throwIfAborted()
        if(refreshOutputs&&result.optimized)this.send("list_library_outputs")
        return {...result,image:result.optimized?{id:result.id,url:result.url,src:result.url,label:"Optimized WebP",details:result.record}:image}
      },
    }
  }

  private ensureFinalizeWorkspace():StudioFinalizeWorkspace {
    if(!this.finalizeWorkspace){this.finalizeWorkspaceId=createRequestId();this.finalizeWorkspace=new StudioFinalizeWorkspace(this.get<HTMLElement>('[data-studio-page="finalize"]'),{
      connection:()=>this.state.connection?.id||"",current:()=>this.state.currentImage||null,draft:()=>this.exportDraft()?.details||null,
      pick:choose=>this.openExpressionImagePicker("reference","","",choose),
      ...this.finalizeProcessingServices(this.finalizeWorkspaceId),
      saveRecipe:recipe=>this.editRequest<FinalizeRecipe[]>("save_finalize_recipe",{recipe}),
      removeRecipe:name=>this.editRequest<FinalizeRecipe[]>("delete_finalize_recipe",{name}),
      edit:image=>this.openArtworkEditor(image),
      toolSettings:model=>this.openToolSettings({tab:"finalize",scope:"finalize",model}),
    })}
    return this.finalizeWorkspace
  }

  // A workspace/tool handoff should expose its destination, not leave the Library
  // obscuring it. An active picker owns its own completion/exit lifecycle.
  private closeOutputNavigationOverlays(): void {
    this.closeInspector()
    if (!this.libraryPicker && !this.get<HTMLElement>('[data-role="output-library"]').hidden) this.closeOutputLibrary()
  }

  private openFinalize(image:CurrentImage):void {
    if(this.disposed||!image.id)return
    this.closeOutputNavigationOverlays();this.setStudioView("finalize",false);void this.ensureFinalizeWorkspace().open(image)
  }

  private ensureEditWorkspace():StudioEditWorkspace {
    if(!this.editWorkspace)this.editWorkspace=new StudioEditWorkspace(this.get<HTMLElement>('[data-studio-page="edit"]'),{
      pick:choose=>this.openExpressionImagePicker("reference","","",choose),
      finalize:image=>this.openFinalize(image),
      toolSettings:model=>this.openToolSettings({tab:"img2img",scope:"edit",model}),
      smartOptions:async()=>{const connectionId=this.state.connection?.id;if(!connectionId)throw new Error("Select a SwarmUI connection in Generate.");return this.editRequest<FinalizeCapabilities>("postproduction_capabilities",{connectionId})},
      smart:async(image,point,model,device,signal,progress)=>{const connectionId=this.state.connection?.id;if(!connectionId||!this.state.permissions.imageGen)throw new Error("Select an available SwarmUI connection.");const result=await this.editRequest<{id:string;url:string}>("smart_selection",{imageId:image.id,connectionId,x:point.x,y:point.y,model,device},update=>progress(update.totalSteps?`Segmenting · ${update.step||0}/${update.totalSteps}`:"Segmenting object…"),signal);this.send("list_library_outputs");return {id:result.id,url:result.url,src:result.url,label:"Selection mask"}},
      delivery:()=>({enabled:this.behavior.autoOptimize===true,quality:this.behavior.webpQuality??95}),
      save:async(png,sourceId,label,progress)=>{const result=await this.saveEditPNG(png,sourceId,label,progress);try{this.send("list_library_outputs")}catch{}return result},
      background:async(image,progress,signal)=>{
        if(!this.state.connection?.id||!this.state.permissions.imageGen)throw new Error("Select a SwarmUI connection in Generate first.")
        const result=await this.editRequest<{id:string;url:string;record?:GenerationDetails}>("process_edit_background",{imageId:image.id,connectionId:this.state.connection.id},update=>progress(update.totalSteps?`Removing background · ${update.step||0}/${update.totalSteps}`:"Removing background…"),signal)
        this.send("list_library_outputs");return {id:result.id,src:result.url,url:result.url,label:image.label,details:result.record}
      },
      upscale:(image,accept)=>{if(!this.state.connection?.id||!this.state.permissions.imageGen||this.upscaleRequestId||this.upscaleSession?.dialog.open)throw new Error("Choose an available SwarmUI connection and wait for other enhancement jobs.");this.upscaleCurrentOutput("main_studio",image,accept)},
      inpaint:(image,accept,selection)=>{if(!this.state.connection?.id||!this.state.permissions.imageGen||this.generating||this.inpaintSession?.dialog.open)throw new Error("Choose an available SwarmUI connection and wait for the active generation.");this.openRegionEditor(image,undefined,accept,selection)},
    })
    return this.editWorkspace
  }

  private openArtworkEditor(image:CurrentImage,target?:{memberId?:string;expression?:string;groupId?:string;backgroundKey?:string}):void {
    if(this.disposed)return
    this.closeOutputNavigationOverlays()
    this.setStudioView("edit")
    const sourceId=image.id||""
    const replacement:EditImageTarget|null=target&&sourceId?{sourceId,label:target.expression?"Replace expression":"Replace background",...target,replace:async(id,expectedId)=>{await this.editRequest("replace_cast_edit",{...target,sourceId:expectedId,imageId:id},undefined,undefined,60_000);try{this.send("list_library_outputs")}catch{}}}:null
    void this.ensureEditWorkspace().open(image,replacement)
  }

  private restoreWorkspaceState(): void {
    let state: any = {}
    try { state = JSON.parse(window.localStorage.getItem(WORKSPACE_STORAGE_KEY) || window.localStorage.getItem("swarm-studio-workspace-v1") || "{}") } catch {}
    state = normalizeWorkspaceState(state)
    this.libraryPreviewShape = LIBRARY_PREVIEW_SHAPES.find(shape => shape.name === state.libraryPreviewShape) ?? LIBRARY_PREVIEW_SHAPES[0]
    this.updateLibraryPreviewControls()
    this.setStudioView("generate")
    const shell = this.get<HTMLElement>(".ss-shell")
    shell.classList.toggle("ss-generation-collapsed", state?.collapsed?.generation === true)
    shell.classList.remove("ss-history-collapsed")
    this.desktopFullscreen = state?.fullscreen === true
    const fullscreen = this.mobileMedia.matches || this.desktopFullscreen
    shell.classList.toggle("ss-fullscreen-layer", fullscreen)
    this.syncFullscreenRoot(fullscreen)
    const advanced = this.root.querySelector<HTMLDetailsElement>("details.ss-advanced")
    if (advanced) advanced.open = state?.details?.advanced === true
    const savedLoraFolder = state?.loraBrowser?.folder
    this.selectedLoraFolder = savedLoraFolder === null || typeof savedLoraFolder === "string"
      ? savedLoraFolder
      : null
    this.loraFoldersOpen = state?.loraBrowser?.open !== false
      && !window.matchMedia("(max-width: 720px)").matches
    const loraBrowser = this.get<HTMLElement>('[data-role="lora-browser"]')
    const loraFolderSidebar = this.get<HTMLElement>('[data-role="lora-folder-sidebar"]')
    const loraFolderToggle = this.get<HTMLButtonElement>('[data-role="lora-folder-toggle"]')
    loraBrowser.dataset.foldersOpen = String(this.loraFoldersOpen)
    loraFolderSidebar.hidden = !this.loraFoldersOpen
    loraFolderToggle.dataset.active = String(this.loraFoldersOpen)
    loraFolderToggle.setAttribute("aria-expanded", String(this.loraFoldersOpen))
    const savedLoraSort = ["title", "name", "newest"].includes(state?.loraBrowser?.sort)
      ? state.loraBrowser.sort
      : "title"
    const loraSort = this.get<HTMLSelectElement>('[data-role="lora-sort"]')
    loraSort.value = savedLoraSort
    const sortLabel = savedLoraSort === "name" ? "Filename" : savedLoraSort === "newest" ? "Newest" : "Title"
    const loraSortButton = this.get<HTMLButtonElement>('[data-role="lora-sort-button"]')
    loraSortButton.title = `Sort LoRAs: ${sortLabel}`
    loraSortButton.setAttribute("aria-label", `Sort LoRAs: ${sortLabel}`)
    for (const choice of this.root.querySelectorAll<HTMLElement>('[data-action="select-lora-sort"]')) {
      choice.dataset.selected = String(choice.dataset.sortValue === savedLoraSort)
    }
    const sizes: Record<string, string> = {
      generationWidth: "--ss-generation-width",
      historyWidth: "--ss-history-width",
      stylesEditorWidth: "--ss-styles-editor-width",
      stylesStackWidth: "--ss-styles-stack-width",
      promptHeight: "--ss-prompt-height",
    }
    for (const [key, property] of Object.entries(sizes)) {
      const value = Number(state?.sizes?.[key])
      if (Number.isFinite(value) && value >= 50 && value <= 2400) shell.style.setProperty(property, `${Math.round(value)}px`)
    }
    this.setMobileTab(typeof state?.mobileTab === "string" ? state.mobileTab : "create")
    this.updateWorkspaceButtons()
  }

  private persistWorkspaceState(): void {
    const shell = this.root.querySelector<HTMLElement>(".ss-shell")
    if (!shell) return
    const size = (property: string): number | null => {
      const value = Number.parseFloat(shell.style.getPropertyValue(property))
      return Number.isFinite(value) ? Math.round(value) : null
    }
    try {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({
        version: 2,
        fullscreen: this.desktopFullscreen,
        libraryPreviewShape: this.libraryPreviewShape.name,
        mobileTab: shell.dataset.mobileTab || "create",
        collapsed: {
          generation: shell.classList.contains("ss-generation-collapsed"),
          history: shell.classList.contains("ss-history-collapsed"),
        },
        details: {
          advanced: this.root.querySelector<HTMLDetailsElement>("details.ss-advanced")?.open === true,
        },
        loraBrowser: {
          open: this.loraFoldersOpen,
          folder: this.selectedLoraFolder,
          sort: this.get<HTMLSelectElement>('[data-role="lora-sort"]').value,
        },
        sizes: {
          generationWidth: size("--ss-generation-width"),
          historyWidth: size("--ss-history-width"),
          stylesEditorWidth: size("--ss-styles-editor-width"),
          stylesStackWidth: size("--ss-styles-stack-width"),
          promptHeight: size("--ss-prompt-height"),
        },
      }))
    } catch {}
  }

  private updateWorkspaceButtons(): void {
    const shell = this.get<HTMLElement>(".ss-shell")
    const generation = this.root.querySelector<HTMLButtonElement>('[data-action="toggle-generation"]')
    const history = this.root.querySelector<HTMLButtonElement>('[data-action="toggle-history"]')
    const loras = this.root.querySelector<HTMLButtonElement>('[data-action="toggle-loras"]')
    const fullscreen = this.root.querySelector<HTMLButtonElement>('[data-action="toggle-fullscreen"]')
    const generationCollapsed = shell.classList.contains("ss-generation-collapsed")
    const historyCollapsed = shell.classList.contains("ss-history-collapsed")
    const lorasCollapsed = shell.classList.contains("ss-loras-collapsed")
    const isFullscreen = shell.classList.contains("ss-fullscreen-layer")
    if (generation) { generation.textContent = generationCollapsed ? "›" : "‹"; generation.setAttribute("aria-expanded", String(!generationCollapsed)) }
    if (history) { history.textContent = historyCollapsed ? "‹" : "›"; history.setAttribute("aria-expanded", String(!historyCollapsed)) }
    if (loras) { loras.textContent = lorasCollapsed ? "⌃" : "⌄"; loras.setAttribute("aria-expanded", String(!lorasCollapsed)) }
    if (fullscreen) { fullscreen.textContent = isFullscreen ? "🗗" : "⛶"; fullscreen.title = isFullscreen ? "Exit fullscreen studio" : "Enter fullscreen studio" }
  }

  private togglePane(pane: "generation" | "history" | "loras"): void {
    const shell = this.get<HTMLElement>(".ss-shell")
    const className = `ss-${pane}-collapsed`
    const collapsed = shell.classList.toggle(className)
    void collapsed
    this.updateWorkspaceButtons()
    this.persistWorkspaceState()
  }

  private beginResize(kind: string, event: PointerEvent): void {
    if (window.matchMedia("(max-width: 720px)").matches) return
    if (!["generation", "history", "prompt", "styles-editor", "styles-stack"].includes(kind)) return
    event.preventDefault()
    this.stopActiveResize?.()
    const shell = this.get<HTMLElement>(".ss-shell")
    const previousUserSelect = document.body.style.userSelect
    shell.classList.add("ss-is-resizing")
    document.body.style.userSelect = "none"

    const move = (moveEvent: PointerEvent) => {
      this.applyResize(kind, moveEvent.clientX, moveEvent.clientY)
    }
    const stop = () => {
      document.removeEventListener("pointermove", move, true)
      document.removeEventListener("pointerup", stop, true)
      document.removeEventListener("pointercancel", stop, true)
      document.body.style.userSelect = previousUserSelect
      shell.classList.remove("ss-is-resizing")
      this.stopActiveResize = null
      this.persistWorkspaceState()
    }
    this.stopActiveResize = stop
    document.addEventListener("pointermove", move, true)
    document.addEventListener("pointerup", stop, true)
    document.addEventListener("pointercancel", stop, true)
  }

  private applyResize(kind: string, clientX: number, clientY: number): void {
    const shell = this.get<HTMLElement>(".ss-shell")
    if (kind === "generation" || kind === "history") {
      const bounds = this.get<HTMLElement>(".ss-workspace").getBoundingClientRect()
      const max = Math.max(220, Math.min(520, bounds.width * 0.46))
      const width = kind === "generation"
        ? clamp(clientX - bounds.left, 180, max)
        : clamp(bounds.right - clientX, 160, max)
      shell.style.setProperty(
        kind === "generation" ? "--ss-generation-width" : "--ss-history-width",
        `${Math.round(width)}px`,
      )
    }
    if (kind === "styles-editor" || kind === "styles-stack") {
      const bounds = this.get<HTMLElement>('[data-role="styles-columns"]').getBoundingClientRect()
      if (kind === "styles-editor") {
        const width = clamp(clientX - bounds.left, 220, Math.max(220, bounds.width - 580))
        shell.style.setProperty("--ss-styles-editor-width", `${Math.round(width)}px`)
      } else {
        const width = clamp(bounds.right - clientX, 220, Math.max(220, bounds.width - 540))
        shell.style.setProperty("--ss-styles-stack-width", `${Math.round(width)}px`)
      }
    }
    if (kind === "prompt") {
      const bounds = this.get<HTMLElement>(".ss-center").getBoundingClientRect()
      const max = Math.max(130, bounds.height - 180)
      shell.style.setProperty("--ss-prompt-height", `${Math.round(clamp(bounds.bottom - clientY, 105, max))}px`)
    }
  }

  private resetResize(kind: string): void {
    const shell = this.get<HTMLElement>(".ss-shell")
    const properties: Record<string, string> = {
      generation: "--ss-generation-width",
      history: "--ss-history-width",
      "styles-editor": "--ss-styles-editor-width",
      "styles-stack": "--ss-styles-stack-width",
      prompt: "--ss-prompt-height",
    }
    const property = properties[kind]
    if (property) shell.style.removeProperty(property)
    this.persistWorkspaceState()
  }

  private syncFullscreenRoot(enabled: boolean): void {
    if (enabled) {
      if (this.fullscreenAnchor || !this.root.parentNode || !document.body) return
      this.fullscreenAnchor = document.createComment("Swarm Studio fullscreen origin")
      this.root.parentNode.insertBefore(this.fullscreenAnchor, this.root)
      document.body.appendChild(this.root)
      this.root.classList.add("ss-fullscreen-root")
    } else {
      this.root.classList.remove("ss-fullscreen-root")
      const anchor = this.fullscreenAnchor
      if (anchor) {
        anchor.parentNode?.insertBefore(this.root, anchor)
        anchor.remove()
        this.fullscreenAnchor = null
      }
    }
  }

  private toggleFullscreen(force?: boolean): void {
    const shell = this.get<HTMLElement>(".ss-shell")
    if (!this.mobileMedia.matches) this.desktopFullscreen = force ?? !this.desktopFullscreen
    const shouldEnter = this.mobileMedia.matches || this.desktopFullscreen
    shell.classList.toggle("ss-fullscreen-layer", shouldEnter)
    this.syncFullscreenRoot(shouldEnter)
    this.updateWorkspaceButtons()
    this.persistWorkspaceState()
  }

  private setMobileTab(tab: string): void {
    const allowed = new Set(["create", "generation", "style", "loras", "stack", "history"])
    const selected = allowed.has(tab) ? tab : "create"
    const shell = this.get<HTMLElement>(".ss-shell")
    shell.dataset.mobileTab = selected
    this.setStudioView(["style", "loras", "stack"].includes(selected) ? "styles" : "generate")
    this.persistWorkspaceState()
  }

  private applyMobilePanes(selected: string): void {
    this.get<HTMLElement>(".ss-shell").dataset.mobileTab = selected
    const mobile = this.mobileMedia.matches
    // These panes are created once. Selection changes visibility, never their ownership or contents.
    for (const pane of this.root.querySelectorAll<HTMLElement>("[data-mobile-pane]")) {
      pane.hidden = mobile && pane.dataset.mobilePane !== selected
    }
    if (selected === "history") this.get<HTMLDetailsElement>('[data-role="rail-history"]').open = true
    this.get<HTMLDetailsElement>('[data-role="style-more"]').open = false
    const init = this.get<HTMLElement>(".ss-init-panel")
    const slot = this.get<HTMLElement>(`[data-role="${mobile ? "create" : "tune"}-init-slot"]`)
    if (init.parentElement !== slot) slot.appendChild(init)
    for (const button of this.root.querySelectorAll<HTMLButtonElement>(".ss-mobile-tab")) {
      const active = button.dataset.tab === selected
      button.dataset.active = String(active)
      button.setAttribute("aria-current", active ? "page" : "false")
      if (active && mobile) button.scrollIntoView?.({ block: "nearest", inline: "nearest" })
    }
  }

  private openInspector(): void {
    const image = this.state.currentImage
    if (!image) return
    this.ensureConnectionDiscovery()
    const inspector = this.get<HTMLElement>('[data-role="inspector"]')
    const opening = inspector.hidden
    if (opening) this.inspectorReturnFocus = document.activeElement as HTMLElement | null
    const inspectorImage = this.get<HTMLImageElement>('[data-role="inspector-image"]')
    inspectorImage.onload = () => {
      this.get<HTMLElement>('[data-role="inspector-image-dimensions"]').textContent =
        inspectorImage.naturalWidth && inspectorImage.naturalHeight ? ` · ${inspectorImage.naturalWidth} × ${inspectorImage.naturalHeight}` : ""
      this.fitInspectorToSpace()
    }
    inspectorImage.src = image.url || image.src
    this.get<HTMLElement>('[data-role="inspector-title"]').textContent = image.label
    const details = image.details || null
    const parameters = details?.parameters || {}
    const facts = this.get<HTMLElement>('[data-role="inspector-facts"]')
    facts.replaceChildren()
    this.get<HTMLElement>('[data-role="inspector-model"]').textContent = details?.model || "Not recorded"
    this.get<HTMLElement>('[data-role="inspector-resolution"]').textContent =
      parameters.width && parameters.height ? `${parameters.width} × ${parameters.height}` : "Not recorded"
    this.get<HTMLElement>('[data-role="inspector-time"]').textContent = details?.timing?.totalMs
      ? `${(details.timing.totalMs / 1000).toFixed(2)} sec` : details?.timing?.generation || "Not recorded"
    this.get<HTMLElement>('[data-role="inspector-workflow"]').textContent = details?.workflow || "Standard generation"
    this.get<HTMLElement>('[data-role="inspector-prompt-preview"]').textContent =
      details?.resolvedPrompt || details?.prompt || "Prompt metadata is unavailable for this older output."
    const summary = this.get<HTMLElement>('[data-role="inspector-summary-facts"]')
    summary.replaceChildren()
    const compactFacts = [
      parameters.width && parameters.height ? `${parameters.width} × ${parameters.height}` : "",
      details?.timing?.totalMs ? `${(details.timing.totalMs / 1000).toFixed(2)} sec` : "",
      details?.workflow ? String(details.workflow) : "",
    ].filter(Boolean)
    for (const value of compactFacts) summary.appendChild(element("span", "ss-badge", String(value)))
    this.get<HTMLElement>('[data-role="inspector-image-dimensions"]').textContent =
      parameters.width && parameters.height ? ` · ${parameters.width} × ${parameters.height}` : ""
    const factValues = [
      details?.model,
      parameters.width && parameters.height ? `${parameters.width} × ${parameters.height}` : "",
      parameters.steps ? `${parameters.steps} steps` : "",
      parameters.seed !== undefined ? `seed ${parameters.seed}` : "",
      parameters.sampler ? String(parameters.sampler) : "",
      parameters.scheduler ? String(parameters.scheduler) : "",
      details?.timing?.prep ? `${details.timing.prep} prep` : "",
      details?.timing?.generation ? `${details.timing.generation} gen` : "",
      !details?.timing?.prep && details?.timing?.totalMs
        ? `${(details.timing.totalMs / 1000).toFixed(2)} sec total`
        : "",
      details?.renderStyle ? `${details.renderStyle.inherited?"Source style":"Style"} · ${details.renderStyle.name} (${details.renderStyle.source})` : "",
      details?.presets?.length ? `presets · ${details.presets.join(" → ")}` : "",
      details?.workflow ? `workflow · ${details.workflow}` : "",
      details?.initImageLabel ? `img2img · ${details.initImageLabel}` : "",
    ].filter(Boolean)
    for (const value of factValues) facts.appendChild(element("span", "ss-badge", String(value)))
    this.get<HTMLElement>('[data-role="inspector-positive"]').textContent =
      details?.resolvedPrompt || details?.prompt || "Prompt metadata is unavailable for this older output."
    this.get<HTMLElement>('[data-role="inspector-negative"]').textContent =
      details?.resolvedNegativePrompt || details?.negativePrompt || "No negative prompt recorded."
    this.get<HTMLElement>('[data-role="inspector-presets"]').textContent = details?.presets?.length
      ? details.presets.join("\n")
      : "No Swarm presets recorded."
    this.get<HTMLElement>('[data-role="inspector-loras"]').textContent = details?.loras?.length
      ? details.loras.map((lora) => `${lora.name} · ${lora.weight}`).join("\n")
      : "No LoRAs recorded."
    this.get<HTMLElement>('[data-role="inspector-presets-block"]').hidden = !details?.presets?.length
    this.get<HTMLElement>('[data-role="inspector-loras-block"]').hidden = !details?.loras?.length
    const path = details?.swarmPathVerified ? details.swarmPath || "" : ""
    this.get<HTMLElement>('[data-role="inspector-path"]').hidden = !path
    this.get<HTMLElement>('[data-role="inspector-path-value"]').textContent = path
    this.get<HTMLButtonElement>('[data-action="reuse-parameters"]').disabled = !details
    this.get<HTMLButtonElement>('[data-action="use-as-init"]').disabled = !image.src
    this.get<HTMLButtonElement>('[data-action="delete-output"]').disabled = !image.id
    this.updateAppendControls()
    this.syncFavoriteControls()
    inspector.hidden = false
    if (opening) {
      this.setInspectorTab("overview")
      this.closeInspectorSendMenu()
      this.get<HTMLButtonElement>('[data-action="close-inspector"]').focus({ preventScroll: true })
    }
    this.requestCurrentOutputMetadata("")
    this.setInspectorZoom(1)
    requestAnimationFrame(() => this.fitInspectorToSpace())
  }

  private closeInspector(): void {
    const inspector = this.get<HTMLElement>('[data-role="inspector"]')
    if (inspector.hidden) return
    inspector.hidden = true
    this.closeInspectorSendMenu()
    const previous = this.inspectorReturnFocus
    this.inspectorReturnFocus = null
    if (previous?.isConnected && !previous.closest("[hidden]")) previous.focus({ preventScroll: true })
  }

  private setInspectorTab(tab: string): void {
    const inspector = this.get<HTMLElement>('[data-role="inspector"]')
    const selected = ["overview", "prompt", "details"].includes(tab) ? tab : "overview"
    inspector.dataset.tab = selected
    for (const control of inspector.querySelectorAll<HTMLButtonElement>('[data-action="inspector-tab"]')) {
      const active = control.dataset.inspectorTab === selected
      control.setAttribute("aria-selected", String(active))
      control.tabIndex = active ? 0 : -1
    }
    for (const pane of inspector.querySelectorAll<HTMLElement>('[data-inspector-pane]')) {
      pane.hidden = pane.dataset.inspectorPane !== selected
    }
    this.closeInspectorSendMenu()
  }

  private closeInspectorSendMenu(): void {
    const menu = this.root.querySelector<HTMLElement>('[data-role="inspector-send-menu"]')
    const trigger = this.root.querySelector<HTMLButtonElement>('[data-action="inspector-send-toggle"]')
    if (menu) menu.hidden = true
    trigger?.setAttribute("aria-expanded", "false")
  }

  private toggleInspectorSendMenu(): void {
    const menu = this.get<HTMLElement>('[data-role="inspector-send-menu"]')
    menu.hidden = !menu.hidden
    this.get<HTMLButtonElement>('[data-action="inspector-send-toggle"]').setAttribute("aria-expanded", String(!menu.hidden))
  }

  private async copyInspectorPrompt(): Promise<void> {
    const prompt = this.get<HTMLElement>('[data-role="inspector-positive"]').textContent || ""
    try {
      await navigator.clipboard.writeText(prompt)
      this.setRunStatus("Rendered prompt copied.")
    } catch {
      this.setRunStatus("Clipboard unavailable. Select the prompt text to copy it.", true)
    }
  }

  private setInspectorZoom(value: number): void {
    this.imageScale = clamp(value, 0.5, 4)
    this.get<HTMLImageElement>('[data-role="inspector-image"]').style.setProperty("--ss-image-scale", String(this.imageScale))
    this.get<HTMLElement>('[data-role="zoom-label"]').textContent =
      this.imageScale === 1 ? "Fit" : `${Math.round(this.imageScale * 100)}%`
  }

  private fitInspectorToSpace(): void {
    const inspector = this.root.querySelector<HTMLElement>('[data-role="inspector"]')
    if (!inspector || inspector.hidden) return
    const stage = this.get<HTMLElement>('.ss-inspector-picture')
    const image = this.get<HTMLImageElement>('[data-role="inspector-image"]')
    const recordedWidth = Number(this.state.currentImage?.details?.parameters?.width)
    const recordedHeight = Number(this.state.currentImage?.details?.parameters?.height)
    const naturalWidth = image.naturalWidth || recordedWidth
    const naturalHeight = image.naturalHeight || recordedHeight
    if (!naturalWidth || !naturalHeight || stage.clientWidth <= 0 || stage.clientHeight <= 0) return
    const fitted = fitAspectWithin(
      naturalWidth / naturalHeight,
      Math.max(80, stage.clientWidth - 28),
      Math.max(80, stage.clientHeight - 28),
    )
    image.style.width = `${Math.round(fitted.width)}px`
    image.style.height = `${Math.round(fitted.height)}px`
  }

  private restoreDraft(draft: StudioDraft): void {
    this.applyGenerationDetails(draft.details, draft, false)
    this.setRunStatus("Restored the previous Studio model, presets, LoRAs, workflow, sampler, scheduler, and render controls.")
  }

  private applyGenerationDetails(
    details: GenerationDetails,
    draft: StudioDraft | null = null,
    closeOverlays = true,
  ): void {
    const parameters = details.parameters || {}
    this.get<HTMLTextAreaElement>('[data-role="positive"]').value =
      details.resolvedPrompt || details.prompt || ""
    this.get<HTMLTextAreaElement>('[data-role="negative"]').value =
      details.resolvedNegativePrompt || details.negativePrompt || ""
    if (details.model) {
      const model = this.get<HTMLSelectElement>('[data-role="model"]')
      if (![...model.options].some((option) => option.value === details.model)) {
        const option = element("option", "", `${details.model} · reused`)
        option.value = details.model
        model.appendChild(option)
      }
      model.value = details.model
    }
    const assign = (role: string, value: unknown) => {
      if (value === undefined || value === null) return
      const control = this.get<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`[data-role="${role}"]`)
      if (control instanceof HTMLSelectElement && value && ![...control.options].some((option) => option.value === String(value))) {
        const option = element("option", "", `${value} · reused`)
        option.value = String(value)
        control.appendChild(option)
      }
      control.value = String(value)
    }
    this.setDimensions(Number(parameters.width) || 1024, Number(parameters.height) || 1024)
    assign("steps", parameters.steps)
    assign("cfg", parameters.cfgScale)
    assign("anima-ref-guidance", parameters.animaRefGuidance ?? 4.5)
    assign("anima-ref-end", parameters.animaRefEnd ?? 1)
    assign("reference-adapter", referenceAdapterMethod(parameters.referenceAdapter))
    assign("reference-adapter-model", parameters.referenceAdapterModel || "")
    assign("reference-text-encoder", parameters.referenceTextEncoder || "")
    assign("reference-vae", parameters.referenceVae || "")
    assign("reference-strength", parameters.referenceStrength ?? REFERENCE_ADAPTERS.find(adapter=>adapter.id===referenceAdapterMethod(parameters.referenceAdapter))!.strength)
    assign("reference-purpose", parameters.referencePurpose || "keep the same subject")
    this.syncReferenceControls()
    assign("seed", parameters.seed)
    assign("sampler", parameters.sampler)
    assign("scheduler", parameters.scheduler)
    assign("vae", parameters.vae)
    assign("unet", parameters.unet)
    assign("clip-l", parameters.clipLModel)
    assign("clip-g", parameters.clipGModel)
    assign("t5", parameters.t5XXLModel)
    assign("qwen-model", parameters.qwenModel)
    assign("raw-override", parameters.rawRequestOverride)
    const workflowDraft = draft?.workflow || null
    const workflowName = workflowDraft?.name || details.workflow || ""
    if (workflowName) {
      const workflowSelect = this.get<HTMLSelectElement>('[data-role="workflow-select"]')
      workflowSelect.value = workflowName
      this.selectWorkflow(workflowName, closeOverlays, workflowDraft)
    } else {
      this.get<HTMLSelectElement>('[data-role="workflow-select"]').value = ""
      this.selectWorkflow("")
    }
    this.state.selectedPresets = draft
      ? draft.selectedPresets.map((preset) => ({ ...preset }))
      : (details.presets || []).map((title) => ({ title, enabled: true }))
    this.state.stack = draft
      ? draft.stack.map((saved) => {
          const lora = this.state.loras.find((item) => item.name === saved.name) || manualLora(saved.name, saved.title)
          return {
            lora,
            weight: clamp(Number(saved.weight) || 1, -10, 10),
            enabled: saved.enabled !== false,
            useTrigger: Boolean(saved.useTrigger && lora.triggerPhrase),
          }
        })
      : (details.loras || []).map((saved) => ({
          lora: this.state.loras.find((item) => item.name === saved.name) || manualLora(saved.name),
          weight: clamp(Number(saved.weight) || 1, -10, 10),
          enabled: true,
          useTrigger: false,
        }))
    if (draft) {
      this.state.initImage = draft.initImage ? { ...draft.initImage } : null
      this.renderInitImage()
    }
    this.renderStack()
    this.renderPresetStack()
    this.updateContextControls()
    this.scheduleStudioProfileSync()
    if (closeOverlays) {
      this.closeOutputNavigationOverlays()
      this.setStudioView("generate")
      if (window.matchMedia("(max-width: 720px)").matches) this.setMobileTab("create")
    }
  }

  private reuseCurrentParameters(): void {
    const details = this.state.currentImage?.details
    if (!details) return
    if (!this.connectionHydrated) {
      this.ensureConnectionDiscovery()
      if (this.state.connection) {
        const image = this.state.currentImage
        this.pendingConnectionAction = () => { if (this.state.currentImage === image) this.reuseCurrentParameters() }
        this.setRunStatus("Loading renderer settings before reusing parameters…")
      }
      return
    }
    if (this.requestCurrentOutputMetadata("reuse")) return
    this.applyGenerationDetails(details)
    const parameters = details.parameters || {}
    this.setRunStatus(`Reused prompts, locked seed ${parameters.seed ?? "as recorded"}, presets, render settings, and LoRA stack.`)
  }

  private deleteCurrentOutput(): void {
    const image = this.state.currentImage
    if (!image?.id) return
    if (!window.confirm(`Delete “${image.label}” from Lumiverse? This cannot be undone.`)) return
    this.send("delete_output", { imageId: image.id })
    this.setRunStatus(`Deleting “${image.label}”…`)
  }

  private async setAvatarPicture(kind: "character" | "persona"): Promise<void> {
    const targetId = kind === "character" ? this.state.activeChat?.character_id : this.state.chatVisuals?.activePersona?.id
    const imageId = this.state.currentImage?.id
    if (!targetId || !imageId || !this.state.permissions[kind === "character" ? "characters" : "personas"] || !this.state.permissions.images || this.characterImageActionPending) return
    const focusBeforeCrop = document.activeElement as HTMLElement | null
    const abort = this.avatarCropAbort = new AbortController()
    this.characterImageActionPending = true
    this.updateAppendControls(); this.updateLibrarySelectionControls()
    try {
      const response = await fetch(`/api/v1/images/${encodeURIComponent(imageId)}`, { credentials: "same-origin", signal: abort.signal })
      if (!response.ok) throw new Error("Could not load the saved output.")
      const original = await response.blob()
      if (!original.type.startsWith("image/")) throw new Error("The saved output is not an image.")
      if (this.disposed) return
      const crop = await studioCropAvatar(this.root, original, kind, abort.signal)
      if (!crop || this.disposed) return
      this.setRunStatus(`Setting the active ${kind} picture…`)
      await studioUploadAvatar(kind, targetId, crop, original)
      if (!this.disposed) this.setRunStatus(`Active ${kind} picture updated.`)
    } catch (error) {
      if (!this.disposed && !abort.signal.aborted) this.setRunStatus(error instanceof Error ? error.message : String(error), true)
    } finally {
      this.avatarCropAbort = null
      this.characterImageActionPending = false
      if (!this.disposed) {
        this.updateAppendControls(); this.updateLibrarySelectionControls()
        if (focusBeforeCrop?.isConnected) focusBeforeCrop.focus()
      }
    }
  }

  private async sendCharacterImages(action: string): Promise<void> {
    const characterId = this.state.activeChat?.character_id
    const ids = action === "bulk-send-character-gallery" ? [...this.librarySelection] : this.state.currentImage?.id ? [this.state.currentImage.id] : []
    if (this.characterImageActionPending || !characterId || !ids.length || !this.state.permissions.characters || !this.state.permissions.images) return
    this.characterImageActionPending = true
    this.updateAppendControls()
    this.updateLibrarySelectionControls()
    this.setRunStatus(`Sending ${ids.length} output(s) to the active character gallery…`)
    try {
      const result = await studioCharacterImageAction(characterId, ids, "gallery")
      if (this.disposed) return
      if (action === "bulk-send-character-gallery") {
        result.saved.forEach(id => this.librarySelection.delete(id))
        this.syncVisibleLibrarySelection()
      }
      this.setRunStatus(`${result.saved.length} output(s) in the character gallery.${result.failed.length ? ` ${result.failed.length} could not be sent; retry the remaining selection.` : ""}`, result.failed.length > 0)
    } catch (error) {
      if (!this.disposed) this.setRunStatus(error instanceof Error ? error.message : String(error), true)
    } finally {
      this.characterImageActionPending = false
      if (!this.disposed) { this.updateAppendControls(); this.updateLibrarySelectionControls() }
    }
  }

  private appendCurrentToChat(): void {
    const image = this.state.currentImage
    if (!image?.id || !this.state.activeChat?.id) return
    this.setRunStatus(`Appending “${image.label}” to the active Lumiverse chat…`)
    this.send("append_output_to_chat", { imageId: image.id, label: image.label })
  }

  private pendingToolkitUpscale: CurrentImage | null = null

  requestUpscaleFromToolkit(image: CurrentImage): void {
    if (!image.id || this.disposed) return
    this.pendingToolkitUpscale = image
    this.tryOpenToolkitUpscale()
  }

  private tryOpenToolkitUpscale(): void {
    const image = this.pendingToolkitUpscale
    if (!image?.id || !this.state.connection?.id) return
    this.pendingToolkitUpscale = null
    if (!this.state.permissions.imageGen || !this.state.permissions.images) {
      this.setRunStatus("AI Upscale requires SwarmUI image generation and image access.", true)
      return
    }
    this.setCurrentImage(image)
    this.upscaleCurrentOutput("inline")
  }

  private upscaleCurrentOutput(surface = "main_studio", sourceImage?:CurrentImage, accept?: (image:CurrentImage)=>Promise<void>): void {
    const image = sourceImage || this.state.currentImage
    const connectionId = this.state.connection?.id
    if (this.upscaleRequestId || this.upscaleSession?.dialog.open || !image?.id || !connectionId ||
      !this.state.permissions.imageGen || !this.state.permissions.images) return
    this.closeOutputNavigationOverlays()
    const mount = this.root.querySelector<HTMLElement>(".ss-shell") || this.root
    const selectedImageId = image.id
    this.editUpscaleAccept=accept||null
    this.upscaleSession = openStudioUpscale(mount, image, (settings, remember) => {
      if (this.disposed || !this.state.connection || this.state.connection.id !== connectionId) return
      this.upscaleRequestId = this.send("upscale_output", {
        imageId: selectedImageId, connectionId, settings, remember, studioSurface: surface, workingCopy:Boolean(accept),
      })
      this.updateAppendControls()
      this.setRunStatus("Running AI upscale workflow…")
    }, name => {
      if (this.disposed) return
      this.upscaleWorkflowRequestId = this.send("load_upscale_workflow", { connectionId, name })
    }, () => {
      this.upscaleSession = null
      if(!this.upscaleRequestId)this.editUpscaleAccept=null
      this.upscaleOptionsRequestId = ""
      this.upscaleWorkflowRequestId = ""
    })
    this.upscaleOptionsRequestId = this.send("load_upscale_options", { connectionId })
  }

  requestInlineInpaint(target: StudioInlineImageTarget,workspace=false): void {
    if (this.inpaintSession?.dialog.open || this.disposed) return
    // Do not dismiss an active picker: it may own an unfinished selection.
    if (this.libraryPicker) {
      this.get<HTMLElement>('[data-role="library-replace-status"]').textContent = "Finish or cancel this image selection before opening another illustration."
      return
    }
    this.closeOutputNavigationOverlays()
    const requestId = createRequestId()
    this.inlineInpaint = { target, requestId, workspace }
    if (workspace) {
      this.setStudioView("edit")
      this.ensureEditWorkspace().showSourceStatus("Loading the inline illustration…")
    }
    this.setRunStatus("Loading the inline illustration…")
    try {
      this.ctx.sendToBackend({ type: "load_inline_edit_source", requestId, jobId: target.jobId, imageId: target.imageId, workspace })
    } catch (error) {
      this.failInlineEditSource(error instanceof Error ? error.message : String(error))
    }
  }

  private failInlineEditSource(message: string): void {
    const pending = this.inlineInpaint
    this.inlineInpaint = null
    if (pending?.workspace) this.editWorkspace?.showSourceStatus(message, true)
    this.setRunStatus(message, true)
  }

  private tryOpenInlineInpaint(): void {
    const pending = this.inlineInpaint
    if (!pending?.image || this.disposed) return
    if(pending.workspace){
      if(this.state.permissions.images===undefined)return
      if(!this.state.permissions.images){this.failInlineEditSource("Grant Images permission to edit artwork.");return}
      this.inlineInpaint=null
      // A delayed response must not hijack another workspace or picker.
      if(this.studioView!=="edit"||this.libraryPicker)return
      this.closeOutputNavigationOverlays()
      void this.ensureEditWorkspace().open(pending.image,{label:"Replace chat image",sourceId:pending.target.imageId,replace:(id,expected)=>pending.target.replace(id,expected)})
      return
    }
    if (this.state.permissions.imageGen === undefined) return
    if (!this.state.permissions.imageGen || !this.state.permissions.images || !this.state.connections.length) {
      this.inlineInpaint = null
      this.setRunStatus("Inpainting requires image access and a SwarmUI connection.", true)
      return
    }
    if (!this.state.connection) return
    this.inlineInpaint = null
    this.openRegionEditor(pending.image, pending.target)
  }

  private editCurrentRegion(): void {
    const image = this.state.currentImage
    if (image) this.openRegionEditor(image)
  }

  private openRegionEditor(image: CurrentImage, target?: StudioInlineImageTarget, accept?: (image:CurrentImage,submitted?:{width:number;height:number;mask:Uint8Array})=>Promise<void>, selection?:{width:number;height:number;mask:Uint8Array}): void {
    if (this.inpaintSession?.dialog.open || !image?.id || !this.state.connection || !this.state.permissions.imageGen || !this.connectionHydrated) return
    this.closeOutputNavigationOverlays()
    const session = openStudioInpaint(this.get<HTMLElement>(".ss-shell"), { ...image, id: image.id }, image.details?.resolvedPrompt || image.details?.prompt || "", edit => {
      if (this.disposed || this.generating || !this.state.connection || !this.state.permissions.imageGen) return false
      this.generate(edit, image, Boolean(target))
      return true
    }, () => {
      if (this.inpaintJobId && this.inpaintJobId === this.currentJobId) this.interruptGeneration()
    }, accept ? async (id,submitted)=>accept({id,src:`/api/v1/images/${encodeURIComponent(id)}`,url:`/api/v1/images/${encodeURIComponent(id)}`,label:image.label},submitted) : target ? id=>target.replace(id) : undefined, accept ? "Use variant in Edit" : undefined, selection)
    this.inpaintSession = session
    session.dialog.addEventListener("close", () => {
      if (this.inpaintSession === session) this.inpaintSession = null
      if (!this.disposed) target?.onExit?.()
    }, { once: true })
  }

  private async useCurrentAsInit(): Promise<void> {
    const image = this.state.currentImage
    if (!image?.src) return
    if (!this.connectionHydrated) {
      this.ensureConnectionDiscovery()
      if (this.state.connection) {
        this.pendingConnectionAction = () => { if (this.state.currentImage === image) void this.useCurrentAsInit() }
        this.setRunStatus("Loading renderer settings before preparing init image…")
      }
      return
    }
    if (this.requestCurrentOutputMetadata("init")) return
    this.setRunStatus("Preparing the selected output for img2img…")
    try {
      if (image.details) this.applyGenerationDetails(image.details, null, false)
      const response = await fetch(image.url || image.src, { credentials: "same-origin" })
      if (!response.ok) throw new Error(`Image request failed (${response.status}).`)
      await this.setInitFromBlob(await response.blob(), image.label, image.id || "")
      this.closeOutputNavigationOverlays()
      this.setStudioView("generate")
      if (window.matchMedia("(max-width: 720px)").matches) this.setMobileTab("generation")
      this.setRunStatus(`Init image ready · creativity ${this.get<HTMLInputElement>('[data-role="denoise"]').value}.`)
    } catch (error) {
      this.setRunStatus(`Could not prepare init image: ${error instanceof Error ? error.message : String(error)}`, true)
    }
  }

  private requestCurrentOutputMetadata(action: "reuse" | "init" | ""): boolean {
    const image = this.state.currentImage
    const details = image?.details
    if (!image?.id || !details?.swarmPathVerified || !details.swarmPath || !this.state.connection?.id) return false
    if (details.metadataSource) return false
    if (action) this.pendingMetadataAction = action
    if (!this.outputMetadataRequestId) {
      this.outputMetadataRequestId = this.send("resolve_output_metadata", {
        imageId: image.id,
        connectionId: this.state.connection.id,
      })
      this.setRunStatus("Reading the exact SwarmUI output metadata…")
    }
    return Boolean(action)
  }

  private async setInitFromBlob(blob: Blob, label: string, imageId: string): Promise<void> {
    if (!blob.type.startsWith("image/")) throw new Error("Choose an image file.")
    let prepared = blob
    try {
      const bitmap = await createImageBitmap(blob)
      const maxDimension = 1536
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement("canvas")
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      const compressed = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", .88)
      )
      if (compressed) prepared = compressed
    } catch {
      // Browsers without createImageBitmap can still pass through modest files.
    }
    if (prepared.size > 2_700_000) {
      throw new Error("The prepared init image is still too large; choose an image under roughly 3 MB.")
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ""))
      reader.onerror = () => reject(reader.error || new Error("Could not read image."))
      reader.readAsDataURL(prepared)
    })
    const comma = dataUrl.indexOf(",")
    if (comma < 0) throw new Error("Could not encode the init image.")
    this.state.initImage = {
      data: dataUrl.slice(comma + 1),
      mimeType: prepared.type || blob.type || "image/png",
      src: dataUrl,
      label,
      imageId,
    }
    this.renderInitImage()
  }

  private clearInitImage(): void {
    this.state.initImage = null
    this.renderInitImage()
    this.setRunStatus("Init image cleared; generation is text-to-image again.")
  }

  private renderInitImage(): void {
    const preview = this.get<HTMLElement>('[data-role="init-preview"]')
    const label = this.get<HTMLElement>('[data-role="init-label"]')
    const clear = this.get<HTMLButtonElement>('[data-action="clear-init"]')
    preview.replaceChildren()
    if (!this.state.initImage) {
      preview.textContent = "No init"
      label.textContent = "Text-to-image"
      clear.disabled = true
      return
    }
    const image = element("img")
    image.src = this.state.initImage.src
    image.alt = this.state.initImage.label
    preview.appendChild(image)
    label.textContent = this.state.initImage.label
    clear.disabled = false
  }

  openInlineReplacement(target: StudioInlineImageTarget): void {
    this.openOutputLibrary({
      kind: "replace", excludedId: target.imageId,
      choose: image => target.replace(image.id), onExit: target.onExit,
    })
  }

  private openExpressionImagePicker(kind: "reference" | "saved", folderId: string, initialId: string, choose: (image: StudioExpressionImage) => void): void {
    if (this.libraryPicker) return
    const library = this.get<HTMLElement>('[data-role="output-library"]')
    const search = this.get<HTMLInputElement>('[data-role="library-search"]')
    const searchWrap = this.get<HTMLElement>('[data-role="library-search-wrap"]')
    const grid = this.get<HTMLElement>('[data-role="library-grid"]')
    const parent = library.parentNode!
    const next = library.nextSibling
    const focus = document.activeElement as HTMLElement | null
    const previous = {
      hidden: library.hidden, folder: this.libraryFolderId, page: this.libraryPage, pageSize: this.libraryPageSize, query: search.value, searchHidden: searchWrap.hidden,
      mode: this.librarySelectionMode, selected: [...this.librarySelection], anchor: this.librarySelectionAnchorId, scroll: grid.scrollTop, usage: this.libraryUsageFilter,
    }
    const pickerDialog = element("dialog", "ss-expression-picker")
    pickerDialog.setAttribute("aria-label", kind === "reference" ? "Choose reference output" : "Choose saved image")
    pickerDialog.addEventListener("cancel", event => { event.preventDefault(); this.closeOutputLibrary() })
    ;(this.expressionDialog || this.get<HTMLElement>(".ss-shell")).append(pickerDialog)
    pickerDialog.append(library)
    this.openOutputLibrary({
      kind, folderId, initialId, choose,
      onExit: () => {
        parent.insertBefore(library, next)
        pickerDialog.close()
        pickerDialog.remove()
        this.libraryFolderId = previous.folder
        this.libraryPage = previous.page
        this.libraryPageSize = previous.pageSize
        search.value = previous.query
        searchWrap.hidden = previous.searchHidden
        this.librarySelectionMode = previous.mode
        this.libraryUsageFilter = previous.usage
        this.librarySelectionAnchorId = previous.anchor
        for (const id of previous.selected) this.librarySelection.add(id)
        if (this.disposed) return
        library.hidden = previous.hidden
        this.renderOutputLibrary()
        grid.scrollTop = previous.scroll
        const key = focus?.dataset.expressionFocus
        const trigger = focus?.isConnected ? focus
          : [...this.expressionDialog?.querySelectorAll<HTMLElement>("[data-expression-focus]") ?? []]
            .find(node => node.dataset.expressionFocus === key)
        trigger?.focus({ preventScroll: true })
      },
    })
    pickerDialog.showModal()
  }

  private uploadLibraryImage(): void {
    this.libraryUploadAbort?.abort()
    const uploadAbort = this.libraryUploadAbort = new AbortController()
    const input = document.createElement("input")
    input.type = "file"; input.accept = "image/png,image/jpeg,image/webp"
    input.hidden = true
    // Native dialogs make elements outside their top layer inert, including a
    // detached file input. Keep the upload input inside the active picker.
    this.get<HTMLElement>('[data-role="output-library"]').append(input)
    input.addEventListener("cancel", () => input.remove(), { once: true })
    const picker = this.libraryPicker
    input.addEventListener("change", () => void (async () => {
      const file = input.files?.[0]
      input.remove()
      if (!file) return
      if (!/^(image\/png|image\/jpeg|image\/webp)$/.test(file.type) || file.size > 50 * 1024 * 1024) throw new Error("Choose a PNG, JPEG, or WebP under 50 MB.")
      const form = new FormData(); form.append("image", file)
      const response = await fetch("/api/v1/images", { method: "POST", credentials: "same-origin", body: form, signal: uploadAbort.signal })
      const data = await response.json()
      if (!response.ok || !castKey(data.id)) throw new Error(data.error || "Image upload failed.")
      if (this.disposed || this.libraryPicker !== picker) return
      const image = { id: data.id, url: "/api/v1/images/" + encodeURIComponent(data.id) }
      if (!this.state.libraryOutputs.some(output => String(output.id) === image.id)) this.state.libraryOutputs.unshift({ ...image, original_filename: file.name })
      if (picker) { await picker.choose(image); this.closeOutputLibrary() }
      else { this.libraryFolderId = ""; this.renderOutputLibrary(); this.send("list_library_outputs") }
    })().catch(error => { if (!this.disposed && this.libraryPicker === picker) this.get<HTMLElement>('[data-role="library-replace-status"]').textContent = error instanceof Error ? error.message : String(error) }), { once: true })
    input.click()
  }

  private selectedLibraryPick() {
    const picker = this.libraryPicker
    const id = this.librarySelection.values().next().value
    if (!picker || !id || id === picker.excludedId) return
    if (picker.folderId && !this.state.outputFolders.find(folder => folder.id === picker.folderId)?.imageIds.includes(id)) return
    return this.state.libraryOutputs.find(item => String(item.id) === id && item.url)
  }

  private async confirmLibraryPick(): Promise<void> {
    const picker = this.libraryPicker
    const output = this.selectedLibraryPick()
    if (!picker || picker.pending || !output) return
    const status = this.get<HTMLElement>('[data-role="library-replace-status"]')
    picker.pending = true
    this.syncVisibleLibrarySelection()
    status.textContent = picker.kind === "replace" ? "Replacing the chat image…" : "Selecting image…"
    try {
      await picker.choose({ id: String(output.id), url: output.url })
      picker.pending = false
      if (this.disposed || this.libraryPicker !== picker) return
      this.closeOutputLibrary()
    } catch (error) {
      picker.pending = false
      if (this.disposed || this.libraryPicker !== picker) return
      this.syncVisibleLibrarySelection()
      status.textContent = error instanceof Error ? error.message : String(error)
    }
  }

  private openOutputLibrary(pick?: Omit<NonNullable<StudioController["libraryPicker"]>, "pending">): void {
    if (this.libraryPicker) return
    this.closeInspector()
    this.resetLibraryUsageFilter()
    this.libraryFolderId = pick ? pick.folderId ?? "" : "__landing__"
    this.libraryPicker = pick ? { ...pick, pending: false } : null
    this.librarySelection.clear()
    if (pick?.initialId) this.librarySelection.add(pick.initialId)
    this.librarySelectionAnchorId = ""
    this.librarySelectionMode = Boolean(pick)
    this.get<HTMLElement>('[data-role="output-library"]').hidden = false
    if (pick) {
      this.libraryPage = 0
      this.get<HTMLInputElement>('[data-role="library-search"]').value = ""
      this.get<HTMLElement>('[data-role="library-search-wrap"]').hidden = true
    }
    if (this.libraryLoaded) {
      // This snapshot belongs to the currently open Studio, not a persistent
      // or cross-account cache. Render it immediately; always refresh below.
      this.renderOutputLibrary()
    } else {
      setOutputLibraryView(
        this.get<HTMLElement>('[data-role="output-library"]'),
        this.get<HTMLElement>('[data-role="library-folders"]'),
        this.get<HTMLElement>('[data-role="library-folder-view"]'),
        pick ? "folder" : "folders",
      )
      this.get<HTMLElement>(pick ? '[data-role="library-grid"]' : '[data-role="library-folder-grid"]').replaceChildren(
        element("div", "ss-empty", "Loading Lumiverse outputs…"),
      )
      this.updateLibrarySelectionControls()
    }
    window.requestAnimationFrame(() => {
      this.root.querySelector<HTMLButtonElement>('[data-role="library-close"]')?.focus({ preventScroll: true })
    })
    this.send("list_library_outputs")
  }

  private closeOutputLibrary(): void {
    const picker = this.libraryPicker
    if (picker?.pending && !this.disposed) return
    this.libraryPicker = null
    this.resetLibraryUsageFilter()
    const library = this.get<HTMLElement>('[data-role="output-library"]')
    if (!library.hidden && !this.disposed) this.ensureConnectionDiscovery()
    library.hidden = true
    this.librarySelection.clear()
    this.librarySelectionMode = false
    this.updateLibrarySelectionControls()
    this.closeNewFolderModal()
    this.closeVisualProfile()
    picker?.onExit?.()
  }

  private openVisualProfile(): void {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    if (!folder?.binding || !this.libraryLoaded || (this.connectionRequestId && !this.connectionHydrated)) return
    this.libraryVisualMode = "profile"
    this.libraryLookId = ""
    this.renderVisualProfile()
    const layer = this.get<HTMLElement>('[data-role="library-visual-profile"]')
    layer.hidden = false
    window.requestAnimationFrame(() => {
      layer.querySelector<HTMLButtonElement>('[data-action="close-visual-profile"]')?.focus({ preventScroll: true })
    })
  }

  private closeVisualProfile(): void {
    const layer = this.root.querySelector<HTMLElement>('[data-role="library-visual-profile"]')
    if (layer) layer.hidden = true
    this.libraryVisualMode = "profile"
    this.libraryLookId = ""
  }

  private openNewFolderModal(): void {
    this.mountDeferredSurface("new-folder-modal")
    const name = this.get<HTMLInputElement>('[data-role="new-folder-name"]')
    name.value = ""
    const unbound = this.root.querySelector<HTMLInputElement>('[data-role="new-folder-type"][value="unbound"]')
    if (unbound) unbound.checked = true
    const chat = this.state.activeChat
    const characterId = String(chat?.character_id || "")
    this.get<HTMLElement>('[data-role="new-folder-chat-hint"]').textContent = chat?.id
      ? "Character folder will follow the active character across every conversation and inherit their current base tags."
      : "Open a character chat before choosing Character folder."
    const characterOption = this.root.querySelector<HTMLInputElement>('[data-role="new-folder-type"][value="character"]')
    if (characterOption) characterOption.disabled = !chat?.id || !characterId
    this.get<HTMLElement>('[data-role="new-folder-modal"]').hidden = false
    window.setTimeout(() => name.focus(), 0)
  }

  private closeNewFolderModal(): void {
    const modal = this.root.querySelector<HTMLElement>('[data-role="new-folder-modal"]')
    if (modal) modal.hidden = true
  }

  private createOutputFolder(): void {
    const name = this.get<HTMLInputElement>('[data-role="new-folder-name"]').value.trim()
    const bindingType = this.root.querySelector<HTMLInputElement>('[data-role="new-folder-type"]:checked')?.value === "character"
      ? "character"
      : "unbound"
    if (!name && bindingType === "unbound") {
      this.setRunStatus("Give the unbound folder a name.", true)
      return
    }
    this.pendingCreatedFolder = { name, bindingType }
    this.send("create_output_folder", { name, bindingType })
    this.closeNewFolderModal()
    this.setRunStatus(bindingType === "character" ? "Creating character visual folder…" : `Creating folder “${name}”…`)
  }

  private toggleLibrarySearch(): void {
    this.librarySearchOpen = !this.librarySearchOpen
    const wrap = this.get<HTMLElement>('[data-role="library-search-wrap"]')
    wrap.hidden = !this.librarySearchOpen
    const input = this.get<HTMLInputElement>('[data-role="library-search"]')
    if (this.librarySearchOpen) window.setTimeout(() => input.focus(), 0)
    else if (input.value) {
      input.value = ""
      this.libraryPage = 0
      this.renderOutputLibrary()
    }
  }

  private toggleLibrarySelectionMode(): void {
    this.librarySelectionMode = !this.librarySelectionMode
    this.librarySelectionAnchorId = ""
    if (!this.librarySelectionMode) {
      this.librarySelection.clear()
      this.librarySelectOnlyNonStarred = false
    }
    this.renderOutputLibrary()
  }

  private activeVisualFolder(): OutputFolder | null {
    const characterId = String(this.state.activeChat?.character_id || "")
    if (!characterId) return null
    return this.state.outputFolders.find((folder) =>
      folder.binding?.type === "character" && folder.binding.characterId === characterId,
    ) || null
  }

  private hydrateActiveVisualStack(force = false): boolean {
    const folder = this.activeVisualFolder()
    const binding = folder?.binding
    if (!folder || !binding?.enabled || this.pendingDraftRestore) return false
    // Refreshing presets must not replace a stack the user selected or edited.
    if (!force && this.hydratedVisualCharacterId === binding.characterId) return false

    let checkpointLoaded = !binding.checkpoint
    let profileChanged = false
    if (binding.checkpoint) {
      const modelSelect = this.get<HTMLSelectElement>('[data-role="model"]')
      const normalized = normalizeModelName(binding.checkpoint)
      const matchingOption = [...modelSelect.options].find((option) => {
        const candidate = normalizeModelName(option.value)
        return candidate === normalized || candidate.endsWith(normalized) || normalized.endsWith(candidate)
      })
      if (matchingOption) {
        if (modelSelect.value !== matchingOption.value) profileChanged = true
        modelSelect.value = matchingOption.value
        checkpointLoaded = true
        this.updateFamilyChip()
        this.renderLoras()
        this.renderStack()
      }
    }

    const preset = this.state.stackPresets.find((candidate) => candidate.id === binding.stackPresetId)
    const items = preset?.items?.length ? preset.items : binding.stackSnapshot || []
    if (items.length) {
      profileChanged = true
      this.state.stack = items.map((item) => {
        const lora = this.installedLora(item.name) || manualLora(item.name, item.title, item.sourceUrl)
        return {
          lora,
          weight: clamp(Number(item.weight) || 1, -10, 10),
          enabled: item.enabled !== false,
          useTrigger: Boolean(item.useTrigger && lora.triggerPhrase),
        }
      })
      this.setStackPresetSelection(preset?.id || "")
      this.renderStack()
    }

    if (!checkpointLoaded) {
      if (profileChanged) this.scheduleStudioProfileSync()
      if (this.state.models.length) {
        this.setRunStatus(`“${binding.checkpoint}” from ${folder.name} is not available on this SwarmUI connection.`, true)
      }
      return items.length > 0
    }

    this.hydratedVisualCharacterId = binding.characterId
    const loadedParts = [
      binding.checkpoint ? `checkpoint “${binding.checkpoint}”` : "",
      preset ? `stack “${preset.name}”` : items.length ? "Custom stack" : "",
    ].filter(Boolean)
    if (loadedParts.length) {
      this.setRunStatus(`Loaded ${loadedParts.join(" and ")} from ${folder.name} visuals.`)
    }
    if (profileChanged) this.scheduleStudioProfileSync()
    return loadedParts.length > 0
  }

  private saveVisualProfile(): void {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    if (!folder?.binding) return
    const selectedStackValue = this.get<HTMLSelectElement>('[data-role="visual-stack"]').value
    const selectedStackId = selectedStackValue === "__custom__" ? "" : selectedStackValue
    const selectedStack = this.state.stackPresets.find((preset) => preset.id === selectedStackId)
    const profile = {
      ...this.readRecipeEditor("base"),
      animaReference: this.get<HTMLInputElement>('[data-role="visual-anima-reference"]').checked,
      animaReferenceUrl: this.get<HTMLInputElement>('[data-role="visual-anima-url"]').value.trim(),
      positivePrompt: this.get<HTMLTextAreaElement>('[data-role="visual-positive"]').value,
      negativePrompt: this.get<HTMLTextAreaElement>('[data-role="visual-negative"]').value,
      checkpoint: this.get<HTMLSelectElement>('[data-role="visual-checkpoint"]').value,
      stackPresetId: selectedStackId,
      stackSnapshot: selectedStack?.items || (selectedStackValue === "__custom__" ? folder.binding.stackSnapshot : []),
      enabled: this.get<HTMLInputElement>('[data-role="visual-enabled"]').checked,
    }
    folder.binding = { ...folder.binding, ...profile }
    this.send("update_output_folder_profile", { folderId: folder.id, profile })
    if (folder.binding.characterId === String(this.state.activeChat?.character_id || "")) {
      this.hydratedVisualCharacterId = ""
      this.hydrateActiveVisualStack(true)
    }
    this.updateActiveVisualPill()
    this.updateTriggerSummary()
    this.scheduleStudioProfileSync()
    this.closeVisualProfile()
    this.setRunStatus(`Saving visual binding for “${folder.name}”…`)
  }

  private activateLibraryLook(lookId: string): void {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    if (!folder?.binding || !folder.binding.looks.some((look) => look.id === lookId)) return
    folder.binding = { ...folder.binding, activeLookId: lookId }
    this.send("select_character_look", { characterId: folder.binding.characterId, lookId })
    this.renderLibraryLookEditor()
    this.setRunStatus(`Activating ${folder.binding.looks.find((look) => look.id === lookId)?.name || "character look"}…`)
  }

  private showLibraryVisualProfile(): void {
    this.libraryVisualMode = "profile"
    this.libraryLookId = ""
    this.renderVisualProfile()
  }

  private openLibraryLook(lookId: string): void {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    if (!folder?.binding) return
    this.libraryVisualMode = "look"
    this.libraryLookId = folder.binding.looks.some((look) => look.id === lookId) ? lookId : ""
    this.renderLibraryLookEditor()
    window.requestAnimationFrame(() => this.get<HTMLInputElement>('[data-role="library-look-name"]').focus({ preventScroll: true }))
  }

  private currentLibraryLook(): CharacterVisualLook | null {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    return folder?.binding?.looks.find((look) => look.id === this.libraryLookId) || null
  }

  private renderLibraryLookEditor(): void {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    if (!folder?.binding) return this.closeVisualProfile()
    const look = this.currentLibraryLook()
    this.libraryVisualMode = "look"
    this.get<HTMLElement>('[data-role="library-lookbook-nav"]').dataset.mode = "look"
    for (const card of this.root.querySelectorAll<HTMLElement>('[data-role="library-look-list"] [data-look-id]')) {
      card.dataset.selected = String(card.dataset.lookId === this.libraryLookId)
      if (card.dataset.selected === "true") card.setAttribute("aria-current", "page")
      else card.removeAttribute("aria-current")
    }
    this.get<HTMLElement>('[data-role="library-visual-profile-panel"]').hidden = true
    this.get<HTMLElement>('[data-role="library-profile-footer"]').hidden = true
    this.get<HTMLElement>('[data-role="library-look-editor"]').hidden = false
    this.get<HTMLElement>('[data-role="library-look-footer"]').hidden = false
    this.get<HTMLElement>('[data-role="visual-profile-title"]').textContent = look ? `Edit ${look.name}` : `Add a ${folder.name} look`
    this.get<HTMLElement>('[data-role="visual-profile-subtitle"]').textContent = "Outfit and continuity details layered onto the character identity"
    const set = (role: string, value: string) => {
      this.get<HTMLInputElement | HTMLTextAreaElement>(`[data-role="${role}"]`).value = value
    }
    this.populateRecipeEditor("look", look)
    set("library-look-name", look?.name || "")
    set("library-look-aliases", look?.aliases.join(", ") || "")
    set("library-look-outfit", look?.outfitPrompt || "")
    set("library-look-negative", look?.negativePrompt || "")
    set("library-look-triggers", look?.triggerWords.join(", ") || "")
    set("library-look-reference", look?.referenceImageUrl || "")
    this.get<HTMLSelectElement>('[data-role="library-look-anima-reference"]').value = look?.animaReference || "inherit"
    set("library-look-thumbnail", look?.thumbnailUrl || "")
    set("library-look-notes", look?.notes || "")
    const checkpoint = this.get<HTMLSelectElement>('[data-role="library-look-checkpoint"]')
    checkpoint.replaceChildren()
    const inherited = element("option", "", "Inherit character checkpoint")
    inherited.value = ""
    checkpoint.appendChild(inherited)
    for (const model of this.state.models) {
      const option = element("option", "", model.label || model.id)
      option.value = model.id
      checkpoint.appendChild(option)
    }
    if (look?.checkpoint && ![...checkpoint.options].some((option) => option.value === look.checkpoint)) {
      const retained = element("option", "", `${look.checkpoint} · saved`)
      retained.value = look.checkpoint
      checkpoint.appendChild(retained)
    }
    checkpoint.value = look?.checkpoint || ""
    const stack = this.get<HTMLSelectElement>('[data-role="library-look-stack"]')
    stack.replaceChildren()
    const none = element("option", "", "No additional LoRAs")
    none.value = ""
    stack.appendChild(none)
    if (this.state.stack.length) {
      const current = element("option", "", `Current Studio stack · ${this.state.stack.length}`)
      current.value = "__studio__"
      stack.appendChild(current)
    }
    for (const preset of this.state.stackPresets) {
      const option = element("option", "", `${preset.name} · ${preset.items.length}`)
      option.value = preset.id
      stack.appendChild(option)
    }
    stack.value = look?.stackPresetId || (look?.stackSnapshot.length ? "__studio__" : "")
    const remove = this.root.querySelector<HTMLButtonElement>('[data-action="library-delete-look"]')
    const activate = this.root.querySelector<HTMLButtonElement>('[data-action="library-set-active-look"]')
    if (remove) remove.disabled = !look || look.id === "default"
    if (activate) activate.disabled = !look || look.id === folder.binding.activeLookId
  }

  private libraryLookPayload(): CharacterVisualLook | null {
    const name = this.get<HTMLInputElement>('[data-role="library-look-name"]').value.trim()
    if (!name) {
      this.setRunStatus("Give this look a name.", true)
      return null
    }
    const existing = this.currentLibraryLook()
    const list = (value: string) => value.split(/[,|\n]+/).map((item) => item.trim()).filter(Boolean)
    const stackValue = this.get<HTMLSelectElement>('[data-role="library-look-stack"]').value
    return {
      ...this.readRecipeEditor("look"),
      animaReference: this.get<HTMLSelectElement>('[data-role="library-look-anima-reference"]').value as CharacterVisualLook["animaReference"],
      id: existing?.id || "",
      name,
      aliases: list(this.get<HTMLInputElement>('[data-role="library-look-aliases"]').value),
      outfitPrompt: this.get<HTMLTextAreaElement>('[data-role="library-look-outfit"]').value,
      negativePrompt: this.get<HTMLTextAreaElement>('[data-role="library-look-negative"]').value,
      checkpoint: this.get<HTMLSelectElement>('[data-role="library-look-checkpoint"]').value,
      stackPresetId: stackValue === "__studio__" ? "" : stackValue,
      stackSnapshot: stackValue === "__studio__" ? this.stackExportItems() : [],
      referenceImageId: existing?.referenceImageId || "",
      referenceImageUrl: this.get<HTMLInputElement>('[data-role="library-look-reference"]').value.trim(),
      thumbnailImageId: existing?.thumbnailImageId || "",
      thumbnailUrl: this.get<HTMLInputElement>('[data-role="library-look-thumbnail"]').value.trim(),
      triggerWords: list(this.get<HTMLInputElement>('[data-role="library-look-triggers"]').value),
      notes: this.get<HTMLTextAreaElement>('[data-role="library-look-notes"]').value,
      updatedAt: Date.now(),
    }
  }

  private saveLibraryLook(): void {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    const look = this.libraryLookPayload()
    if (!folder?.binding || !look) return
    this.send("save_character_look", { characterId: folder.binding.characterId, look, activate: true })
    this.setRunStatus(`Saving and activating “${look.name}”…`)
  }

  private deleteLibraryLook(): void {
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    const look = this.currentLibraryLook()
    if (!folder?.binding || !look || look.id === "default") return
    if (!window.confirm(`Delete the “${look.name}” look?`)) return
    this.send("delete_character_look", { characterId: folder.binding.characterId, lookId: look.id })
    this.libraryVisualMode = "profile"
    this.libraryLookId = ""
    this.setRunStatus(`Deleting “${look.name}”…`)
  }

  private toggleActiveVisualBinding(): void {
    const folder = this.activeVisualFolder()
    if (!folder?.binding) return
    const enabled = !folder.binding.enabled
    folder.binding = { ...folder.binding, enabled }
    this.send("update_output_folder_profile", {
      folderId: folder.id,
      profile: { ...folder.binding, enabled },
    })
    this.updateActiveVisualPill()
    this.updateTriggerSummary()
    this.scheduleStudioProfileSync()
    if (!this.get<HTMLElement>('[data-role="output-library"]').hidden) this.renderOutputLibrary()
    this.setRunStatus(`${folder.name} visuals ${enabled ? "enabled" : "disabled"}.`)
  }

  private updateActiveVisualPill(): void {
    this.renderActiveStyle()
    const pill = this.root.querySelector<HTMLButtonElement>('[data-role="active-visual-pill"]')
    if (!pill) return
    const folder = this.activeVisualFolder()
    pill.hidden = !folder?.binding
    if (!folder?.binding) return
    pill.textContent = `Visuals: ${folder.name}`
    pill.dataset.enabled = String(folder.binding.enabled)
    pill.setAttribute("aria-pressed", pill.dataset.enabled)
    pill.title = folder.binding.enabled
      ? `Using “${folder.name}” character visuals. Click to disable them for this character.`
      : `“${folder.name}” character visuals are disabled. Click to enable.`
  }

  private toggleActivePersonaVisual(): void {
    const visuals = this.state.chatVisuals
    const presetId = visuals?.personaBinding?.presetId || ""
    if (!visuals?.activePersona || !presetId) return
    const enabled = visuals.personaBinding.enabled === false
    visuals.personaBinding = { presetId, enabled }
    this.send("bind_persona_visual_preset", {
      binding: visuals.personaBinding,
      currentStack: this.stackExportItems(),
    })
    this.updateActivePersonaVisualPill()
    this.scheduleStudioProfileSync()
    this.setRunStatus(`${visuals.activePersona.name} persona visuals ${enabled ? "enabled" : "disabled"}.`)
  }

  private updateActivePersonaVisualPill(): void {
    const pill = this.root.querySelector<HTMLButtonElement>('[data-role="active-persona-visual-pill"]')
    if (!pill) return
    const visuals = this.state.chatVisuals
    const preset = visuals?.personaPresets?.find((candidate) =>
      candidate.id === visuals.personaBinding?.presetId,
    ) || null
    pill.hidden = !visuals?.activePersona || !preset
    if (!visuals?.activePersona || !preset) return
    pill.textContent = `Persona: ${visuals.activePersona.name}`
    pill.dataset.enabled = String(visuals.personaBinding.enabled !== false)
    pill.setAttribute("aria-pressed", pill.dataset.enabled)
    pill.title = visuals.personaBinding.enabled !== false
      ? `Using persona visual profile “${preset.name}”. Click to disable it.`
      : `Persona visual profile “${preset.name}” is disabled. Click to enable.`
  }

  private renderVisualProfile(): void {
    this.mountDeferredSurface("library-visual-profile")
    const panel = this.get<HTMLElement>('[data-role="library-visual-profile"]')
    const folder = this.state.outputFolders.find((candidate) => candidate.id === this.libraryFolderId)
    if (!folder?.binding) {
      panel.hidden = true
      return
    }
    this.get<HTMLElement>('[data-role="library-lookbook-nav"]').dataset.mode = "profile"
    for (const card of this.root.querySelectorAll<HTMLElement>('[data-role="library-look-list"] [data-look-id]')) {
      card.dataset.selected = "false"
      card.removeAttribute("aria-current")
    }
    this.get<HTMLElement>('[data-role="library-visual-profile-panel"]').hidden = false
    this.get<HTMLElement>('[data-role="library-profile-footer"]').hidden = false
    this.get<HTMLElement>('[data-role="library-look-editor"]').hidden = true
    this.get<HTMLElement>('[data-role="library-look-footer"]').hidden = true
    this.get<HTMLElement>('[data-role="visual-profile-title"]').textContent = `${folder.name} visuals`
    this.get<HTMLElement>('[data-role="visual-profile-subtitle"]').textContent = "Base generation profile and named continuity looks"
    this.get<HTMLElement>('[data-role="visual-profile-state"]').textContent = folder.binding.enabled ? "Active" : "Disabled"
    this.populateRecipeEditor("base", folder.binding)
    this.get<HTMLInputElement>('[data-role="visual-anima-reference"]').checked = folder.binding.animaReference === true
    this.get<HTMLInputElement>('[data-role="visual-anima-url"]').value = folder.binding.animaReferenceUrl || ""
    this.get<HTMLInputElement>('[data-role="visual-enabled"]').checked = folder.binding.enabled
    this.get<HTMLTextAreaElement>('[data-role="visual-positive"]').value = folder.binding.positivePrompt
    this.get<HTMLTextAreaElement>('[data-role="visual-negative"]').value = folder.binding.negativePrompt
    const checkpoint = this.get<HTMLSelectElement>('[data-role="visual-checkpoint"]')
    checkpoint.replaceChildren()
    const current = element("option", "", "Use current Studio checkpoint")
    current.value = ""
    checkpoint.appendChild(current)
    if (folder.binding.checkpoint && !this.state.models.some((model) => model.id === folder.binding?.checkpoint)) {
      const retained = element("option", "", `${folder.binding.checkpoint} · saved`)
      retained.value = folder.binding.checkpoint
      checkpoint.appendChild(retained)
    }
    for (const model of this.state.models) {
      const option = element("option", "", model.label || model.id)
      option.value = model.id
      checkpoint.appendChild(option)
    }
    checkpoint.value = folder.binding.checkpoint || ""
    const stack = this.get<HTMLSelectElement>('[data-role="visual-stack"]')
    stack.replaceChildren()
    const none = element("option", "", "No bound stack")
    none.value = ""
    stack.appendChild(none)
    for (const preset of this.state.stackPresets) {
      const option = element("option", "", `${preset.name} · ${preset.items.length}`)
      option.value = preset.id
      stack.appendChild(option)
    }
    if (folder.binding.stackSnapshot?.length && !folder.binding.stackPresetId) {
      const custom = element("option", "", `Custom snapshot · ${folder.binding.stackSnapshot.length}`)
      custom.value = "__custom__"
      stack.appendChild(custom)
    }
    stack.value = this.state.stackPresets.some((preset) => preset.id === folder.binding?.stackPresetId)
      ? folder.binding.stackPresetId
      : folder.binding.stackSnapshot?.length
        ? "__custom__"
      : ""
    const lookList = this.get<HTMLElement>('[data-role="library-look-list"]')
    lookList.replaceChildren()
    const looks = folder.binding.looks || []
    this.get<HTMLElement>('[data-role="library-look-count"]').textContent = `${looks.length} look${looks.length === 1 ? "" : "s"}`
    for (const look of looks) {
      const card = element("button", "ss-library-look-card")
      card.dataset.action = "library-edit-look"
      card.dataset.lookId = look.id
      card.dataset.active = String(look.id === folder.binding.activeLookId)
      card.dataset.selected = String(this.libraryVisualMode === "look" && look.id === this.libraryLookId)
      if (card.dataset.selected === "true") card.setAttribute("aria-current", "page")
      card.type = "button"
      card.title = `Edit ${look.name}`
      const preview = element("span", "ss-library-look-preview")
      const thumbnail = look.thumbnailUrl || look.referenceImageUrl
      if (thumbnail) {
        const image = element("img")
        image.src = thumbnail
        image.alt = ""
        preview.appendChild(image)
      } else {
        preview.innerHTML = FOLDER_ICON
      }
      const copy = element("span", "ss-library-look-copy")
      const title = element("span", "ss-library-look-title")
      title.appendChild(element("strong", "", look.name))
      if (look.id === folder.binding.activeLookId) title.appendChild(element("span", "ss-library-look-active", "Active"))
      copy.append(
        title,
        element("span", "ss-muted ss-tiny", look.outfitPrompt || (look.id === "default" ? "Identity baseline" : "No outfit prompt yet")),
      )
      card.append(preview, copy)
      lookList.appendChild(card)
    }
    if (this.libraryVisualMode === "look") this.renderLibraryLookEditor()
  }

  private async deleteSelectedOutputFolder(): Promise<void> {
    if (this.folderDeleteAbort) return
    const folder = this.state.outputFolders.find((item) => item.id === this.libraryFolderId)
    if (folder?.id === FAVORITES_FOLDER_ID) {
      this.setRunStatus("Favorites is a built-in collection and cannot be deleted.", true)
      return
    }
    if (!folder) return
    const abort = this.folderDeleteAbort = new AbortController()
    const dialog = document.createElement("dialog")
    dialog.className = "ss-confirm-folder"
    dialog.setAttribute("aria-labelledby", "ss-confirm-folder-title")
    dialog.setAttribute("aria-describedby", "ss-confirm-folder-description")
    dialog.innerHTML = `<h2 id="ss-confirm-folder-title">Delete folder?</h2><p class="ss-confirm-folder-name"></p><p id="ss-confirm-folder-description">This removes the folder and its organization. Its images stay in Lumiverse. This cannot be undone.</p><div class="ss-avatar-crop-actions"><button type="button" class="ss-button" data-confirm="cancel" autofocus>Cancel</button><button type="button" class="ss-button ss-button-danger" data-confirm="delete">Delete folder</button></div>`
    dialog.querySelector(".ss-confirm-folder-name")!.textContent = folder.name
    const previousFocus = document.activeElement as HTMLElement | null
    const confirmed = await new Promise<boolean>(resolve => {
      const finish = (accepted: boolean) => {
        abort.signal.removeEventListener("abort", cancel)
        dialog.close(); dialog.remove(); resolve(accepted)
      }
      const cancel = () => finish(false)
      abort.signal.addEventListener("abort", cancel, { once: true })
      dialog.addEventListener("cancel", event => { event.preventDefault(); cancel() })
      dialog.querySelector('[data-confirm="cancel"]')!.addEventListener("click", cancel)
      dialog.querySelector('[data-confirm="delete"]')!.addEventListener("click", () => finish(true))
      const modalMount = this.root.querySelector(".ss-shell") || this.root
      modalMount.append(dialog); dialog.showModal()
    })
    this.folderDeleteAbort = null
    if (this.disposed) return
    if (previousFocus?.isConnected) previousFocus.focus()
    if (!confirmed || !this.state.outputFolders.some(item => item.id === folder.id)) return
    this.send("delete_output_folder", { folderId: folder.id })
    this.libraryFolderId = isManagedExpressionFolder(folder.id) ? LIBRARY_EXPRESSIONS_GROUP : "__landing__"
    this.libraryPage = 0
  }

  private changeLibraryPage(delta: number): void {
    const filtered = this.filteredLibraryOutputs()
    const pages = Math.max(1, Math.ceil(filtered.length / this.currentLibraryPageSize()))
    this.libraryPage = clamp(this.libraryPage + delta, 0, pages - 1)
    this.librarySelectionAnchorId = ""
    this.renderOutputLibrary()
    // A new page should start at its first row, even if the prior page was scrolled.
    this.get<HTMLElement>('[data-role="library-grid"]').scrollTop = 0
  }

  private currentLibraryPageSize(): number {
    return this.libraryPageSize
  }

  private nextLibraryPreviewShape() {
    const index = LIBRARY_PREVIEW_SHAPES.indexOf(this.libraryPreviewShape)
    return LIBRARY_PREVIEW_SHAPES[(index + 1) % LIBRARY_PREVIEW_SHAPES.length]
  }

  private updateLibraryPreviewControls(): void {
    const current = this.libraryPreviewShape
    const next = this.nextLibraryPreviewShape()
    const grid = this.get<HTMLElement>('[data-role="library-grid"]')
    grid.style.setProperty("--ss-library-preview-ratio", String(current.ratio))
    grid.style.setProperty("--ss-library-preview-fit", current.name === "square" ? "cover" : "contain")
    const button = this.get<HTMLButtonElement>('[data-action="cycle-library-preview"]')
    button.innerHTML = next.icon + "<span>" + next.label + "</span>"
    button.setAttribute("aria-label", "Switch previews to " + next.label.toLowerCase())
    button.title = current.label + " previews. Switch to " + next.label.toLowerCase() + "."
  }

  private cycleLibraryPreview(): void {
    const pageStart = this.libraryPage * this.libraryPageSize
    const selectedId = this.libraryPicker && this.librarySelection.values().next().value
    const selectedIndex = selectedId
      ? this.filteredLibraryOutputs().findIndex(output => String(output.id) === selectedId) : -1
    const anchor = selectedIndex >= pageStart && selectedIndex < pageStart + this.libraryPageSize
      ? selectedIndex : pageStart
    this.libraryPreviewShape = this.nextLibraryPreviewShape()
    this.updateLibraryPreviewControls()
    this.measureLibraryPageSize(anchor)
    this.renderOutputLibrary()
    this.get<HTMLElement>('[data-role="library-grid"]').scrollTop = 0
    this.persistWorkspaceState()
  }

  private measureLibraryPageSize(anchor = this.libraryPage * this.libraryPageSize): boolean {
    const grid = this.get<HTMLElement>('[data-role="library-grid"]')
    const style = window.getComputedStyle(grid)
    // Grid tracks report column widths. Convert to tile heights before counting rows.
    const tracks = style.gridTemplateColumns.trim().split(/\s+/)
    const tile = (Number.parseFloat(tracks[0]) - 2) / this.libraryPreviewShape.ratio + 2
    const gap = Number.parseFloat(style.rowGap) || 0
    const height = grid.clientHeight - (Number.parseFloat(style.paddingTop) || 0) - (Number.parseFloat(style.paddingBottom) || 0)
    const rows = tile > 0 ? Math.ceil(height / (tile + gap)) : 0
    const size = outputLibraryPageSize(window.innerWidth, tracks.length, rows)
    if (size === this.libraryPageSize) return false
    this.libraryPage = Math.floor(anchor / size)
    this.librarySelectionAnchorId = ""
    this.libraryPageSize = size
    return true
  }

  private libraryPageOutputs(): any[] {
    const filtered = this.filteredLibraryOutputs()
    const pageSize = this.currentLibraryPageSize()
    return filtered.slice(
      this.libraryPage * pageSize,
      (this.libraryPage + 1) * pageSize,
    )
  }

  private resetLibraryUsageFilter(): void {
    if (this.libraryUsageFilter !== "all" || isManagedExpressionFolder(this.libraryFolderId)) {
      this.librarySelection.clear()
      this.librarySelectionAnchorId = ""
    }
    this.libraryUsageFilter = "all"
  }

  private matchingExpressionOutputs(): any[] {
    if (!isManagedExpressionFolder(this.libraryFolderId) || this.libraryPicker || !["original", "unused"].includes(this.libraryUsageFilter)) return []
    return this.filteredLibraryOutputs().filter(output => !this.librarySelectOnlyNonStarred || !this.isOutputFavorite(String(output.id)))
  }

  private selectMatchingExpressionOutputs(): void {
    if (!this.libraryLoaded || this.libraryInventoryPending || Boolean(this.libraryExpressionDeleteRequestId) || !this.librarySelectionMode) return
    const outputs = this.matchingExpressionOutputs()
    this.librarySelection.clear()
    for (const output of outputs.slice(0, 200)) this.librarySelection.add(String(output.id))
    this.librarySelectionAnchorId = ""
    this.syncVisibleLibrarySelection()
  }

  private librarySelectablePageOutputs(): any[] {
    const outputs = this.libraryPageOutputs()
    return this.librarySelectOnlyNonStarred
      ? outputs.filter((output) => !this.isOutputFavorite(String(output.id)))
      : outputs
  }

  private toggleLibraryPageSelection(): void {
    const ids = this.librarySelectablePageOutputs().map((output) => String(output.id))
    const allSelected = ids.length > 0 && ids.every((id) => this.librarySelection.has(id))
    for (const id of ids) {
      if (allSelected) this.librarySelection.delete(id)
      else this.librarySelection.add(id)
    }
    this.librarySelectionAnchorId = ids.at(-1) || ""
    this.syncVisibleLibrarySelection()
  }

  private setLibrarySelection(imageId: string, selected: boolean, extendRange: boolean): void {
    const picker = this.libraryPicker
    if (picker) {
      if (picker.pending || imageId === picker.excludedId) return
      this.librarySelection.clear()
      if (selected) this.librarySelection.add(imageId)
      return
    }
    const pageIds = this.libraryPageOutputs().map((output) => String(output.id))
    const anchorIndex = pageIds.indexOf(this.librarySelectionAnchorId)
    const currentIndex = pageIds.indexOf(imageId)
    if (extendRange && anchorIndex >= 0 && currentIndex >= 0) {
      const start = Math.min(anchorIndex, currentIndex)
      const end = Math.max(anchorIndex, currentIndex)
      for (const id of pageIds.slice(start, end + 1)) {
        if (selected) this.librarySelection.add(id)
        else this.librarySelection.delete(id)
      }
    } else if (selected) {
      this.librarySelection.add(imageId)
    } else {
      this.librarySelection.delete(imageId)
    }
    this.librarySelectionAnchorId = imageId
  }

  private updateLibrarySelectionControls(): void {
    const selected = this.librarySelection.size
    const partial = !this.libraryLoaded
    for (const action of ["toggle-library-selection", "delete-output-folder", "select-library-page", "bulk-move-outputs", "bulk-favorite-outputs", "bulk-delete-outputs", "upload-library-image"]) {
      const button = this.root.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)
      if (button) button.disabled = partial
    }
    this.get<HTMLButtonElement>('[data-action="bulk-send-character-gallery"]').disabled = partial || !selected || !this.state.activeChat?.character_id || !this.state.permissions.characters || !this.state.permissions.images || this.characterImageActionPending
    const library = this.get<HTMLElement>('[data-role="output-library"]')
    const picker = this.libraryPicker
    const reference = picker?.kind === "reference"
    library.dataset.selectionMode = String(this.librarySelectionMode)
    library.dataset.picker = picker?.kind ?? ""
    library.dataset.pickerBound = String(Boolean(picker?.folderId))
    this.get<HTMLElement>('[data-role="library-heading"]').textContent = reference ? "Choose reference output"
      : picker?.kind === "saved" ? "Choose saved image" : "Output library"
    const replacebar = this.get<HTMLElement>('[data-role="library-replacebar"]')
    replacebar.hidden = !picker
    this.get<HTMLButtonElement>('[data-role="library-close"]').disabled = Boolean(picker?.pending)
    if (picker) {
      const output = this.selectedLibraryPick()
      const status = this.get<HTMLElement>('[data-role="library-replace-status"]')
      if (!picker.pending) {
        status.textContent = reference
          ? (output ? "One reference selected" : "Select a reference from this character folder.")
          : picker.kind === "saved" ? (output ? "One image selected" : "Select an image from this character folder.")
            : (output ? `Replace with ${output.original_filename || "the selected image"}?` : "Choose one image to replace the illustration in chat.")
      }
      const confirm = this.get<HTMLButtonElement>('[data-action="confirm-library-pick"]')
      confirm.disabled = !output?.url || picker.pending
      confirm.querySelector("span")!.textContent = reference ? "Use reference" : picker.kind === "saved" ? "Use image" : "Replace image"
      const cancel = replacebar.querySelector<HTMLButtonElement>('[data-action="close-output-library"]')
      if (cancel) cancel.disabled = picker.pending
    }
    this.get<HTMLElement>('[data-role="library-selectbar"]').hidden = !this.librarySelectionMode || Boolean(picker)
    this.get<HTMLElement>('[data-role="library-selection-count"]').textContent =
      this.librarySelectionMode ? `${selected} selected` : "Select"
    const pageIds = this.librarySelectionMode ? this.librarySelectablePageOutputs().map((output) => String(output.id)) : []
    const allPageSelected = pageIds.length > 0 && pageIds.every((id) => this.librarySelection.has(id))
    const selectPage = this.get<HTMLButtonElement>('[data-role="library-select-page"]')
    selectPage.hidden = !this.librarySelectionMode
    selectPage.disabled = partial || pageIds.length === 0
    selectPage.textContent = allPageSelected
      ? (this.librarySelectOnlyNonStarred ? "Clear non-starred" : "Clear page")
      : (this.librarySelectOnlyNonStarred ? "Select non-starred" : "Select page")
    const nonStarred = this.get<HTMLElement>('[data-role="library-nonstarred"]')
    nonStarred.hidden = !this.librarySelectionMode
    this.get<HTMLInputElement>('[data-role="library-select-nonstarred"]').checked = this.librarySelectOnlyNonStarred
    const favoriteButton = this.get<HTMLButtonElement>('[data-action="bulk-favorite-outputs"]')
    const selectedIds = [...this.librarySelection]
    const managed = isManagedExpressionFolder(this.libraryFolderId) && !picker
    const usageSelect = this.get<HTMLSelectElement>('[data-role="library-usage"]')
    usageSelect.disabled = Boolean(this.libraryExpressionDeleteRequestId)
    const matching = this.get<HTMLButtonElement>('[data-role="library-select-matching"]')
    const candidates = managed && this.librarySelectionMode ? this.matchingExpressionOutputs() : []
    matching.hidden = !managed || !this.librarySelectionMode || !["unused", "original"].includes(this.libraryUsageFilter)
    matching.disabled = partial || Boolean(this.libraryInventoryPending) || Boolean(this.libraryExpressionDeleteRequestId) || !candidates.length
    matching.textContent = `Select ${Math.min(candidates.length, 200)} matching${candidates.length > 200 ? " (first 200)" : ""}`
    if (managed) {
      const selectedSet = new Set(selectedIds)
      const folderIds = new Set(this.state.outputFolders.find(folder => folder.id === this.libraryFolderId)?.imageIds || [])
      const selectedOutputs = this.state.libraryOutputs.filter(output => selectedSet.has(String(output.id)) && folderIds.has(String(output.id)))
      const safe = selectedOutputs.length === selected && selectedOutputs.every(output => ["unused", "original"].includes(libraryCastUsage(output)))
      const deleteSelected = this.get<HTMLButtonElement>('[data-action="bulk-delete-outputs"]')
      deleteSelected.disabled = partial || Boolean(this.libraryInventoryPending) || Boolean(this.libraryExpressionDeleteRequestId) || !safe || selected > 200
      deleteSelected.title = safe ? "Recheck current Cast usage before deleting" : "Current Cast assets and unchecked images are protected here"
    }
    const allFavorite = selectedIds.length > 0 && selectedIds.every((id) => this.isOutputFavorite(id))
    favoriteButton.dataset.active = String(allFavorite)
    favoriteButton.innerHTML = `${STAR_ICON}<span>${allFavorite ? "Unfavorite" : "Favorite"}</span>`
    this.get<HTMLElement>('[data-role="library-selection-actions"]').hidden = selected === 0
  }

  private syncVisibleLibrarySelection(): void {
    for (const check of this.root.querySelectorAll<HTMLInputElement>(
      '[data-role="library-output-check"]',
    )) {
      const imageId = check.dataset.imageId || ""
      const card = check.closest<HTMLElement>(".ss-library-output")
      if (card) this.updateLibraryOutputSelection(card, imageId)
    }
    this.updateLibrarySelectionControls()
  }

  private updateLibraryOutputSelection(card: HTMLElement, imageId: string): void {
    const picker = this.libraryPicker
    const unavailable = Boolean(picker && (picker.pending || imageId === picker.excludedId))
    card.dataset.selected = String(this.librarySelection.has(imageId))
    const open = card.querySelector<HTMLButtonElement>(".ss-library-output-button")
    const check = card.querySelector<HTMLInputElement>('input[data-role="library-output-check"]')
    if (open) {
      open.disabled = unavailable
      if (picker) open.setAttribute("aria-pressed", card.dataset.selected)
      else open.removeAttribute("aria-pressed")
    }
    if (check) {
      check.checked = card.dataset.selected === "true"
      check.disabled = unavailable
    }
  }

  private bulkMoveOutputs(): void {
    const imageIds = [...this.librarySelection]
    if (!imageIds.length) return
    this.openMoveFolderModal(imageIds)
  }

  private bulkFavoriteOutputs(): void {
    const imageIds = [...this.librarySelection]
    if (!imageIds.length) return
    const favorite = !imageIds.every((id) => this.isOutputFavorite(id))
    this.send("bulk_set_output_favorite", { imageIds, favorite })
    this.setRunStatus(
      `${favorite ? "Favoriting" : "Removing from Favorites"} ${imageIds.length} output${imageIds.length === 1 ? "" : "s"}…`,
    )
  }

  private openMoveFolderModal(imageIds: string[]): void {
    this.pendingMoveImageIds = [...new Set(imageIds.map(String).filter(Boolean))]
    if (!this.pendingMoveImageIds.length) return
    this.mountDeferredSurface("move-folder-modal")
    this.get<HTMLElement>('[data-role="move-folder-description"]').textContent =
      `Move ${this.pendingMoveImageIds.length} output${this.pendingMoveImageIds.length === 1 ? "" : "s"} to:`
    const list = this.get<HTMLElement>('[data-role="move-folder-list"]')
    list.replaceChildren()
    const addChoice = (folderId: string, label: string, count = "") => {
      const button = element("button", "ss-button ss-move-folder-choice")
      button.dataset.action = "move-folder-choice"
      button.dataset.folderId = folderId
      button.append(element("span", "", label), element("span", "ss-muted ss-tiny", count))
      list.appendChild(button)
    }
    addChoice("", "Unfiled")
    for (const folder of this.state.outputFolders) addChoice(folder.id, folder.name, `${folder.imageIds.length} images`)
    this.get<HTMLElement>('[data-role="move-folder-modal"]').hidden = false
  }

  private closeMoveFolderModal(): void {
    const modal = this.root.querySelector<HTMLElement>('[data-role="move-folder-modal"]')
    if (modal) modal.hidden = true
    this.pendingMoveImageIds = []
  }

  private confirmMoveFolder(folderId: string): void {
    const imageIds = [...this.pendingMoveImageIds]
    if (!imageIds.length) return
    this.send("bulk_move_outputs", { imageIds, folderId })
    this.closeMoveFolderModal()
    this.setRunStatus(`Moving ${imageIds.length} output${imageIds.length === 1 ? "" : "s"}…`)
  }

  private bulkDeleteOutputs(): void {
    const imageIds = [...this.librarySelection]
    if (!imageIds.length) return
    const managed = isManagedExpressionFolder(this.libraryFolderId) && !this.libraryPicker
    if (managed) {
      if (!this.libraryLoaded || this.libraryInventoryPending || Boolean(this.libraryExpressionDeleteRequestId) || imageIds.length > 200) return
      const folderIds = new Set(this.state.outputFolders.find(folder => folder.id === this.libraryFolderId)?.imageIds || [])
      const selected = new Set(imageIds)
      const expectedUsage = Object.fromEntries(this.state.libraryOutputs.filter(output => selected.has(String(output.id)) && folderIds.has(String(output.id))).map(output => [String(output.id), libraryCastUsage(output)]))
      if (imageIds.some(id => !["unused", "original"].includes(expectedUsage[id]))) return
      const originals = imageIds.filter(id => expectedUsage[id] === "original").length
      if (!window.confirm(`Permanently delete ${imageIds.length} selected expression image${imageIds.length === 1 ? "" : "s"}? Current Cast and known Studio references will be rechecked. Unused means unused in Cast, not a host-wide audit.${originals ? `\n\n${originals} retained source image(s) will be removed; source-based refinement and recovery may no longer be possible.` : ""}`)) return
      try { this.libraryExpressionDeleteRequestId = this.send("bulk_delete_outputs", { imageIds, expressionFolderId: this.libraryFolderId, expectedUsage }) }
      catch (error) { this.setRunStatus(error instanceof Error ? error.message : "Could not start cleanup.", true); return }
      this.updateLibrarySelectionControls()
    } else {
      if (!window.confirm(`Delete ${imageIds.length} selected Lumiverse output${imageIds.length === 1 ? "" : "s"}? This cannot be undone.`)) return
      this.send("bulk_delete_outputs", { imageIds })
    }
    this.setRunStatus(`Deleting ${imageIds.length} selected output${imageIds.length === 1 ? "" : "s"}…`)
  }

  private filteredLibraryOutputs(): any[] {
    let outputs = this.state.libraryOutputs
    if (this.libraryFolderId) {
      if (this.libraryFolderId === "__unfiled__") {
        const assigned = new Set(
          this.state.outputFolders
            .filter((folder) => folder.id !== FAVORITES_FOLDER_ID)
            .flatMap((folder) => folder.imageIds),
        )
        outputs = outputs.filter((output) => !assigned.has(String(output.id)))
      } else {
        const folder = this.state.outputFolders.find((item) => item.id === this.libraryFolderId)
        const ids = new Set(folder?.imageIds || [])
        outputs = outputs.filter((output) => ids.has(String(output.id)))
      }
    }
    if (isManagedExpressionFolder(this.libraryFolderId) && !this.libraryPicker && this.libraryUsageFilter !== "all") {
      outputs = outputs.filter(output => libraryCastUsage(output) === this.libraryUsageFilter)
    }
    const query = this.root.querySelector<HTMLInputElement>('[data-role="library-search"]')?.value || ""
    if (!query.trim()) return outputs
    return outputs.filter((output) => {
      const details = output?.studioMetadata || {}
      const parameters = details?.parameters || {}
      return matchesKeywordQuery(query, [
        output?.original_filename,
        output?.id,
        details?.prompt,
        details?.negativePrompt,
        details?.model,
        details?.presets,
        details?.loras?.flatMap((lora: any) => [lora?.name, lora?.title, lora?.weight]),
        details?.initImageLabel,
        details?.swarmPath,
        parameters?.seed,
        parameters?.sampler,
        parameters?.scheduler,
        parameters?.width,
        parameters?.height,
        parameters?.steps,
        parameters?.cfg,
      ])
    })
  }

  private renderLibraryFolderLanding(): void {
    const grid = this.get<HTMLElement>('[data-role="library-folder-grid"]')
    grid.replaceChildren()
    const query = this.get<HTMLInputElement>('[data-role="library-folder-search"]').value.trim().toLowerCase()
    const nested = this.libraryFolderId === LIBRARY_EXPRESSIONS_GROUP
    this.get<HTMLElement>('[data-role="library-expression-breadcrumb"]').hidden = !nested
    const create = element("button", "ss-library-new-folder-card")
    create.type = "button"
    create.disabled = !this.libraryLoaded
    create.dataset.action = "create-output-folder"
    create.title = "Create output folder"
    create.setAttribute("aria-label", "Create output folder")
    const createPreview = element("span", "ss-library-new-folder-icon")
    createPreview.innerHTML = NEW_FOLDER_ICON
    create.append(
      createPreview,
      element("strong", "", "New folder"),
      element("span", "ss-muted", "Create a virtual folder to organize your outputs"),
    )
    if (!this.libraryPicker && !nested) grid.appendChild(create)
    let matchCount = 0
    const matches = (name: string, badge = "") => !query || `${name} ${badge}`.toLowerCase().includes(query)
    const appendFolder = (id: string, name: string, outputs: any[], badge = "", summary?: string, match = matches(name, badge)) => {
      if (!match) return
      matchCount += 1
      const button = element("button", "ss-library-folder-card")
      button.type = "button"
      button.dataset.action = "library-folder"
      button.dataset.folderId = id
      const preview = element("span", "ss-library-folder-preview")
      const previewOutputs = id === "" || id === LIBRARY_EXPRESSIONS_GROUP ? outputs.slice(0, 4) : outputs.slice(0, 1)
      preview.dataset.collage = String(previewOutputs.length > 1)
      for (const output of previewOutputs) {
        if (!output?.url) continue
        const image = element("img")
        image.loading = "lazy"
        image.decoding = "async"
        image.src = output.url
        image.alt = ""
        preview.appendChild(image)
      }
      if (!preview.childElementCount) preview.innerHTML = FOLDER_ICON
      if (badge) preview.appendChild(element("span", "ss-library-folder-badge", badge))
      const copy = element("span", "ss-library-folder-copy")
      copy.append(
        element("strong", "", name),
        element("span", "ss-muted", summary ?? `${outputs.length} image${outputs.length === 1 ? "" : "s"}`),
      )
      button.append(preview, copy)
      grid.appendChild(button)
    }
    if (!nested) {
      appendFolder("", "All outputs", this.state.libraryOutputs, "All")
      const assigned = new Set(
        this.state.outputFolders
          .filter((folder) => folder.id !== FAVORITES_FOLDER_ID)
          .flatMap((folder) => folder.imageIds),
      )
      appendFolder("__unfiled__", "Unfiled", this.state.libraryOutputs.filter((output) => !assigned.has(String(output.id))), "Unfiled")
    }
    // First occurrence wins, matching the previous Array.find semantics even
    // if concurrent inventory changes caused a duplicated page entry.
    const outputById = new Map<string, any>()
    for (const output of this.state.libraryOutputs) {
      const id = String(output.id)
      if (!outputById.has(id)) outputById.set(id, output)
    }
    const expressionFolders = this.state.outputFolders.filter(folder => isManagedExpressionFolder(folder.id))
    const outputsFor = (folder: OutputFolder) => folder.imageIds.flatMap((id) => {
      const output = outputById.get(id)
      return output ? [output] : []
    })
    if (!nested && expressionFolders.length && (matches("Expressions", "Cast") || expressionFolders.some(folder => matches(folder.name, "Expressions")))) {
      // Shared sources can appear in several wardrobes and exported casts.
      // Count each available image once, without rescanning the inventory.
      const ids = new Set(expressionFolders.flatMap(folder => folder.imageIds))
      const outputs = [...ids].flatMap(id => outputById.has(id) ? [outputById.get(id)] : [])
      appendFolder(LIBRARY_EXPRESSIONS_GROUP, "Expressions", outputs, "Cast", `${expressionFolders.length} folder${expressionFolders.length === 1 ? "" : "s"} · ${outputs.length} image${outputs.length === 1 ? "" : "s"}`, true)
    }
    for (const folder of nested ? expressionFolders : this.state.outputFolders) {
      if (!nested && isManagedExpressionFolder(folder.id)) continue
      const badge = nested ? "Expressions" : folder.id === FAVORITES_FOLDER_ID ? "★ Favorites" : folder.binding ? "Character visuals" : ""
      if (!matches(folder.name, badge) && !(nested && matches("Expressions", "Cast"))) continue
      appendFolder(folder.id, folder.name, outputsFor(folder), badge, undefined, true)
    }
    if (query && matchCount === 0) grid.appendChild(element("div", "ss-empty ss-library-folder-empty", `No folders match “${query}”.`))
    else if (nested && !matchCount) grid.appendChild(element("div", "ss-empty ss-library-folder-empty", "No expression folders yet."))
  }

  private updateLibraryInventoryStatus(): void {
    const status = this.root.querySelector<HTMLElement>('[data-role="library-inventory-status"]')
    if (status) status.textContent = this.libraryInventoryNotice || "Lumiverse-owned Swarm Studio images and virtual folders"
  }

  private failLibraryInventory(message: string): void {
    window.cancelAnimationFrame(this.libraryInventoryFrame)
    this.libraryInventoryFrame = 0
    this.libraryInventoryRequestId = ""
    this.libraryInventoryPending = null
    this.libraryInventoryNotice = `${message}${this.libraryLoaded ? " Showing previous inventory." : " Reopen Library to retry."}`
    if (!this.libraryLoaded) this.state.libraryOutputs = []
    this.updateLibraryInventoryStatus()
    this.renderOutputLibrary()
  }

  private renderOutputLibrary(): void {
    if (this.get<HTMLElement>('[data-role="output-library"]').hidden) return
    const landing = isLibraryFolderLanding(this.libraryFolderId)
    const library = this.get<HTMLElement>('[data-role="output-library"]')
    const landingSurface = this.get<HTMLElement>('[data-role="library-folders"]')
    const folderSurface = this.get<HTMLElement>('[data-role="library-folder-view"]')
    setOutputLibraryView(library, landingSurface, folderSurface, landing ? "folders" : "folder")
    if (landing) {
      this.closeVisualProfile()
      this.renderLibraryFolderLanding()
      this.updateLibrarySelectionControls()
      return
    }
    if (this.root.querySelector<HTMLElement>('[data-role="library-visual-profile"]')?.hidden === false) this.renderVisualProfile()
    library.dataset.selectionMode = String(this.librarySelectionMode)

    const filtered = this.filteredLibraryOutputs()
    const managed = isManagedExpressionFolder(this.libraryFolderId) && !this.libraryPicker
    const usageWrap = this.get<HTMLElement>('[data-role="library-usage-wrap"]')
    usageWrap.hidden = !managed
    const usageSelect = this.get<HTMLSelectElement>('[data-role="library-usage"]')
    usageSelect.value = this.libraryUsageFilter
    this.get<HTMLElement>('[data-role="library-usage-hint"]').textContent = this.libraryUsageFilter === "all" ? "All saved Casts · known lineage" : this.libraryUsageFilter === "unused" ? "Unused in Cast, not a host-wide audit" : this.libraryUsageFilter === "original" ? "Retained sources and ancestors" : this.libraryUsageFilter === "cast" ? "Protected current references" : "Usage unavailable"
    const selectedFolder = this.state.outputFolders.find((folder) => folder.id === this.libraryFolderId)
    if (selectedFolder?.binding && !this.libraryPicker) this.ensureConnectionDiscovery()
    const title = selectedFolder?.name || (this.libraryFolderId === "__unfiled__" ? "Unfiled" : "All outputs")
    const visualButton = this.get<HTMLButtonElement>('[data-role="library-visual-button"]')
    visualButton.hidden = !selectedFolder?.binding
    visualButton.disabled = !this.libraryLoaded || Boolean(this.connectionRequestId && !this.connectionHydrated)
    const expressionButton = this.get<HTMLButtonElement>('[data-role="library-expression-button"]')
    expressionButton.hidden = !selectedFolder?.binding
    expressionButton.disabled = !this.libraryLoaded || !this.state.connection || (Boolean(this.connectionRequestId) && !this.connectionHydrated) || !this.state.permissions.imageGen || !this.state.permissions.images
    const deleteButton = this.get<HTMLButtonElement>('[data-role="library-delete-folder"]')
    deleteButton.hidden = !selectedFolder || selectedFolder.id === FAVORITES_FOLDER_ID
    deleteButton.title = selectedFolder ? `Delete ${selectedFolder.name}` : "Delete folder"
    deleteButton.setAttribute("aria-label", deleteButton.title)
    this.get<HTMLElement>('[data-role="library-title"]').textContent = title
    this.get<HTMLElement>('[data-role="library-breadcrumb-title"]').textContent = title
    this.get<HTMLElement>('[data-role="library-folder-back-label"]').textContent = isManagedExpressionFolder(this.libraryFolderId) ? "Expressions" : "Folders"
    this.get<HTMLElement>('[data-role="library-count"]').textContent = `${filtered.length} image${filtered.length === 1 ? "" : "s"}`
    const kind = this.get<HTMLElement>('[data-role="library-folder-kind"]')
    kind.hidden = !selectedFolder?.binding && selectedFolder?.id !== FAVORITES_FOLDER_ID
    kind.textContent = selectedFolder?.id === FAVORITES_FOLDER_ID ? "★ Favorites" : "Character visuals"
    const cover = this.get<HTMLElement>('[data-role="library-folder-cover"]')
    cover.replaceChildren()
    const coverOutput = selectedFolder
      ? selectedFolder.imageIds.map((id) => this.state.libraryOutputs.find((output) => String(output.id) === id)).find(Boolean)
      : filtered[0]
    if (coverOutput?.url) {
      const image = element("img")
      image.src = coverOutput.url
      image.alt = ""
      cover.appendChild(image)
    } else {
      cover.innerHTML = FOLDER_ICON
    }
    this.measureLibraryPageSize()
    const displayedPages = Math.max(1, Math.ceil(filtered.length / this.currentLibraryPageSize()))
    this.libraryPage = clamp(this.libraryPage, 0, displayedPages - 1)
    this.get<HTMLElement>('[data-role="library-page"]').textContent = `${this.libraryPage + 1} / ${displayedPages}`
    this.get<HTMLButtonElement>('[data-action="library-prev"]').disabled = this.libraryPage <= 0
    this.get<HTMLButtonElement>('[data-action="library-next"]').disabled = this.libraryPage >= displayedPages - 1
    const grid = this.get<HTMLElement>('[data-role="library-grid"]')
    grid.replaceChildren()
    const pageSize = this.currentLibraryPageSize()
    const page = filtered.slice(this.libraryPage * pageSize, (this.libraryPage + 1) * pageSize)
    if (!page.length) {
      const query = this.get<HTMLInputElement>('[data-role="library-search"]').value.trim()
      grid.appendChild(element("div", "ss-empty", query ? "No outputs match those keywords." : managed && this.libraryUsageFilter !== "all" ? "No images match this usage filter." : "No outputs in this folder yet."))
      this.updateLibrarySelectionControls()
      return
    }
    for (const output of page) {
      const card = element("article", "ss-library-output")
      const imageId = String(output.id)
      const checkLabel = element("label", "ss-library-output-check")
      const check = element("input")
      check.type = "checkbox"
      check.dataset.role = "library-output-check"
      check.dataset.imageId = imageId
      check.setAttribute("aria-label", `Select ${output.original_filename || `output ${imageId}`}`)
      checkLabel.appendChild(check)
      const open = element("button", "ss-library-output-button")
      const image = element("img")
      image.loading = "lazy"
      image.decoding = "async"
      image.src = output.url
      image.alt = output.original_filename || "Generated output"
      open.appendChild(image)
      open.addEventListener("click", (event) => {
        if (this.librarySelectionMode) {
          this.setLibrarySelection(imageId, !this.librarySelection.has(imageId), event.shiftKey)
          this.syncVisibleLibrarySelection()
          return
        }
        this.setCurrentImage(this.outputToCurrentImage(output))
        this.openInspector()
      })
      card.append(checkLabel, open)
      this.updateLibraryOutputSelection(card, imageId)
      if (this.isOutputFavorite(imageId)) {
        const favorite = element("span", "ss-library-output-star")
        favorite.title = "Favorite"
        favorite.setAttribute("aria-label", "Favorite")
        favorite.innerHTML = STAR_ICON
        card.appendChild(favorite)
      }
      if (managed) {
        const usage = libraryCastUsage(output)
        const badge = element("span", "ss-library-usage-tag", LIBRARY_CAST_USAGE[usage].label)
        badge.dataset.usage = usage
        card.title = LIBRARY_CAST_USAGE[usage].hint
        card.appendChild(badge)
      }
      grid.appendChild(card)
    }
    this.updateLibrarySelectionControls()
  }

  private inheritedTriggers(): string[] {
    const seen = new Set<string>()
    const result: string[] = []
    for (const item of this.effectiveStack()) {
      const trigger = item.lora.triggerPhrase.trim()
      const key = trigger.toLowerCase()
      if (item.enabled && item.useTrigger && trigger && !seen.has(key)) {
        seen.add(key)
        result.push(trigger)
      }
    }
    return result
  }

  private effectiveStack(): StackItem[] {
    const folder = this.activeVisualFolder()
    const preset = folder?.binding?.enabled && folder.binding.stackPresetId
      ? this.state.stackPresets.find((candidate) => candidate.id === folder.binding?.stackPresetId)
      : null
    const merged = new Map<string, StackItem>()
    const boundItems = preset?.items?.length
      ? preset.items
      : folder?.binding?.enabled
        ? folder.binding.stackSnapshot || []
        : []
    const styleStack = this.state.stackPresets.find(item => item.id === this.selectedRenderStyle()?.loraStackId)?.items || []
    const look = folder?.binding?.enabled ? folder.binding.looks.find(item => item.id === folder.binding?.activeLookId) : undefined
    const lookStack = this.state.stackPresets.find(item => item.id === look?.stackPresetId)?.items || look?.stackSnapshot || []
    for (const item of [...styleStack, ...boundItems, ...lookStack]) {
      const lora = this.installedLora(item.name) || manualLora(item.name, item.title, item.sourceUrl)
      merged.set(normalizeModelName(item.name), {
        lora,
        weight: clamp(Number(item.weight) || 1, -10, 10),
        enabled: item.enabled !== false,
        useTrigger: Boolean(item.useTrigger && lora.triggerPhrase),
      })
    }
    for (const item of this.state.stack) merged.set(normalizeModelName(item.lora.name), item)
    return [...merged.values()]
  }

  private updateTriggerSummary(): void {
    const triggers = this.inheritedTriggers()
    this.get<HTMLElement>('[data-role="trigger-summary"]').textContent = triggers.length
      ? `${triggers.length} inherited: ${triggers.join(", ")}`
      : "No inherited trigger phrases."
  }

  private finalPrompt(): string {
    const prompt = this.get<HTMLTextAreaElement>('[data-role="positive"]').value.trim()
    const folder = this.activeVisualFolder()
    const visual = folder?.binding?.enabled ? folder.binding.positivePrompt.trim() : ""
    const chatVisuals = this.state.chatVisuals
    const personaPreset = chatVisuals?.personaBinding?.enabled !== false
      ? chatVisuals?.personaPresets?.find((candidate) => candidate.id === chatVisuals.personaBinding.presetId)
      : null
    const personaVisual = personaPreset?.positivePrompt.trim() || ""
    let layeredPrompt = prompt
    const look = folder?.binding?.enabled ? folder.binding.looks.find(item => item.id === folder.binding?.activeLookId) : undefined
    for (const layer of [this.selectedRenderStyle()?.positiveAppend, visual, look?.outfitPrompt, ...(look?.triggerWords || []), personaVisual]) {
      if (layer && !layeredPrompt.toLowerCase().includes(layer.toLowerCase())) {
        layeredPrompt = [layer, layeredPrompt].filter(Boolean).join(", ")
      }
    }
    const triggers = this.inheritedTriggers().filter((trigger) => !layeredPrompt.toLowerCase().includes(trigger.toLowerCase()))
    const composed = [triggers.join(", "), layeredPrompt].filter(Boolean).join(", ")
    const presets = this.state.selectedPresets
      .filter((preset) => preset.enabled)
      .map((preset) => preset.title)
    return applySwarmPresetTokens(composed, presets)
  }

  private finalNegativePrompt(): string {
    const prompt = [this.get<HTMLTextAreaElement>('[data-role="negative"]').value.trim(), this.selectedRenderStyle()?.negativeAppend].filter(Boolean).join(", ")
    const folder = this.activeVisualFolder()
    const look = folder?.binding?.enabled ? folder.binding.looks.find(item => item.id === folder.binding?.activeLookId) : undefined
    const visual = folder?.binding?.enabled ? [folder.binding.negativePrompt.trim(), look?.negativePrompt].filter(Boolean).join(", ") : ""
    if (!visual || prompt.toLowerCase().includes(visual.toLowerCase())) return prompt
    return [visual, prompt].filter(Boolean).join(", ")
  }

  private buildRawOverride(): string | undefined {
    const raw = this.get<HTMLTextAreaElement>('[data-role="raw-override"]').value.trim()
    let parsed: Record<string, unknown> = {}
    if (raw) {
      const value = JSON.parse(raw)
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("Raw request override must be a JSON object.")
      }
      parsed = value as Record<string, unknown>
    }
    Object.assign(parsed, this.workflowRawOverrides())
    for (const key of Object.keys(parsed)) {
      if (key.toLowerCase().replace(/[^a-z0-9]/g, "") === "presets") delete parsed[key]
    }
    return Object.keys(parsed).length ? JSON.stringify(parsed) : undefined
  }

  private collectGenerationParameters(
    rawRequestOverride: string | undefined,
    enabled = this.effectiveStack().filter((item) => item.enabled),
  ): Record<string, unknown> {
    const optional = (role: string): string =>
      this.get<HTMLInputElement | HTMLSelectElement>(`[data-role="${role}"]`).value.trim()
    const parameters: Record<string, unknown> = {
      width: clamp(numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024), 64, 4096),
      height: clamp(numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024), 64, 4096),
      steps: clamp(numberValue(this.get<HTMLInputElement>('[data-role="steps"]'), 20), 1, 150),
      cfgScale: clamp(numberValue(this.get<HTMLInputElement>('[data-role="cfg"]'), 7), 1, 30),
      animaRefGuidance: finalizeNumber(numberValue(this.get<HTMLInputElement>('[data-role="anima-ref-guidance"]'),4.5),4.5,1,12),
      animaRefEnd: finalizeNumber(numberValue(this.get<HTMLInputElement>('[data-role="anima-ref-end"]'),1),1,0,1),
      referenceAdapter: referenceAdapterMethod(optional("reference-adapter")),
      referenceAdapterModel: optional("reference-adapter-model") || undefined,
      referenceTextEncoder: optional("reference-text-encoder") || undefined,
      referenceVae: optional("reference-vae") || undefined,
      referenceStrength: numberValue(this.get<HTMLInputElement>('[data-role="reference-strength"]'),1),
      referencePurpose: optional("reference-purpose") || undefined,
      seed: Math.trunc(numberValue(this.get<HTMLInputElement>('[data-role="seed"]'), -1)),
      sampler: optional("sampler") || undefined,
      scheduler: optional("scheduler") || undefined,
      vae: optional("vae") || undefined,
      unet: optional("unet") || undefined,
      clipLModel: optional("clip-l") || undefined,
      clipGModel: optional("clip-g") || undefined,
      t5XXLModel: optional("t5") || undefined,
      qwenModel: optional("qwen-model") || undefined,
      loras: enabled.map((item) => item.lora.name),
      loraWeights: enabled.map((item) => item.weight),
      rawRequestOverride,
    }
    for(const key of [...Object.keys(TOOL_NATIVE_COMPONENTS),...Object.keys(TOOL_REFERENCE_COMPONENTS)])if(parameters[key]===undefined)delete parameters[key]
    if (this.state.initImage) {
      parameters.referenceImages = [{
        data: this.state.initImage.data,
        mimeType: this.state.initImage.mimeType,
      }]
      parameters.denoise = clamp(
        numberValue(this.get<HTMLInputElement>('[data-role="denoise"]'), .6),
        0,
        1,
      )
    }
    return parameters
  }

  private baseStudioProfileParameters(rawRequestOverride: string | undefined): Record<string, unknown> {
    const parameters = this.collectGenerationParameters(
      rawRequestOverride,
      this.state.stack.filter((item) => item.enabled),
    )
    delete parameters.referenceImages
    delete parameters.resolvedSourceImages
    delete parameters.resolvedReferenceImages
    delete parameters.denoise
    return parameters
  }

  private syncReferenceControls(reset = false):void {
    const method=referenceAdapterMethod(this.root.querySelector<HTMLSelectElement>('[data-role="reference-adapter"]')?.value)
    const legacy=method==="anima",strength=this.root.querySelector<HTMLInputElement>('[data-role="reference-strength"]')
    if(reset){
      const model=this.get<HTMLInputElement>('[data-role="reference-adapter-model"]'),encoder=this.get<HTMLInputElement>('[data-role="reference-text-encoder"]'),purpose=this.get<HTMLSelectElement>('[data-role="reference-purpose"]')
      const vae=this.get<HTMLInputElement>('[data-role="reference-vae"]')
      this.referenceMethodSettings.set(this.activeReferenceMethod,{model:model.value,encoder:encoder.value,vae:vae.value,strength:strength?.value||"",purpose:purpose.value})
      const previous=this.referenceMethodSettings.get(method)
      model.value=previous?.model||"";encoder.value=previous?.encoder||"";vae.value=previous?.vae||"";purpose.value=previous?.purpose||"keep the same subject"
      if(strength)strength.value=previous?.strength||String(REFERENCE_ADAPTERS.find(adapter=>adapter.id===method)!.strength)
    }
    this.activeReferenceMethod=method
    const visible=(role:string,on:boolean)=>{const node=this.root.querySelector<HTMLElement>(`[data-role="${role}"]`);if(node)node.hidden=!on}
    visible("legacy-reference-guidance",legacy);visible("reference-strength-field",!legacy&&method!=="krea-reid")
    visible("reference-weight-field",!legacy&&method!=="illustrious"&&method!=="krea-reference")
    visible("reference-encoder-field",method!=="illustrious");visible("reference-vae-field",method!=="illustrious")
    visible("reference-purpose-field",method==="krea-reference")
    if(strength){strength.max=method==="krea-identity"?"10":method==="anima-ipadapter"||method==="illustrious"?"2":"3"}
    const second=this.root.querySelector<HTMLButtonElement>('[data-action="anima-ref-pick"][data-index="1"]');if(second)second.disabled=!legacy
  }

  private async updateManualAnimaRefs():Promise<void>{
    const epoch=++this.manualAnimaEpoch;this.manualAnimaPair="";this.manualAnimaBusy=false
    const refs=this.manualAnimaRefs.filter((v):v is StudioExpressionImage=>Boolean(v))
    for(let i=0;i<2;i++){const node=this.root.querySelector<HTMLElement>(`[data-role="anima-ref-slot-${i}"]`);if(node)node.textContent=this.manualAnimaRefs[i]?`Reference ${i===0?"A":"B"} · selected`:`Reference ${i===0?"A":"B"}`;const thumb=this.root.querySelector<HTMLImageElement>(`[data-role="anima-ref-thumb-${i}"]`);if(thumb){const ref=this.manualAnimaRefs[i];thumb.hidden=!ref;if(ref)thumb.src=`/api/v1/images/${encodeURIComponent(ref.id)}`;else thumb.removeAttribute("src")}}
    const status=this.root.querySelector<HTMLElement>('[data-role="anima-ref-info"]');if(!status)return
    const method=referenceAdapterMethod(this.root.querySelector<HTMLSelectElement>('[data-role="reference-adapter"]')?.value)
    if(method!=="anima"){
      status.textContent=refs.length>1?"Choose one reference for this method. Clear references, then select Reference A.":method==="krea-reid"?"ReID uses one prepared portrait, cached reference attention, 8 steps and CFG 1. Choose a saved image or use the active character binding.":"Uses one reference image. Installed nodes and matching model weights are checked before rendering."
      return
    }
    if(refs.length<2){status.textContent=refs.length?"Manual reference selected · overrides the character binding for Generate only.":"Use the active character binding, or choose one or two saved references. Text CFG is independent.";return}
    this.manualAnimaBusy=true;status.textContent="Preparing left/right composite…"
    try{const data=await combineAnimaReferences(refs);if(epoch===this.manualAnimaEpoch){this.manualAnimaPair=data;status.textContent="Two references stitched left/right. Describe A first, B second. Shared adapter guidance."}}
    catch(error){if(epoch===this.manualAnimaEpoch)status.textContent=error instanceof Error?error.message:String(error)}finally{if(epoch===this.manualAnimaEpoch)this.manualAnimaBusy=false}
  }

  private generate(edit?: StudioInpaintEdit, sourceImage?: CurrentImage, inline = false): void {
    if (this.generating || !this.state.connection || (this.connectionRequestId && !this.connectionHydrated)) return
    const manualRefs=!edit&&!inline?this.manualAnimaRefs.filter((v):v is StudioExpressionImage=>Boolean(v)):[]
    if(manualRefs.length>1&&referenceAdapterMethod(this.get<HTMLSelectElement>('[data-role="reference-adapter"]').value)!=="anima"){this.setRunStatus("Choose one reference image for this method.",true);return}
    if(manualRefs.length&&(this.manualAnimaBusy||(manualRefs.length===2&&!this.manualAnimaPair))){this.setRunStatus("Wait for the reference composite or reselect the images.",true);return}
    if(manualRefs.length&&this.state.initImage){this.setRunStatus("Manual references are for text-to-image. Use Finalize for reference-assisted img2img.",true);return}
    const selectedWorkflowName = this.get<HTMLSelectElement>('[data-role="workflow-select"]').value
    if (!edit && selectedWorkflowName && this.state.selectedWorkflow?.name !== selectedWorkflowName) {
      this.setRunStatus("Wait for the selected workflow controls to finish loading.", true)
      return
    }
    const prompt = edit?.prompt ?? this.finalPrompt()
    const manualLore = !edit && !inline ? [...this.manualLoreSelection.values()].map(({bookId,entryId}) => ({bookId,entryId})) : []
    if (!prompt && !manualLore.length) {
      this.setRunStatus("Enter a prompt or enable a LoRA trigger phrase.", true)
      return
    }

    let rawRequestOverride: string | undefined
    try {
      if (!edit) rawRequestOverride = this.buildRawOverride()
    } catch (error) {
      this.setRunStatus(error instanceof Error ? error.message : String(error), true)
      return
    }

    const enabled = this.effectiveStack().filter((item) => item.enabled)
    const parameters = { ...this.collectGenerationParameters(rawRequestOverride, enabled), ...recipeParameters(this.effectiveRecipe()) }

    const saved = edit?.settings === "source" ? sourceImage?.details : undefined
    if (edit) {
      delete parameters.referenceImages
      for (const key of ["steps", "cfgScale", "sampler", "scheduler", "vae", "clipLModel", "clipGModel", "t5XXLModel", "qwenModel"]) {
        if (saved?.parameters[key] !== undefined) (parameters as Record<string, unknown>)[key] = saved.parameters[key]
      }
      Object.assign(parameters, { width: edit.width, height: edit.height, denoise: edit.denoise, seed: -1 })
    }
    const model = saved?.model || this.effectiveRecipe().checkpoint || this.get<HTMLSelectElement>('[data-role="model"]').value || this.state.connection.model
    const clientJobId = createRequestId()
    if (saved) {
      delete parameters.unet
      parameters.loras = saved.loras.map(item => item.name)
      parameters.loraWeights = saved.loras.map(item => item.weight)
    }
    const negativePrompt = saved?.negativePrompt ?? this.finalNegativePrompt()
    const profileInput = {
      prompt: this.get<HTMLTextAreaElement>('[data-role="positive"]').value.trim(),
      negativePrompt: this.get<HTMLTextAreaElement>('[data-role="negative"]').value.trim(),
      connection_id: this.state.connection.id,
      model,
      parameters: this.baseStudioProfileParameters(rawRequestOverride),
    }
    const resolved = edit ? { prompt, negativePrompt, presets: [] } : this.resolvedPrompts()
    this.pendingGeneration = {
      renderStyle: edit ? undefined : this.currentStyleReceipt(),
      prompt,
      negativePrompt,
      resolvedPrompt: resolved.prompt,
      resolvedNegativePrompt: resolved.negativePrompt,
      model,
      parameters,
      loras: enabled.map((item) => ({ name: item.lora.name, weight: item.weight })),
      presets: resolved.presets,
      workflow: edit ? "" : this.state.selectedWorkflow?.name || "",
      initImageId: edit?.sourceImageId || this.state.initImage?.imageId || "",
      initImageLabel: sourceImage?.label || this.state.initImage?.label || "",
      createdAt: Date.now(),
    }
    this.preGenerationImage = this.state.currentImage
    this.activity?.captureDraft(this.exportDraft())
    this.generating = true
    this.currentJobId = clientJobId
    this.currentJobConnectionId = this.state.connection.id
    this.currentJobSource = "manual"
    this.activity?.begin(
      clientJobId,
      this.state.connection.id,
      edit ? "Preparing region edit…" : this.state.selectedWorkflow
        ? `Preparing workflow · ${this.state.selectedWorkflow.name}`
        : `Preparing ${model || "SwarmUI"}…`,
    )
    this.setGenerating(true)
    this.setRunStatus(edit ? "Generating a region-edit variant…" : this.state.selectedWorkflow
      ? `Running workflow “${this.state.selectedWorkflow.name}” with ${enabled.length} LoRA${enabled.length === 1 ? "" : "s"}…`
      : `Generating with ${enabled.length} LoRA${enabled.length === 1 ? "" : "s"}…`)
    if (edit) this.inpaintJobId = clientJobId
    else if (this.mobileMedia.matches) this.setMobileTab("create")
    this.send("generate", {
      profileInput,
      manualLore,
      manualAnimaReference:manualRefs.length===2?{url:this.manualAnimaPair,ids:manualRefs.map(v=>v.id)}:manualRefs.length?{id:manualRefs[0].id}:undefined,
      inpaint: edit && { sourceImageId: edit.sourceImageId, source: edit.source, mask: edit.mask, feather: edit.feather },
      input: {
        prompt,
        negativePrompt: negativePrompt || undefined,
        connection_id: this.state.connection.id,
        model,
        clientJobId,
        studioSurface: inline ? "inline" : "main_studio",
        parameters,
      },
      recordHints: {
        styleId: this.activeRenderStyleId,
        renderStyle: edit ? undefined : this.currentStyleReceipt(),
        resolvedPrompt: resolved.prompt,
        resolvedNegativePrompt: resolved.negativePrompt,
        presets: resolved.presets,
        workflow: edit ? "" : this.state.selectedWorkflow?.name || "",
        initImageId: edit?.sourceImageId || this.state.initImage?.imageId || "",
        initImageLabel: sourceImage?.label || this.state.initImage?.label || "",
        stack: this.stackExportItems(),
      },
      showCompletionToast: this.behavior.completionToast,
    })
  }

  private updatePreviewAspect(width: number, height: number): void {
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      this.previewAspect = clamp(width / height, 0.1, 10)
    }

  }

  private setGenerating(value: boolean): void {
    for (const button of this.root.querySelectorAll<HTMLButtonElement>(".ss-generate")) {
      button.disabled = !value && (!this.state.connection || !this.state.permissions.imageGen || (Boolean(this.connectionRequestId) && !this.connectionHydrated))
      button.dataset.action = value ? "interrupt-generation" : "generate"
      button.textContent = value ? "Interrupt generation" : "Generate image"
      button.classList.toggle("ss-button-danger", value)
      button.classList.toggle("ss-button-primary", !value)
      button.title = value ? "Stop the active SwarmUI generation" : "Generate image"
    }
    if (value) {
      this.progressStep = 0
      this.updatePreviewAspect(
        numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024),
        numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024),
      )
      this.updateGenerationProgress(0, 0)
    }
    this.get<HTMLElement>('[data-role="preview-loading"]').hidden = !value
  }

  private updateGenerationProgress(step: number, totalSteps: number, phase = ""): void {
    const requestedSteps = Number(this.pendingGeneration?.parameters?.steps)
    const resolvedTotal = Number.isFinite(totalSteps) && totalSteps > 0
      ? totalSteps
      : Number.isFinite(requestedSteps) && requestedSteps > 0 ? requestedSteps : 0
    const hasTotal = resolvedTotal > 0
    const nextStep = Number.isFinite(step) ? Math.max(0, Number(step)) : 0
    if (this.generating && hasTotal) this.progressStep = Math.max(this.progressStep, Math.min(nextStep, resolvedTotal))
    else if (hasTotal) this.progressStep = Math.min(nextStep, resolvedTotal)
    const safeStep = hasTotal ? clamp(this.progressStep, 0, resolvedTotal) : 0
    const percentage = hasTotal ? clamp(Math.round((safeStep / resolvedTotal) * 100), 0, 100) : 0
    for (const progress of this.root.querySelectorAll<HTMLElement>('[data-role="generation-progress"]')) {
      progress.dataset.indeterminate = String(!hasTotal)
      progress.style.setProperty("--ss-progress", `${percentage}%`)
      const label = progress.querySelector<HTMLElement>('[data-role="progress-label"]')
      if (label) {
        label.textContent = phase ? `${hasTotal ? `${percentage}% · ` : ""}${phase}` : hasTotal
          ? `${percentage}% · ${Math.round(safeStep)} / ${Math.round(resolvedTotal)}`
          : "Preparing generation…"
      }
    }
  }

  private interruptGeneration(): void {
    if (!this.generating || !this.currentJobId) return
    this.send("interrupt_generation", {
      clientJobId: this.currentJobId,
      connectionId: this.currentJobConnectionId || this.state.connection?.id || "",
    })
    this.setRunStatus("Interrupt requested — stopping SwarmUI…")
  }

  private showLivePreview(src: string, step: number, totalSteps: number): void {
    const label = totalSteps > 0
      ? `Live SwarmUI preview · ${step} / ${totalSteps}`
      : "Live SwarmUI preview"
    this.state.currentImage = {
      src,
      label,
      details: this.pendingGeneration,
    }
    const preview = this.get<HTMLImageElement>('[data-role="preview-image"]')
    preview.onload = () => {
      if (preview.naturalWidth && preview.naturalHeight) {
        this.updatePreviewAspect(preview.naturalWidth, preview.naturalHeight)
      }
    }
    if (preview.getAttribute("src") !== src) preview.src = src
    preview.hidden = false
    this.get<HTMLElement>('[data-role="preview-empty"]').hidden = true
    this.updateGenerationProgress(step, totalSteps)
    this.get<HTMLElement>('[data-role="output-label"]').textContent = label
    this.get<HTMLButtonElement>('[data-action="download-output"]').disabled = true
    this.get<HTMLButtonElement>('[data-action="copy-output"]').disabled = true
  }

  private renderOutputs(): void {
    const grid = this.get<HTMLElement>('[data-role="history-grid"]')
    for (const child of [...grid.children] as HTMLElement[]) {
      if (child.dataset.outputId ? !this.state.outputs.some(output => String(output.id) === child.dataset.outputId) : this.state.outputs.length > 0) child.remove()
    }
    this.get<HTMLElement>('[data-role="output-count"]').textContent = String(this.state.outputTotal)
    const pages = Math.max(1, Math.ceil(this.state.outputTotal / this.state.outputLimit))
    const page = Math.min(pages, Math.floor(this.state.outputOffset / this.state.outputLimit) + 1)
    this.get<HTMLElement>('[data-role="history-page"]').textContent = `${page} / ${pages}`
    this.get<HTMLButtonElement>('[data-action="history-prev"]').disabled = this.state.outputOffset <= 0
    this.get<HTMLButtonElement>('[data-action="history-next"]').disabled =
      this.state.outputOffset + this.state.outputLimit >= this.state.outputTotal
    if (!this.state.outputs.length) {
      if (!grid.firstElementChild) grid.appendChild(element("div", "ss-empty", "Outputs created in this chat will appear here."))
      return
    }
    for (const [index, output] of this.state.outputs.entries()) {
      const existing = [...grid.children].find(child => (child as HTMLElement).dataset.outputId === String(output.id)) as HTMLElement | undefined
      if (existing) {
        const image = existing.querySelector<HTMLImageElement>("img")!
        if (image.getAttribute("src") !== output.url) image.src = output.url
        image.alt = output.original_filename || "Generated image"
        existing.querySelector<HTMLButtonElement>(".ss-history-item")!.title = image.alt
        existing.querySelector(".ss-history-menu-toggle")!.setAttribute("aria-label", `Actions for ${this.outputToCurrentImage(output).label}`)
        const actions = existing.querySelectorAll<HTMLButtonElement>(".ss-history-menu button")
        const current = this.outputToCurrentImage(output)
        actions[0].disabled = !current.details
        actions[1].disabled = !current.src
        actions[2].disabled = !current.id || !this.state.activeChat?.id || !this.state.permissions.chatMutation
        actions[3].disabled = !current.id
        if (grid.children[index] !== existing) grid.insertBefore(existing, grid.children[index] || null)
        continue
      }
      const current = this.outputToCurrentImage(output)
      const card = element("div", "ss-history-card")
      card.dataset.outputId = String(output.id)
      const button = element("button", "ss-history-item")
      button.title = output.original_filename || "Generated image"
      const image = element("img")
      image.src = output.url
      image.alt = output.original_filename || "Generated image"
      button.appendChild(image)
      button.addEventListener("click", () => {
        this.closeHistoryMenus()
        this.setCurrentImage(this.outputToCurrentImage(this.state.outputs.find(item => item.id === output.id) || output))
        this.openInspector()
      })
      const menuToggle = element("button", "ss-history-menu-toggle", "⋮")
      menuToggle.type = "button"
      menuToggle.setAttribute("aria-label", `Actions for ${current.label}`)
      menuToggle.setAttribute("aria-expanded", "false")
      const menu = element("div", "ss-history-menu")
      menu.hidden = true
      const menuAction = (
        label: string,
        className: string,
        handler: () => void,
        disabled = false,
      ) => {
        const action = element("button", `ss-button ${className}`, label)
        action.type = "button"
        action.disabled = disabled
        action.addEventListener("click", (event) => {
          event.stopPropagation()
          this.closeHistoryMenus()
          this.setCurrentImage(this.outputToCurrentImage(this.state.outputs.find(item => item.id === output.id) || output))
          handler()
        })
        menu.appendChild(action)
      }
      menuAction("Reuse", "", () => this.reuseCurrentParameters(), !current.details)
      menuAction("Use as init", "", () => void this.useCurrentAsInit(), !current.src)
      menuAction(
        "Append to chat",
        "",
        () => this.appendCurrentToChat(),
        !current.id || !this.state.activeChat?.id || !this.state.permissions.chatMutation,
      )
      menuAction("Delete", "ss-button-danger", () => this.deleteCurrentOutput(), !current.id)
      menuToggle.addEventListener("click", (event) => {
        event.stopPropagation()
        const shouldOpen = menu.hidden
        this.closeHistoryMenus()
        menu.hidden = !shouldOpen
        menuToggle.setAttribute("aria-expanded", String(shouldOpen))
      })
      card.append(button, menuToggle, menu)
      grid.insertBefore(card, grid.children[index] || null)
    }
  }

  private closeHistoryMenus(): void {
    for (const menu of this.root.querySelectorAll<HTMLElement>(".ss-history-menu")) menu.hidden = true
    for (const toggle of this.root.querySelectorAll<HTMLElement>(".ss-history-menu-toggle")) {
      toggle.setAttribute("aria-expanded", "false")
    }
  }

  private refreshOutputs(offset = this.state.outputOffset): void {
    this.send("refresh_outputs", {
      offset,
      limit: this.state.outputLimit,
    })
  }

  private changeHistoryPage(delta: number): void {
    const next = Math.max(0, this.state.outputOffset + delta * this.state.outputLimit)
    if (next >= this.state.outputTotal && delta > 0) return
    this.refreshOutputs(next)
  }

  private outputToCurrentImage(output: any): CurrentImage {
    const fullUrl = typeof output.url === "string" ? output.url.replace(/\?.*$/, "") : output.url
    return {
      id: String(output.id || ""),
      src: output.url,
      url: fullUrl || output.url,
      label: output.original_filename || `Output ${output.id}`,
      details: output.studioMetadata || null,
    }
  }

  private favoritesFolder(): OutputFolder | null {
    return this.state.outputFolders.find((folder) => folder.id === FAVORITES_FOLDER_ID) || null
  }

  private isOutputFavorite(imageId: string): boolean {
    return Boolean(imageId && this.favoritesFolder()?.imageIds.includes(imageId))
  }

  private syncFavoriteControls(): void {
    const imageId = String(this.state.currentImage?.id || "")
    const active = this.isOutputFavorite(imageId)
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="toggle-current-favorite"]')) {
      button.disabled = !imageId
      button.dataset.active = String(active)
      button.setAttribute("aria-pressed", String(active))
      button.title = imageId
        ? (active ? "Remove from Favorites" : "Add to Favorites")
        : "Select a saved output to favorite it"
      button.setAttribute("aria-label", button.title)
    }
  }

  private toggleCurrentFavorite(): void {
    const imageId = String(this.state.currentImage?.id || "")
    if (!imageId) return
    const favorite = !this.isOutputFavorite(imageId)
    this.send("set_output_favorite", { imageId, favorite })
    this.setRunStatus(favorite ? "Adding output to Favorites…" : "Removing output from Favorites…")
  }

  private setCurrentImage(image: CurrentImage): void {
    this.state.currentImage = image
    const preview = this.get<HTMLImageElement>('[data-role="preview-image"]')
    const width = Number(image.details?.parameters?.width)
    const height = Number(image.details?.parameters?.height)
    if (width > 0 && height > 0) this.updatePreviewAspect(width, height)
    preview.onload = () => {
      if (preview.naturalWidth && preview.naturalHeight) {
        this.updatePreviewAspect(preview.naturalWidth, preview.naturalHeight)
      }
    }
    if (preview.getAttribute("src") !== image.src) preview.src = image.src
    preview.hidden = false
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="use-current-init"]')) {
      button.disabled = false
    }
    this.get<HTMLElement>('[data-role="preview-empty"]').hidden = true
    this.get<HTMLElement>('[data-role="output-label"]').textContent = image.label
    this.get<HTMLButtonElement>('[data-action="download-output"]').disabled = false
    this.get<HTMLButtonElement>('[data-action="copy-output"]').disabled = !image.url
    this.updateAppendControls()
    this.updateContextControls()
    this.syncFavoriteControls()
  }

  private clearCurrentImage(): void {
    this.state.currentImage = null
    const preview = this.get<HTMLImageElement>('[data-role="preview-image"]')
    preview.removeAttribute("src")
    preview.hidden = true
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="use-current-init"]')) {
      button.disabled = true
    }
    this.get<HTMLElement>('[data-role="preview-empty"]').hidden = false
    this.get<HTMLElement>('[data-role="output-label"]').textContent = "Nothing selected"
    this.get<HTMLButtonElement>('[data-action="download-output"]').disabled = true
    this.get<HTMLButtonElement>('[data-action="copy-output"]').disabled = true
    this.updateAppendControls()
    this.updateContextControls()
    this.syncFavoriteControls()
  }

  private updateAppendControls(): void {
    const canEditOutput = Boolean(this.state.currentImage?.id && this.state.connection && this.state.permissions.imageGen && this.state.permissions.images && this.connectionHydrated)
    for(const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="edit-artwork"], [data-action="finalize-artwork"]'))button.disabled=!this.state.currentImage?.id||!this.state.permissions.images
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="edit-region"], [data-action="upscale-output"]')) {
      button.disabled = !canEditOutput || (button.dataset.action === "upscale-output" && Boolean(this.upscaleRequestId))
      if (button.dataset.action === "upscale-output") {
        button.title = this.upscaleRequestId ? "AI enhancement running…" : "Open the model and custom ComfyUI upscale workspace"
        if (button.classList.contains("ss-button")) {
          const label = button.querySelector("span") || button
          label.textContent = this.upscaleRequestId ? "Enhancing…" : "AI Upscale"
        }
      }
    }
    const personaButton = this.root.querySelector<HTMLButtonElement>('[data-action="set-persona-picture"]')
    if (personaButton) personaButton.disabled = !this.state.currentImage?.id || !this.state.chatVisuals?.activePersona?.id || !this.state.permissions.personas || !this.state.permissions.images || this.characterImageActionPending
    const canSend = Boolean(this.state.currentImage?.id && this.state.activeChat?.character_id && this.state.permissions.characters && this.state.permissions.images && !this.characterImageActionPending)
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="set-character-picture"], [data-action="send-character-gallery"]')) {
      button.disabled = !canSend
      button.title = canSend ? "Use this saved output for the active chat character" : "Requires a saved output, an active character, and Images / Characters permissions"
    }
    const enabled = Boolean(
      this.state.currentImage?.id
      && this.state.activeChat?.id
      && this.state.permissions.chatMutation,
    )
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-action="append-to-chat"]')) {
      button.disabled = !enabled
      button.title = enabled
        ? "Insert this Lumiverse-owned output into the active chat"
        : "Requires an active chat, a saved output, and Chat Mutation permission"
    }
  }

  private referenceCopyAbort = new AbortController()
  private referenceLinkDialog: HTMLDialogElement | null = null
  private referenceLinkRequests = new Set<string>()
  private openReferenceLink(): void {
    if (this.referenceLinkDialog?.open) { this.referenceLinkDialog.focus(); return }
    const dialog = document.createElement("dialog")
    dialog.className = "ss-reference-dialog"
    dialog.setAttribute("aria-labelledby", "ss-reference-title")
    dialog.innerHTML = `<header><div><span>STANDALONE CONNECTION</span><h2 id="ss-reference-title">Live Lumi references</h2></div><button type="button" class="ss-icon-button" data-reference-close aria-label="Close connection">×</button></header><form><p>Pair once with standalone Studio. It receives references and copy checks every minute. This connection cannot delete or modify Lumi images.</p><label>Pairing code<textarea data-reference-code rows="5" autocomplete="off" spellcheck="false" placeholder="Paste the code from standalone → Vacuum → Connect LumiSwarm"></textarea></label><p class="ss-reference-status" role="status">Checking connection…</p><footer><button type="button" class="ss-button" data-reference-disconnect>Disconnect</button><button type="button" class="ss-button" data-reference-refresh>Refresh now</button><button type="submit" class="ss-button ss-button-primary">Connect</button></footer></form>`
    const prior = document.activeElement as HTMLElement | null
    const request = (action: string, pairing?: string) => {
      try {
        if (!this.ctx.uuid || Number(this.ctx.host?.capabilities?.["frontend-uuid-v1"] || 0) < 1) throw new Error("Update Lumiverse: frontend-uuid-v1 is required for connection requests.")
        const requestId = this.ctx.uuid.v4()
        this.referenceLinkRequests.add(requestId)
        if (action === "pair") { dialog.dataset.pairingRequest = requestId; dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled = true }
        this.ctx.sendToBackend({ type: "reference_link", requestId, action, pairing })
      } catch (error) { dialog.querySelector<HTMLElement>('[role="status"]')!.textContent = error instanceof Error ? error.message : "Connection request failed." }
    }
    dialog.querySelector<HTMLTextAreaElement>("[data-reference-code]")!.addEventListener("input", event => {
      const code = (event.target as HTMLTextAreaElement).value.trim()
      try { const pairing = JSON.parse(code), url = new URL(String(pairing.url || "")); dialog.querySelector<HTMLElement>('[role="status"]')!.textContent = `This will publish read-only reference snapshots to ${url.origin}. Connect only to your own Studio receiver.` }
      catch { dialog.querySelector<HTMLElement>('[role="status"]')!.textContent = code ? "Paste the complete pairing code from your Studio receiver." : "No pairing code entered." }
    })
    dialog.querySelector("form")!.addEventListener("submit", event => {
      event.preventDefault()
      const field = dialog.querySelector<HTMLTextAreaElement>("[data-reference-code]")!
      const code = field.value.trim()
      if (!code) return
      request("pair", code)
    })
    dialog.querySelector("[data-reference-refresh]")!.addEventListener("click", () => request("refresh"))
    dialog.querySelector("[data-reference-disconnect]")!.addEventListener("click", () => request("disconnect"))
    dialog.querySelector("[data-reference-close]")!.addEventListener("click", () => dialog.close())
    const timer = setInterval(() => { if (dialog.open && this.referenceLinkRequests.size < 2 && !dialog.querySelector<HTMLTextAreaElement>("[data-reference-code]")?.value.trim()) request("status") }, 2500)
    dialog.addEventListener("close", () => {
      clearInterval(timer); dialog.remove(); this.referenceLinkDialog = null; this.referenceLinkRequests.clear()
      if (prior?.isConnected) prior.focus()
    }, { once: true })
    ;(this.root.querySelector(".ss-shell") || this.root).append(dialog)
    this.referenceLinkDialog = dialog; dialog.showModal(); request("status")
  }

  private downloadCurrent(): void {
    if (!this.state.currentImage) return
    const details = this.state.currentImage.details
    const swarmPath = details?.swarmPathVerified ? details.swarmPath : ""
    if (swarmPath && this.state.connection?.id) {
      this.send("download_swarm_output", {
        connectionId: this.state.connection.id,
        swarmPath,
      })
      this.setRunStatus("Fetching the original SwarmUI output…")
      return
    }
    const anchor = document.createElement("a")
    anchor.href = this.state.currentImage.url || this.state.currentImage.src
    anchor.download = `swarm-studio-${Date.now()}.png`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }

  private async copyCurrentUrl(): Promise<void> {
    const url = this.state.currentImage?.url
    if (!url) return
    try {
      const absolute = url.startsWith("data:") ? url : new URL(url, window.location.href).href
      await navigator.clipboard.writeText(absolute)
      this.setRunStatus("Output URL copied.")
    } catch {
      this.setRunStatus("The browser blocked clipboard access.", true)
    }
  }

  private selectOrientation(orientation: string): void {
    if (!['landscape', 'square', 'portrait'].includes(orientation)) return
    const aspect = this.get<HTMLSelectElement>('[data-role="aspect"]')
    const selected = aspect.value
    const toPortrait: Record<string, string> = { '3:2': '2:3', '4:3': '3:4', '5:4': '4:5', '16:9': '9:16' }
    const toLandscape: Record<string, string> = { '2:3': '3:2', '3:4': '4:3', '4:5': '5:4', '9:16': '16:9' }
    aspect.value = orientation === 'square' ? '1:1'
      : orientation === 'portrait' ? (toPortrait[selected] || (selected in toLandscape ? selected : '2:3'))
      : (toLandscape[selected] || (selected in toPortrait ? selected : '3:2'))
    this.applyAspectSelection()
  }

  private changeOrientation(): void {
    const width = numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024)
    const height = numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024)
    const target: "portrait" | "landscape" = width >= height ? "portrait" : "landscape"
    const aspect = this.get<HTMLSelectElement>('[data-role="aspect"]')
    const reciprocal: Record<string, string> = {
      "2:3": "3:2",
      "3:2": "2:3",
      "3:4": "4:3",
      "4:3": "3:4",
      "4:5": "5:4",
      "5:4": "4:5",
      "9:16": "16:9",
      "16:9": "9:16",
    }
    if (aspect.value === "1:1") {
      aspect.value = target === "portrait" ? "2:3" : "3:2"
      this.applyAspectSelection()
      return
    }
    const swappedPreset = reciprocal[aspect.value]
    if (swappedPreset) {
      aspect.value = swappedPreset
      this.applyAspectSelection()
      return
    }
    if (
      (target === "portrait" && width >= height)
      || (target === "landscape" && height >= width)
    ) {
      this.setDimensions(height, width)
    }
  }

  private toggleSeedMode(): void {
    const seed = this.get<HTMLInputElement>('[data-role="seed"]')
    if (numberValue(seed, -1) === -1) {
      const recordedSeed = Number(this.state.currentImage?.details?.parameters?.seed)
      const fallback = crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff
      seed.value = String(Number.isFinite(recordedSeed) && recordedSeed >= 0 ? Math.trunc(recordedSeed) : fallback)
    } else {
      seed.value = "-1"
    }
    this.updateContextControls()
  }

  private useOutputSeed(): void {
    const recorded = Number(this.state.currentImage?.details?.parameters?.seed)
    if (!this.state.currentImage || !Number.isFinite(recorded) || recorded < 0) {
      this.setRunStatus("No recorded output seed available. Generate or select an image first.")
      return
    }
    this.get<HTMLInputElement>('[data-role="seed"]').value = String(Math.trunc(recorded))
    this.updateContextControls()
    this.updateTuneSummaries()
    this.setRunStatus(`Using output seed ${Math.trunc(recorded)}.`)
  }

  private updateTuneSummaries(): void {
    const text = (role: string, value: string): void => {
      const node = this.root.querySelector<HTMLElement>(`[data-role="${role}"]`)
      if (node) node.textContent = value
    }
    const select = (role: string): HTMLSelectElement => this.get<HTMLSelectElement>(`[data-role="${role}"]`)
    const value = (role: string): string => this.get<HTMLInputElement>(`[data-role="${role}"]`).value
    const model = select("model")
    const workflow = select("workflow-select")
    const checkpoint = model.selectedOptions[0]?.textContent?.trim() || "Choose checkpoint"
    const flow = workflow.value ? workflow.selectedOptions[0]?.textContent?.trim() || "Custom workflow" : "Standard Swarm"
    text("tune-model-summary", `${flow} · ${checkpoint}`)
    text("tune-canvas-summary", `${value("width")} × ${value("height")}`)
    const steps = value("steps"), cfg = value("cfg")
    const seed = Number(value("seed")) === -1 ? "Random seed" : "Fixed seed"
    text("tune-sampling-summary", `${steps} steps · CFG ${cfg} · ${seed}`)
    text("tune-recipe-summary", `${checkpoint} · ${value("width")} × ${value("height")}`)
  }

  private useRandomSeed(): void {
    this.get<HTMLInputElement>('[data-role="seed"]').value = "-1"
    this.updateContextControls()
    this.updateTuneSummaries()
    this.setRunStatus("Random seed enabled for the next generation.")
  }

  private updateContextControls(): void {
    const orientationButton = this.root.querySelector<HTMLButtonElement>('[data-role="orientation-action"]')
    const seedButtons = this.root.querySelectorAll<HTMLButtonElement>('[data-role="seed-action"], [data-role="seed-action-mobile"]')
    if (!orientationButton || !seedButtons.length) return
    const width = numberValue(this.get<HTMLInputElement>('[data-role="width"]'), 1024)
    const height = numberValue(this.get<HTMLInputElement>('[data-role="height"]'), 1024)
    const makePortrait = width >= height
    orientationButton.innerHTML = `${makePortrait ? PORTRAIT_ICON : LANDSCAPE_ICON}<span>${makePortrait ? "Portrait" : "Landscape"}</span>`
    orientationButton.title = makePortrait
      ? "Flip the current aspect ratio to portrait"
      : "Flip the current aspect ratio to landscape"

    const random = numberValue(this.get<HTMLInputElement>('[data-role="seed"]'), -1) === -1
    for (const seedButton of seedButtons) {
      seedButton.innerHTML = `${random ? CURRENT_SEED_ICON : RANDOM_SEED_ICON}<span>${random ? "Current seed" : "Random seed"}</span>`
      seedButton.title = random
        ? "Lock to the current output's seed (or create a fixed seed if no output is selected)"
        : "Set seed to -1 for a random generation"
    }
    const selected = width === height ? 'square' : width > height ? 'landscape' : 'portrait'
    for (const tile of this.root.querySelectorAll<HTMLButtonElement>('[data-action="select-orientation"]')) {
      const active = tile.dataset.orientation === selected
      tile.dataset.active = String(active)
      tile.setAttribute('aria-pressed', String(active))
    }
    this.updateTuneSummaries()
  }

  private setConnectionStatus(status: "loading" | "ready" | "warning" | "error"): void {
    const colors = {
      loading: "#f59e0b",
      ready: "#4ade80",
      warning: "#e0a458",
      error: "#ef7777",
    }
    this.get<HTMLElement>(".ss-connection-wrap").style.setProperty("--ss-status-color", colors[status])
  }

  private setRunStatus(message: string, error = false): void {
    if (error && message) reportStudioError("Studio", message)
    const fix=this.root.querySelector<HTMLButtonElement>('[data-role="resolve-component-error"]');if(fix){const key=/vae_name|multiple.*vae/i.test(message)?"referenceVae":/clip_name|multiple.*encoder/i.test(message)?"referenceTextEncoder":/ip_adapter_name|lora_name/i.test(message)?"referenceAdapterModel":"";fix.hidden=!error||!key;fix.dataset.toolFocus=key}
    for (const status of this.root.querySelectorAll<HTMLElement>(
      '[data-role="run-status"], [data-role="prompt-run-status"]',
    )) {
      status.textContent = message
      status.style.color = error ? "#ef7777" : ""
    }
  }
}
