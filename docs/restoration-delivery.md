# Restoration & Lumiptimization · alpha.19.4

## Clone stamp

1. Open Edit and choose **Clone stamp**. Alt-click a source point, or choose **Pick clone source** and tap the canvas.
2. Paint the repair on an unlocked visible layer. **Sample visible layers** uses the visible composite rather than only the active layer, so an empty repair layer can borrow intact artwork beneath it.
3. Size, hardness, opacity, selection and Lock transparency follow the normal raster tools. Each stroke uses an immutable source snapshot, starting at the chosen point; it does not continuously resample its own new pixels. Undo reverts the committed stroke.

## AI-assisted canvas repair

1. Use Crop & transform → Canvas size to extend the document, preserving the original pixels. Choose **Outpaint**.
2. With no active selection, Outpaint targets the tracked extended region; **Select extended area** makes that region an explicit selection. Alternatively draw your own repair selection. Set Context overlap (0–64 px).
3. Choose **Open outpaint**, inspect and adjust the mask and generation settings in the existing Inpaint dialog, and generate a variant. The input is a saved working image, not a new delivery compression. The mask editor uses the existing up-to-2048px provider working size and aligned dimensions.
4. Choose **Use variant in Edit**. The actually submitted mask clips the returned result on a new Outpaint repair layer. The patch is resampled to the document geometry; existing layers are not resampled or overwritten. Inspect the silhouette, seams and alpha, then refine or undo. The mask overlap may intentionally cover some existing pixels on the new layer.

A repair needs another layer within the eight-layer/128 MiB live raster budget. Changing the document before accepting a result rejects the stale handoff; the generated image remains in Library. Outpainting does not guarantee model fidelity or background transparency. The provider may need a separate background-removal pass on the repair. No new provider endpoint, SDK permissions or host changes.

## Delivery optimization

**Settings → Generation → Output storage → Auto optimize · WebP**, directly below Keep Studio outputs only in Lumiverse. This is account-scoped, off by default, with initial quality 95 (integer 70–100). Quality 100 is not a lossless guarantee. Enable it for final artwork, not as a replacement for resolution changes or AI enhancement.

| Surface | Delivery boundary |
|---|---|
| Generate / Quick Create | Saved final output |
| Ordinary AI upscale | Saved result; working-copy handoffs are excluded |
| Inline illustrations | Base attachment when no AI chain ran, or completed AI Finalize chain; early previews unchanged |
| Background Workshop / variants | Approved candidate, not vetoed/unapproved draft |
| Genesis | Final expression before publication |
| Expression Studio | Save to cast member / Send selected; explicit Optimize selected or row WebP also available on the final step |
| Edit | Save copy / replacement; explicit PNG and WebP download independent of the preference |
| Finalize | End of chain or accepted last Render Lab candidate; optional saved recipe flag and Optimize current image |

Backend delivery reads the owned PNG/JPEG through the existing Spindle images API, attempts native Bun.Image WebP, checks the encoded size and dimensions, then saves a distinct owned derivative only if smaller. Animated PNGs and existing WebP are skipped. Existing same-source/quality derivatives can be reused. Delivery derivatives retain parent/asset provenance and applicable location/Genesis metadata. The optimizer itself never deletes the original; explicit existing draft-deletion/Vacuum policies remain separate. Later manual inline Finalize uses the retained owned original when available, with attachment ownership still checked against the displayed image.

Browser Edit compares actual PNG and WebP encodings of the visible raster and chooses the smaller for an optimized save; it does not create an extra PNG working copy solely for optimization. Keep a PNG export if you need a lossless copy of newly painted pixels. Original source files are not overwritten. Unchanged source WebP copies and WebP downloads preserve encoded bytes; changed pixels may need a new encoding. Explicit WebP download honors the requested format even if not smaller. Encoding does not resize the artwork or reduce decoded canvas memory. Both formats use the existing acknowledged chunked transfer and 7.5 million data-URL character limit (approximately 5.36 MiB encoded binary).

Native Bun.Image availability depends on the worker runtime. If it is absent or encoding fails, automatic backend delivery keeps the original. Explicit optimization can report the error; Edit browser WebP export still works where supported. Retaining source files reduces delivery size, not necessarily total disk usage. Original source assets remain subject to existing independent user deletion policies.

## Existing Cast expressions (.19.5)

Explicit Optimize selected / WebP can read PNG or JPEG assets visible to the requesting account, including native Lumiverse imports that are not owned by Studio. Automatic delivery remains restricted to Studio-owned outputs. No original is modified, transferred to another account or deleted. Missing or inaccessible sources still fail safely.

The batch encodes copies first, then sends one scoped reference commit for the selected wardrobe. A replacement is applied only if the current slot still points to the expected source (or already points to the same derivative), and the derivative is owned and has matching recorded lineage. Changes to other expressions, wardrobes and linked Cast identities are preserved by the library lock and reconciliation. The summary counts confirmed replacements, not just encoded copies; per-expression notes explain skips, failures and unapplied copies. Reopen a stale workshop before making further whole-set changes. Existing matching derivatives are reused when their generation records and images are available. Cancel before the commit to leave pending references untouched; already-created copies remain in Library.

Run `bun run test:cast-delivery:ui` for the compiled Cast/Expression Studio mixed-batch regression, including concurrent replacement protection and a successful retry. Live smoke test: reopen an affected wardrobe, run Optimize selected, check per-row results, then close and reopen to verify the referenced WebP IDs. A missing source still needs recovery or reattachment from the actual original asset.

## Cast-wide optimization (.19.6)

Open a Cast and choose **Cast options → Optimize cast**. Review the member and outfit counts, then start optimization. The modal shows shared percentage progress, per-member settled/applied/skipped/issue counts, expandable details and before/after bytes for unique applied sources. The percentage includes checked copies awaiting commit but cannot reach 100% before all outcomes are settled. Each source is encoded at most once per run; replacements use the existing revision-checked operation in bounded wardrobe batches.

The action covers available expression wardrobes of the current Cast only. Hidden and archived wardrobes, standalone reference portraits, backgrounds and unrelated Library assets are not included. Linked identities continue sharing artwork. Explicit optimization works with automatic optimization disabled and uses the account's configured quality. Originals are retained. **Stop after current image** stops scheduling further conversions and commits completed copies in the current batch; already applied replacements are not rolled back. Closing/reloading the workspace ends local orchestration; an in-flight host request may still finish. Reopen and retry to process remaining images, with matching derivatives reused by the existing optimizer. This is not a durable background job.

Run `bun run test:cast-delivery:ui` for both the wardrobe and Cast-wide browser fixtures.

## Verification and live smoke tests

Run `bun run build`, `bun run typecheck`, `bun run test`, and `bun run test:restoration:ui` (Python Playwright, Pillow and Chromium). The compiled tests use scoped mock host/provider boundaries and real browser pixel/encoding checks. They cover clone and repair pixels, actual Edit → Inpaint mask submission and accepted result, unchanged WebP bytes, preference rollback/concurrent writes, owned storage, smaller-only behavior, derivative reuse, account isolation, working-copy exclusion, terminal publication and last-candidate selection. Native Bun encoder output is represented by real encoded fixture bytes in backend tests; the real worker encoder and GPU have not been exercised.

On a live installation, enable the preference, generate a PNG, and confirm that a smaller WebP appears with its retained original in Library. Verify the actual MIME and alpha, not only the file name. If no smaller WebP is created, inspect the original size and backend warning. Turn the preference off and confirm the next generation retains its provider format. In Edit, extend a sprite and clone/repair the edge, submit an adjusted outpaint mask, accept the result and inspect the new layer. Undo, export and replace only after reviewing. Try a Finalize recipe with the explicit flag while the global preference is off; only its final selected result should be optimized.
