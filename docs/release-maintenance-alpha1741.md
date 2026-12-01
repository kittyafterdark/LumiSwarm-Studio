# Alpha.17.41 maintenance release

## Baseline and scope

This is a cumulative overlay of the supplied `LumiSwarm.zip` checkout (manifest .17.39, public Spindle types 0.6.84, with live trace and early full-image preview changes already present). No upstream commit identifier was supplied. The earlier .17.40 archive was used only to recover missing UUID and offline diagnostic work; it was not overlaid wholesale. No host, SwarmUI, generation scheduler, permissions or visual redesign changes are included.

- Durable UUIDs use the host helper. Existing look IDs and other stored fields remain intact; missing legacy look IDs are persisted before exposure under the account storage lock. Older frontends retain an opaque non-UUID request-ID fallback. No parallel UUID implementation.
- Edit, Finalize despill and Expression Studio despill use asynchronous PNG encoding and the shared acknowledged 96 KiB chunk transport. The existing 7.5 million encoded-character limit remains. A stopped precommit transfer is discarded; a dispatched commit may complete, so never automatically retry it. The legacy direct RPC is still supported for compatibility.
- Native display slots require capability version >= 1; native trace delivery and provisional image preview are retained. Permanent attachment and derivative execution still follow the authoritative lifecycle.
- The offline report consumes the live Diagnostics export, including source-clock milestones and receipt-side preview timing. Legacy host logs are optional; ambiguous joins are not guessed. The report strips internal IDs and does not access a host or provider.

Deferred feature work (location variants, expanded layers, unified production recipes, durable background jobs and receipt compaction) remains out of scope.

## Verification

- `npm run build` completed; both distributed bundles regenerated from this source.
- Strict `npm run typecheck` passed using installed TypeScript 5.8.3 via `STUDIO_TSC` (wrapper only removes the newer `--ignoreConfig` option). The bundled Windows-only TypeScript 7.0.2 binary could not run in the Linux build environment; rerun the standard command in the target checkout.
- `npm test` completed all 56 self-contained contract/safety commands on Node 22.16.0, including UUID migration, concurrent storage, local PNG transport, native-resolution backend upload, finalize ownership/provenance, metadata registry, reference-link, native trace and offline report fixtures. Previously omitted self-contained contracts are now in the default command. Two stale source-extraction boundaries in older tests were repaired. The external core-source check is explicit (`npm run test:metadata:host`, set `LUMIVERSE_SOURCE` to the actual target Lumiverse checkout); it was not run because the matching checkout was unavailable.
- Chromium fixtures: Edit, Finalize/Render Lab, Expression settings and native timing diagnostics passed at 1440, 390 and 320px. Expression settings also passed a 360px host-width fixture, including the local despill pixel path with a mocked save boundary. The shared transport and Finalize UI separately exercise acknowledged chunk uploads. Inline recovery passed at desktop/mobile for missing, fractional, v1 and v2 capabilities. General Diagnostics completed at 1440px; the remaining mobile run hit the execution limit. These are compiled frontend and mock SDK/provider tests, not live host validation.
- The earlier supplied live diagnostic export was replayed through the new offline report: three completed inline illustrations and three incomplete refinement attempts stayed separate. Native progress-to-saved tails were 3.815, 3.764 and 3.833 seconds. Preview-cache receipt is not proof of browser presentation. That prior export is not included in this release.

## Local smoke test

Overlay this package at the existing extension repository root (do not overwrite user storage). Rebuild with `npm run build` if desired and reload using the normal host extension workflow. `npm run typecheck` and `npm test` should pass in the installed development environment. For the focused compiled browser matrix, install the existing Python Playwright/Pillow dependencies and configure `CHROMIUM_PATH` to a Chromium executable before `npm run test:maintenance-ui`.

1. Open an existing character look; confirm its existing ID and expression associations remain stable after reload. A legacy look without an ID must receive one persisted host ID.
2. Run Finalize despill on a saved transparent PNG and Expression Studio despill on a cutout. Verify native dimensions/alpha, progress through transfer/commit, source and derivative lineage, and that Stop does not duplicate a committed image. Keep the original. Also smoke-test Edit save and replacement.
3. Generate a multi-slot inline reply on the trace-capable host; verify early image previews, correct permanent attachment and subsequent refinement. Open Settings / Diagnostics, export a trace, and run `bun scripts/summarize-provider-timing.mjs "studio-trace.txt"`. Native and receipt durations should remain distinct, and partial attempts should not be treated as complete.

No fresh real Lumiverse or GPU run was performed for .17.41. Full browser regression coverage outside the focused fixtures was not repeated.
