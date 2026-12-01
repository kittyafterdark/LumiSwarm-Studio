# Lumiverse extension build exception

This repository is a Lumiverse extension, not the Lumiverse core checkout.

The live-environment PR protocol still applies to preserving repository state, scoped edits, newline conventions, validation, and commit/push authorization. Its generated-artifact exclusion applies to Lumiverse core PRs and incidental build/test output.

For extension repositories whose manifest loads committed build artifacts directly, those artifacts are required deliverables:

- Build the extension after changing its source, using the repository's build command.
- Validate the resulting runtime and review the generated diff.
- Commit and push the required compiled entry files together with the source changes when committing/pushing is authorized.
- Do not restore those required build artifacts merely because they are generated.
- Continue excluding incidental reports, screenshots, coverage, caches, and unrelated generated files.

For Swarm Studio, `spindle.json` loads `dist/frontend.js` and `dist/backend.js`. Run `npm run build` before completing a source change and include whichever of these entry files changed. A source-only push leaves installed extensions running the previous code.

## UUID generation and host compatibility

- Reuse Lumiverse's established UUID utilities. Never introduce a parallel UUID implementation.
- Spindle frontend: `ctx.uuid.v4()` or `ctx.uuid.v7()`; use Studio's bound `createRequestId()` for Studio-owned IDs. The old-host fallback is an opaque compatibility identifier, not a UUID. For APIs requiring a UUID, require the host helper.
- Spindle backend: `await spindle.uuid.v4()` or `v7()`; use `backendUuid()` for new durable UUIDs. Check host capability/helper availability. Persist missing legacy IDs once and preserve existing persisted IDs.
- Include UUID helpers in integration mocks. Audit compiled frontend and backend for blocked `crypto.randomUUID()` and handwritten UUID algorithms. Seeds, fingerprints and fixed semantic keys are not UUIDs.
- The public `lumiverse-spindle-types` dependency is 0.6.84. Feature-detect `message-tag-display-slot-v1 >= 1` and `image-gen-stream-trace-v1 >= 1`; request native traces via `includeTrace: true` only on supported hosts. Keep callbacks pure and respect request ownership. Older host logs may be correlated offline by exact persisted image ID, never by chronology. Do not access general server logs from the extension.
- Core, host handlers, worker transport, public types, capability advertisement and extension consumers must agree; test the real public boundary. Document any temporary typed compatibility adapter and its removal condition.

## Delivery and maintenance

- Start from the latest supplied checkout, including changes from other agents. Reconcile divergent releases selectively rather than overlaying an older source tree. Preserve repository-relative paths and line endings. Use ripgrep for discovery.
- Extension releases are full cumulative editable source overlays, including matching compiled entry files, tests, scripts, config, documentation, version metadata and regenerated checksums. Exclude installed dependencies and incidental test output. Upstream Lumiverse PRs are modified-files-only archives, with deletion/rename notes when needed.
- Run the default contract suite and relevant compiled browser fixtures. Distinguish mocked SDK/provider tests from live host and GPU validation. Record skipped checks and tooling substitutions.
