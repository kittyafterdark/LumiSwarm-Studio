# Reference adapters

Reference conditioning is in **Generate → Tune → Reference conditioning**.
Choose a method and a saved image in Reference A, or enable the character/look
reference binding. That binding uses the reference method saved in the Studio
profile; existing profiles still select Anima Ref Adapter. Expression Studio
has its own **Reference method** selector. Its **Generation settings → Rendering**
section contains adapter weight filenames, text encoder and strength controls.
Cast workshops retain settings per appearance set; new reference methods also
round-trip through saved expression settings and generation-profile reuse.

| Method | Required custom nodes | Weights |
| --- | --- | --- |
| Anima Ref (existing) | `AnimaRefAdapter` | Existing Anima Ref v2 weights |
| Anima IP-Adapter | `AnimaIPAdapterLoader`, `AnimaIPAdapterApply` | Installed Anima IP weights and SigLIP2 encoder, per upstream setup |
| Illustrious IPAdapter PLUS (existing) | SwarmUI's advertised IPAdapter PLUS path | Matching SDXL PLUS and CLIP Vision weights |
| Krea Identity Edit V2 | `Krea2EditModelPatch`, `Krea2EditGroundedEncode` | One installed `krea2_identity_edit_v2` full/r128/r64 LoRA |
| Krea ReID | `Krea2OstrisEditModelPatch`, `TextEncodeKrea2OstrisEdit` | `krea2_reid_rank32.safetensors` |
| Krea Reference V11 | `KGKrea2ImageGuideCardV11`, `KGTextEncodeKreaImageReferencesV11` | No extra trained reference-adapter weights |

Krea methods use a Krea 2 checkpoint, a matching Qwen3-VL text encoder loaded
with type `krea2`, and Qwen Image VAE. Anima IP uses an Anima checkpoint and the
Anima text encoder. The existing standard loaders are used; `.gguf` checkpoints
require `UnetLoaderGGUF` on the backend. Other loader variants are not guessed.

Auto file selection only succeeds for one matching installed file. When more
than one matches, open Tool settings > Reference from the gear beside Ref.
Choose the exact installed filename for the affected component and scope. Installed schema defaults supply
required adapter controls; missing ports, nodes or weights produce an explicit
error before image generation. Download/install nodes and weights separately;
this update does not bundle or install models.

New methods use one reference image per run. Existing Anima Ref retains its
two-image left/right stitching. Krea Reference currently wires one guide card;
choose subject, style, pose/layout or balanced purpose. It does not expose the
upstream twelve-card or concept-slider manager.

Identity Edit uses V2's pixel-space source/target-latent preparation and image-
grounded positive and negative text encodings. The single reference is placed
beside the output layout for restaging. ReID uses the official small reference
budget, cached reference attention, index-timestep-zero conditioning on both
branches and fixed 8-step/CFG-1 Euler/simple sampling. Crop a portrait yourself
when you want identity guidance without carrying over the source outfit/pose.
V11 connects the guide card to the stack encoder; it does not apply an edit LoRA.

The reference input conditions a noise-started text-to-image render. Custom
workflow conflicts are rejected. Use the existing Anima Ref refinement path
for adapter-assisted img2img; the new methods do not replace that path.
Conflicting functional adapter LoRAs are rejected; ordinary style LoRAs remain
in the graph and a selected adapter is not loaded twice.

## Upstream contracts

- [Anima IP-Adapter](https://github.com/i5031337/comfyui-anima-ipadapter): loader/apply ports and SigLIP2 requirements.
- [Krea Identity Edit V2](https://huggingface.co/conradlocke/krea2-identity-edit): weights and [ComfyUI-Krea2Edit nodes](https://github.com/lbouaraba/comfyui-krea2edit).
- [Krea ReID](https://huggingface.co/yijunwang2/krea2-reid): published workflow and [Ostris nodes](https://github.com/ostris/ComfyUI-Krea2-Ostris-Edit).
- [Krea Reference](https://github.com/kgilper/krea-reference): stable V11 guide-card/encoder contracts. Experimental V12/V13 are not used.

## Verification

PASS: graph contracts for all four additions; installed-schema/default checks;
missing nodes/ports, model mismatch, custom workflow conflicts, inaccessible
sources, ambiguous filenames and functional-LoRA conflicts; legacy delegation;
style-LoRA preservation and adapter deduplication.

PASS: actual compiled Generate and expression handlers dispatch each method
through mocked SDK/provider boundaries. Missing adapter nodes never dispatch.
The full default contract suite, typecheck and build pass. Browser fixtures at
1440/640/390px exercise the production controls, mobile Tune navigation,
reference-method selection, single-image guard, profile restoration, stored
expression method and runtime errors. Screenshots are retained locally.

NOT RUN: live GPU/provider validation or inference-quality evaluation with real
weights. Tests validate graph structure and integration, not output likeness.
No additional Lumiverse core patch is required by these adapters.

Delivery is direct source and compiled-bundle updates in the dev checkout, with
no new ZIP. The prior dev source/bundles and the transfer manifest are
backed up in ignored artifacts before updating the dev checkout.
