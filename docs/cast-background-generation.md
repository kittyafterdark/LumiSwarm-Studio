# Cast background generation (1.1.0-alpha.4)

## User workflow

Open **Cast → select an album → Backgrounds**. The existing Add background (Library / upload), rename, replace, default, remove and export controls remain. **Generate** opens the Background Workshop with a scene name, packet key and environment description, inherited renderer settings, optional checkpoint/sampler/scheduler/steps/CFG, aspect or dimensions, seed, negative prompt and explicit environment LoRA stack. Manual renders enter review: Accept registers the candidate; Veto leaves it unregistered. Failed session jobs can be retried. It is usable even with inline generation off. Job state and progress appear in the Backgrounds modal. Since alpha.7, the Generate preview has an independent scenery progress strip and the floating widget shows pending/completion/failure status. These indicators do not change the current illustration or its Append target. **Reuse asset** opens Background Assets and registers the chosen image immediately, retaining an existing scene name and key when possible. Occupied keys receive a unique suffix; assets without a remaining scene reference receive a deterministic fallback label and key. Already registered images are not added twice. Rename remains available afterwards.

Enable **Inline generation** separately in each Cast to permit model-authored background jobs. The Cast must also be deployed/injected for the chat. The opt-in defaults to false for all existing and new albums. Disable it to stop accepting new automatic requests; a queued request is checked again before rendering. An already running render is allowed to finish. Existing dialogue and saved images remain usable while the switch is off.

## Inline protocol

Example of a completed assistant reply, for an album with ID `crew` and an existing expression `shoto-neutral`:

```text
They enter the library as the last of the daylight fades.
<swarm-background=crew:library-dusk>Empty school library, wooden shelves, large west-facing windows, amber dusk lighting, wide establishing shot.</swarm-background>
<swarm-cast=shoto-neutral background=library-dusk>“It's quiet in here.”</swarm-cast>
```

The injected protocol substitutes the real album ID. The background request is separate from the speaker's dialogue. At most one new-background request is accepted per completed reply, and the same reply must use its key in a fully closed packet for a real saved expression. Requests inside code examples, comments, payloads or dialogue are not jobs. No render is triggered by history loading, a user message or streaming tokens. The backend checks the persisted assistant message and exact source content, active Cast association and its current opt-in. A short retry accommodates a late message mount; a mismatched edited source fails closed.

Subsequent packets only use `background=library-dusk`. The canonical key and rename aliases are listed in the prompt. A matching saved key or alias needs no new generation. An explicit `background=none` opts out of the scene even when there is a default. The existing stage default or neutral presentation remains the fallback while a new scene is pending. Once the image is saved, the Cast library event rehydrates existing cards referencing that key. The raw source, including the request, remains in the stored reply; the render-only transform hides the request and prompt-history compaction strips it from assistant history.

## Render isolation and optional location Lore

Backgrounds are ordinary environment-only image generation jobs, not a second character illustration. They use the effective Studio checkpoint (or default Swarm connection), basic sampling controls, a random seed and a default 16:9 canvas. The specialized prompt uses scenery/no-human tags for Anima/Illustrious and an empty establishing-shot description for MOSS/Krea. This is a prompt instruction, not a guarantee the diffusion model will never depict a person.

The normal character/persona compiler path is intentionally bypassed. Studio profile prompt and negative prompt, character/Look recipes, inherited LoRAs, preset macros, reference images, raw workflow/parameter overrides and chat/character image ownership are not carried over. This protects reusable scenery from identity leakage. To use a dedicated location style or checkpoint, configure an enabled visual identity for the location in Lore; a background request may include one explicit eligible marker such as `[[lore:entry-id]]`. The backend revalidates native activation for the original chat, requires entity type Location, then applies its model-specific prompt, negative prompt, checkpoint, aspect, configured LoRA stack and reference conditioning. Character/outfit/creature/style markers and multiple location IDs are rejected. Manual requests may use a location marker only when the selected album is assigned to the active chat. Native activation by itself does not inject anything.

## Asset lifecycle and failure handling

- Job identity is user + album + normalized scene key. Existing scenes and aliases, pending keys, and durable inline source receipts prevent unnecessary repeated renders. Background jobs are serialized per account, with a 12-job queue limit. Source receipts are bounded to the most recent 1,000 accepted inline requests. Errors remain visible in the session; a manual retry is permitted. Since alpha.20.2, Stop cancels queued or active manual scene/variant jobs, suppressing late callbacks; provider interruption is best-effort. Automatic narrator jobs and restart recovery are unchanged. Veto does not save or reload the library; scene and variant removal use a scoped, snapshot-guarded reference operation. See [Background lifecycle](background-lifecycle-alpha202.md).
- On completion the ordinary generation record and permanent Studio asset provenance are saved with `studio_stage=cast_background`, `studio_cast_group` and `studio_background_key`. The returned image ID must be owned/available. No duplicate image is uploaded or copied.
- For automatic jobs (and accepted manual candidates), the owned image is registered in the unbound **Background Assets** Output Library folder (stable ID `cast-background-assets`), then the same ID is registered as a scene on the original Cast. Automatic jobs archive first to preserve the render if Cast changes during generation. Manual review checks the Cast and key again before archiving; unapproved images remain in Outputs. Review and retry state are session-local. The existing folder/Cast reference checks protect it from Vacuum. The generated scene does not automatically become the default.
- All Cast writes use an account-scoped lock. The workspace includes its confirmed snapshot signature with full saves; a stale save is rejected rather than overwriting generated or concurrently edited data. Reload the authoritative Cast when prompted. A failed provider job never creates a phantom scene. If registration fails after rendering, check the Output Library / Background Assets before retrying. Deleting a scene reference does not delete the original image or the shared folder reference.
- Cross-Cast reuse is explicit via Reuse asset (or the normal Library picker), not automatic matching by name: two unrelated albums can both have a `library` with different artwork. The existing per-Cast Export folder action still works. Folder limit 80, folder image limit 500 and Cast scene limit 100 remain enforced; no silent eviction.

## Location atmosphere variants

Open **Cast → Backgrounds → Location variants** (image icon on a scene card). The original image remains the canonical source. Each scene can hold one optional image for Daylight (`daylight`), Dawn (`dawn`), Sunset (`golden-hour`), Night (`moonlight`), Overcast (`overcast`), Rain (`rain`), Snow (`snow`) and Fog (`fog`). Import/Replace selects an owned Library image; Remove unlinks the variant without deleting the asset. Changing the base image preserves existing variant links; review them if the scene geometry has changed.

Generate opens the existing Background Workshop with the original scene as the init image, a suggested atmosphere prompt and adjustable creativity (default 0.65, range 0.05–1). The canonical dimensions are inherited unless both dimensions are set. Sampling controls inherit the current Studio renderer unless overridden; the original prompt and generation recipe are not automatically reconstructed. Explicit environment LoRA stacks are supported; inherited character conditioning and Lore reference markers are excluded. Every derived render comes from the canonical image, not another variant. Layout preservation depends on the provider/model; structural conditioning is not added by this feature.

Review candidates through the workshop or Backgrounds. Veto leaves the output unregistered; Accept adds the owned image to Background Assets and assigns it to the original scene/condition. Approval rechecks the original image ID and previous variant ID; stale replacements fail rather than silently overwriting newer artwork. Imported images are references, not copies. The Cast export includes all unique canonical and variant images. Removing a reference does not delete the image. Review, retry and background-job recovery remain session-local.

No new narrative protocol is required. For example:

```text
[[scene: library]]
[[lighting: moonlight]]

<swarm-cast=shoto-neutral>“It's quiet.”</swarm-cast>

[[atmosphere: rain]]

<swarm-cast=shoto-neutral>“Listen to the rain.”</swarm-cast>
```

An exact story rain/snow/fog variant takes precedence over an exact lighting variant. Clearing weather restores the lighting variant, and clearing lighting restores the original when there is no weather match. If no relevant image exists, existing atmosphere grading and effects continue. Matching lighting artwork skips background-specific grading to prevent double lighting; actor grading and particles remain. Weather artwork can still receive lighting grading. Explicit Theater scenery overrides take priority; manual Theater weather effects remain separate from the story-driven variant choice. A location's canonical key and aliases stay the same across changes, so a variant does not create a new scene or clear the actor roster. Rendering or replaying cues never launches a variant generation.

Validation: `npm run test:location-variants` and `npm run test:location-variants:ui` (Chromium with mocked host/provider; desktop, 390px and 320px). For live smoke testing, import a night image, generate a rain candidate, veto/approve it, verify original/variant switching in chat and Theater, and rewind across the cues. Inspect the provider's actual init-image parameters, output resolution and visual layout before approving. Test stale candidate rejection after editing the canonical artwork. No real GPU/host run was performed for this release.

## Validation and live checklist

`npm run build`, `npm run typecheck` (or set `STUDIO_TSC` to an available TypeScript compiler), `npm test` include the mocked provider/ownership/lifecycle regressions in `tests/backend-contract.mjs`. `python tests/cast-background-generation-browser.py` exercises the compiled workspace and live narrative hydration at 1440, 390 and 320px. `python tests/cast-worlds-browser.py` exercises existing non-generative management and rendering. Tests use fixture images and mock provider/storage; they do not prove live Swarm image quality or Lumiverse event delivery timing.

Live: enable inline generation for a deployed Cast, request a new empty scene, confirm one render, open Backgrounds and verify the key, inspect Background Assets and confirm the same image ID, reuse that image in another album, then repeat the original scene. Verify no inherited actor LoRA/identity or reference conditioning and no duplicate render. Try a location Lore marker, disabled inline generation and a provider rejection. In a real Swarm run, inspect resolved provider metadata and Vacuum reference state.
