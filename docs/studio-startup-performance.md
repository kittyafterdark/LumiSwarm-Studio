# Studio and Library startup performance (.19.7)

## Scope

Measured and optimized the existing compiled UI and backend from .19.6. No new APIs, permissions, persistent caches, generation scheduling changes, or source-file exclusions. Original image references and folder membership remain authoritative. Existing Cast and delivery optimizers are unchanged.

## Findings and changes

- `listLibraryOutputs` previously called `listOutputs` for each 200-image page, which re-read and indexed the entire generation-record registry each time. It now gathers owned small-image metadata pages, then joins a single registry snapshot. The existing 100-page safety bound is retained; no additional truncation is introduced.
- Folder landing used `Array.find` for each member ID against the full inventory. A local Map now resolves IDs in linear inventory-plus-membership work, preserving the previous first-match behavior. Folder and grid thumbnails use native lazy loading and asynchronous decoding. The folder grid only renders when visible; the visual-profile pane only renders when opened. Normal navigation avoids unnecessary selection filtering and repeated page filtering.
- The latest successful inventory is retained only by the open Studio controller. Reopening displays it immediately and always refreshes from the host. Opening a new Studio still obtains a fresh inventory. First open shows a loading state. No persistent cache is introduced.
- Independent account-scoped bootstrap reads overlap after ordered profile/context macro publication. The active chat remains the dependency for scoped history and character tags. Permissions, request payloads, and error behavior remain unchanged. No provider-session or model/workflow discovery changes.

## Controlled measurements

`tests/library-performance-browser.py` exercises the real compiled browser UI against a mock Spindle host with 5,001 output records, 60 folders and 350 member references per folder. The metric includes synchronous response handling and landing DOM construction; it excludes host transport, image download/decode and browser paint. Four samples per viewport; the reported statistic is the upper median (third of four sorted samples). Baseline is the .19.6 compiled frontend; candidate is .19.7.

| Viewport | .19.6 | .19.7 |
|---|---:|---:|
| 1440px | 359.9 ms | 15.7 ms |
| 390px | 352.4 ms | 9.2 ms |
| 320px | 370.8 ms | 8.7 ms |

The new backend contract requests 5,001 images through the real compiled handler and mocked SDK. All 26 pages and original ordering are retained, with exactly one metadata-registry read (previous algorithm would read 26 times). It checks first/last metadata and missing metadata, owned/small lookup, and account scoping. The browser fixture also verifies that hidden refresh does not reconstruct the folder DOM, cached reopening uses the latest available snapshot before the refresh response is released, and a later host response updates the count.

## Reproduction

```powershell
npm run build
npm test
npm run test:library:performance
npm run test:library:navigation
```

For a baseline comparison, set `STUDIO_SOURCE` to an extracted .19.6 checkout with `dist/frontend.js` and `STUDIO_PERF_BENCH_ONLY=1` for the benchmark-only run; clear both environment variables for candidate validation. The browser harness requires Python Playwright and Chromium (`CHROMIUM_PATH` can override the executable).

## Remaining audit opportunities

- Cold Studio readiness still depends on profile/context macro publication and the Swarm connection discovery chain (models, LoRAs, options and workflows). Instrument individual phases in the real host before deciding whether to split initial metadata discovery or reuse a short-lived, account/connection-scoped catalog. Existing manual refresh and provider permission semantics must survive. Do not cache provider credentials or assume concurrent session creation is safe.
- Cold Library still enumerates all owned image metadata pages. Incremental server paging/search and a small first-page response would need a larger protocol/UI change, with particular care for folder totals, selection, favorite filtering and provenance.
- Frontend and backend are each built as a single required entry artifact. Module splitting/lazy workspace mounting is a separate architecture change, not part of this maintenance pass.

## Validation and limitations

The full 57-command contract suite, compiled library navigation and large-library browser fixtures at 1440, 390 and 320px, build and strict TypeScript check passed in the local harness. Typecheck used TypeScript 5.8.3 with the pinned 0.6.84 Spindle declarations from the supplied dependency tree (the bundled TypeScript 7 Windows executable was unavailable; the unsupported `--ignoreConfig` flag was removed in a temporary local wrapper). No actual Lumiverse installation, network timings, or GPU execution were tested. The fixture numbers are not a claim about real-world end-to-end Studio startup latency.


## Second pass (.19.9)

### Actual startup boundaries

Direct Library entry is now renderer-independent until the user enters a renderer-dependent action or workspace (including output Inspector or a bound character folder). Both Studio and Quick Create bootstrap opt out of native model discovery; Quick Create requests a model-only label response when its composer first needs it. Model labels are scoped to the selected connection, with the connection name as the fallback. Account-level preferences and existing ordered profile/context macro publication still run at bootstrap. Text-parser discovery and optional linked reference publication retain their existing behavior.

Generate still needs model, checkpoint, LoRA and parameter metadata to hydrate the saved draft, trigger words and model-aware controls correctly. It loads those independent reads concurrently, reusing the existing metadata session, rather than prematurely advertising an incomplete renderer as ready. Saved workflow listing is deferred until needed; restored workflow drafts and other generation-dependent surfaces obtain their catalog. Workflow reuse retains the requested name while loading and prevents a silent standard-generation fallback if unavailable. No provider catalog is persisted or cached across accounts. Existing session caching and permission checks remain in place.

### Incremental inventory protocol

`list_library_outputs` with `incremental: true` emits ordered, request-scoped `library_outputs_page` messages (offset, outputs, total and folders on the first page), followed by a `library_outputs_result` completion count and folders. Existing full-response callers still work. Each page is ownership-filtered and annotated from one metadata snapshot; the 200-image page and 100-page safety bounds are unchanged. The final incremental response does not retransmit the image inventory. The cold frontend displays loaded records and marks counts partial; selection and broad folder mutations wait for the completed first inventory. Warm refreshes leave the previous complete snapshot usable until commit. Incomplete or out-of-order responses fail visibly; superseded requests cannot update the current scan. Known local image and folder mutation notifications restart an in-flight inventory rather than permitting stale completion to overwrite the new state. The host image listing is not a transactional snapshot across arbitrary external mutations; reopening refreshes it.

### Mounting and measured results

Cast, Visuals, Lore, Edit and Finalize already instantiate their controllers on demand. This pass additionally defers the saved-workflow, missing-LoRA, save-preset, preset-manager, move-folder, new-folder and character visual-profile dialogs until first use. It does not split the compiled bundle or unload visited workspace controllers.

The same compiled Library-launch fixture with bootstrap and inventory responses held counted 1,539 initial `.ss-shell` descendant nodes in .19.8 and 1,300 in .19.9 at 1440, 390 and 320px (239 fewer, about 15.5%). Constructor wall-clock samples varied across concurrent browser runs and did not show a reliable speedup; node counts and elimination/deferment of provider calls are the measured improvements. The .19.9 final 5,001-image/60-folder regression measured 15.7, 9.7 and 11.4 ms for synchronous complete-response handling and folder DOM construction at those widths, respectively. It is not a cold network benchmark. The incremental test deliberately holds later pages, demonstrating that the first page renders before completion, without assigning an invented network time saving.

### Reproduction and verification

```powershell
bun run build
bun run test
bun run test:startup:ui
bun run test:library:navigation
bun run test:library:expressions
# Optional cold-shell comparison against the exact .19.8 ZIP or extracted checkout:
$env:STUDIO_BASELINE = "C:\path\to\Lumiswarm-1.1.0-alpha.19.8-CUMULATIVE.zip"
python tests/studio-startup-benchmark.py
```

The final compiled default 57-command contract suite, strict TypeScript check, staged-inventory and workflow reuse fixture, Library navigation, nested expressions, 5,001-image performance fixture (1440/390/320px), legacy Library v10, Lookbook v17, and Quick Create v21 browser fixtures passed. Backend mock contracts verify zero native model calls on deferred bootstrap, skipped workflow listing, explicit retrieval and the full 26-page inventory with one registry read, correct account routing and unchanged legacy responses. Browser fixtures use actual compiled extension code against a mock Spindle host. Typecheck used TypeScript 5.8.3 with pinned Spindle 0.6.84 types; the Windows TypeScript 7 executable cannot run in this environment. Live host message scheduling, remote API latency and GPU operations were not measured. No new host permissions, dependencies, upstream changes or generation lifecycle changes.


## Third pass (.19.10): warm renderer catalogs and Cast readiness

A full Studio open still creates its own controller and sends `bootstrap` and `load_connection`. The controller now opts in to reuse for initial renderer hydration. A bounded worker-local cache (16 entries, five-minute TTL, account/connection/discovery-mode keyed) stores successful metadata catalogs only. Every lookup resolves the current connection and checks permissions and metadata token fingerprint. A changed connection, credential, expired catalog, explicit connection change or explicit Refresh metadata results in fresh discovery. Token changes, preset mutations and completed LoRA downloads invalidate affected entries. Incomplete catalogs are not admitted; if token fingerprinting is unavailable, authenticated reuse is disabled. No credential is persisted by this cache and it does not replace provider sessions or generation authorization. A standard catalog and a workflow-inclusive catalog remain distinct; a change of mode may require discovery. Bootstrap itself is not eliminated.

Cast dialogue presentation uses the existing render-only message content processor and exact `data-ss-cast-slot` placeholders, not the generic inline illustration tag interceptor. Its `load_cast_library` request now opts into `presentationOnly` (one normalized library read, no active-chat or Genesis-job reads). Previously confirmed explicit chat mappings can hydrate immediately from the account library while a fresh snapshot is requested; an unmapped chat waits for authoritative default resolution. Chat-specific preferences and card overrides remain independently scoped. Escaped-only Cast envelopes now pass the parser's early guard. Exact slot/cue attribute changes schedule hydration even when the host reuses a DOM node. Ordinary prose rows are skipped and unchanged cards avoid unnecessary resolution work.

### Live diagnosis if raw tags persist

The supplied staging host has a separate display preprocessing path. A remote chat normally requests `/api/v1/chats/<id>/display-preprocess`; a locally owned chat can use a local display resolver instead. A failing or absent preprocessing result can leave original text visible. This was identified in the supplied staging source, not established as the cause of the reported live failure. Do not rewrite rendered prose or stored messages as a workaround.

1. Reload the extension, open a previously populated chat, then edit an assistant message containing a complete Cast envelope. Record the timing and whether the raw tag eventually becomes a card.
2. In browser DevTools Network, filter `display-preprocess`. Inspect the relevant response, HTTP status and duration. If no request appears, record that fact (a local resolver or cached path is possible; absence alone is not proof). Check whether transformed content contains `data-ss-cast-slot` or still contains the raw envelope.
3. In Console, `document.querySelectorAll('[data-ss-cast-slot="1"]').length` counts actual host placeholders. If a transformed response contains placeholders but the rendered DOM does not, examine host display processing. If the DOM has placeholders but no cards, investigate extension hydration. If preprocessing returns raw envelopes, investigate the host/processor boundary before changing the frontend.
4. Share only the relevant complete envelope and diagnostic results, not the entire private chat.

### Verification

`bun run test:cast:readiness` exercises the compiled frontend at 1440/390/320px: escaped envelope, attribute-only edit, mapped chat change with held refresh, unmapped chat, prose preservation and no duplicate cards. The startup browser fixture verifies closing/reopening the full Studio requests catalog reuse and restores the workflow selection; backend contracts independently verify zero native model/remote metadata requests on warm reuse, isolation, permission/credential changes, expiry and invalidation. The full 57-command suite, backend render-hook tests, current Member Atelier, remount and stage-direction projection fixtures pass. A legacy standalone API browser test has a stale export shim and obsolete right-click quick-picker expectation (confirmed failing on baseline .19.9 after fixing its shim for comparison); it is not claimed as passing. Typechecking uses TypeScript 5.8.3 with pinned Spindle declarations. No live provider or chat-entry wall-clock measurement was taken; this is elimination of redundant calls and work, not a measured live latency claim.
