# Tool settings

Open Studio settings → General → Tool settings, or use the gear beside Ref, the Init image panel, Edit, Finalize, Expression Studio or the Background Workshop. The shared dialog opens with the appropriate tab and workspace, without replacing the originating editor. General contains feature switches and chat automation; Inline Art contains the protocol, parser and finishing recipe configuration. The modal stays centered with a stable, viewport-capped height across tabs; long component lists scroll inside the body while the tabs and actions remain visible.

Component choices are scoped to an account, renderer connection, effective checkpoint architecture and workspace. Reference component choices also distinguish the actual adapter method. Unknown architectures are isolated by checkpoint. Native component selectors use Swarm's advertised parameter/model lists; custom Comfy graph loaders use their node-specific choices. Select the complete installed filename (including its directory) when more than one matches. Studio does not delete, download or install components.

- **Inherit** removes a local override; **Automatic** explicitly requests automatic selection; an installed filename selects that exact file.
- Shared defaults apply before workspace defaults. Existing explicit recipe, source, job and raw request settings retain precedence. Current Generate job edits its existing profile fields. Clear an explicit job field to allow inherited defaults to apply.
- Raw custom workflows own their loader graphs; Studio does not rewrite their explicit loader nodes.
- Finalize distinguishes native refinement, Anima reference refinement and detailer components.
- The previous legacy Anima loader fallbacks remain when no component override was set. Explicit automatic selection uses installed choices and reports ambiguity.

Installed file discovery requires the existing CORS proxy permission and, for custom graphs, the Swarm account's direct Comfy access. Different backend workers may expose different choices: discovery does not establish that every worker has the same files. Refresh after installing components or changing a backend. No upstream host changes are required.

## Scope and compatibility

The connection and checkpoint shown in the dialog come from its originating workspace. To configure a different connection or model, select it in Generate (or its owning workshop) and reopen Tool settings. Quick Create and Genesis are available in the scope selector; they do not have separate gears. UNet remains an explicit Generate job/model choice because it determines the architecture key. Native sampling, denoising, reference strengths and individual finishing stages remain in their existing editors.

Native Automatic VAE clears the explicit VAE filename and requests `automaticvae: true`; a raw request's explicit VAE/AutomaticVAE still wins. Graph Automatic selects a single matching installed file (or reports ambiguity); Illustrious detailer Automatic uses its checkpoint's VAE. Legacy graph fallback filenames are preserved when no explicit graph setting is supplied. Model/encoder and VAE inventories can differ between the native and graph paths.

Tool settings are read from account storage at manual request admission, tagged job reservation, expression preparation, background generation and Finalize-stage startup. Automatic inline Finalize carries the draft's settings snapshot through the finishing chain. Genesis keeps a snapshot across its render batch. Manual independent Finalize stage requests and resumed batches take a new snapshot. A retry using the original saved input preserves explicit component selections; Automatic can still discover a different installed file if the renderer inventory changes. This does not freeze unrelated provider configuration or model files.

## Local validation

1. Overlay the complete source archive onto the corresponding Studio 2.1.0 development checkout. No upstream Lumiverse or SwarmUI changes or new permissions are needed. Reload the extension using the normal development workflow.
2. Select the intended Swarm connection and checkpoint. Open General, check the automation/storage switches, and confirm protocol controls under Inline Art. Open Tool settings from General and set shared defaults, then from Ref and verify the Generate scope and adapter.
3. With two compatible VAE files in different directories, choose the exact path in Reference. Render with the affected adapter. Confirm the Swarm request uses that path and returns a saved image. Do not delete either VAE to resolve ambiguity.
4. In Expression Studio choose a different installed VAE for the same method; render and compare the loader node. Reset that scope and verify the next render inherits Shared. Repeat through Background Workshop and Finalize where appropriate. Close the nested modal and confirm the workspace draft survives.
5. Change the shared setting while a generation is queued or running. Check that the admitted job retains its captured values, and a subsequent generation uses the updated default. Use native Automatic VAE and verify the Swarm request contains the boolean flag rather than a filename.

Development commands: `npm run build`, `npm run typecheck`, `npm test`, `python tests/tool-settings-browser.py`, `python tests/academy-browser.py settings expressions backgrounds`, `python tests/academy-host-browser.py`, `python tests/cast-background-generation-browser.py`, `python tests/expression-settings-browser.py`, `python tests/output-optimization-browser.py`, and `node tests/reference-adapters-browser.mjs`. Browser fixtures use a simulated host/provider and require Playwright and Chromium; set `CHROMIUM_PATH` (or `CHROMIUM_EXECUTABLE` for fixtures using that variable) to the local browser executable as needed. No live GPU execution is implied by these tests.
