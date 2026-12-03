# Base update alpha.20.8: optional core enhancements

This release was unpacked from the cumulative extension source archive into
`LumiSwarm-Studio-base-update`. The previous extension checkout and separate
Lumiverse PR worktree are preserved. No core files were changed for this split.

## Compatibility

| Behavior | Released/base host | After the separate core PR |
| --- | --- | --- |
| Generate, attach, remove, parse, retry and recover inline images | Available | Available |
| Durable terminal receipts and ownership checks | Available | Available |
| Progress fairness, cancellation and reduced preview traffic | Available | Available |
| Finishing despite failed optional history | Available | Available |
| Source comparison before a message write | Fresh extension-side read/check | Atomic host check/write |
| Metadata update | Native merge if advertised; otherwise merge fresh metadata | Same independent capability guard |
| Native exclusion of code/comment/reasoning examples before stripping | Host behavior unchanged; extension checks available full source | Fixed by core PR |
| Native delivery identity for identical packets on different swipes | Host behavior unchanged; extension retains source/event ownership checks | Fixed by core PR |

There is no blanket PR capability requirement, disabled inline-generation mode,
upgrade prompt or new user setting. The host descriptor/capabilities may be
absent. Only supported optional patch fields are sent. A newer capable host
activates atomic writes automatically without changing preferences or data.

The older-host path re-reads immediately before mutation and rejects if source
changed since replacement was calculated. It preserves the selected swipe and
uses the latest metadata bag when the host has no native metadata-merge API.
It cannot make that check atomic across IPC; concurrent edits in the final
read-to-write interval remain the specific improvement supplied by the PR.
It does not retry/re-render just because the atomic capability is absent.

## Fixtures and verification

Integration fixtures now default to `STUDIO_TAG_HOST_MODE=base` rather than
pretending an unmerged API exists. Their mock hosts reject unsupported optional
fields before applying any mutation.

```powershell
npm run typecheck
npm run build
npm test
npm run test:tag-compat
```

PASS: full default contract suite; typecheck/build; independent unit checks of
all four combinations of conditional-source and metadata-merge capabilities.
The compatibility matrix runs backend contracts, ownership/restart/fairness and
replay integration against three host profiles (nine passing runs):

- `base`: released staging metadata patches, no conditional source writes.
- `legacy`: neither optional capability, using the established mutation API.
- `pr`: both optional capabilities.

Coverage includes image generation, attachment/removal, parser requests,
background swipes, metadata retention, stale-source rejection, durable restart,
replays, finishing, preview coalescing and cancellation during buffered progress.
The fairness regression remains at chunk 16/256 for display and cancellation.

PASS: compiled extension + actual unpatched native interceptor/reconciler at
1440/390/320px; repeated with the separate PR's native implementation. Both
browser fixtures cover full-resolution PNG preview decoding (~5.5M characters),
stable anchors, ownership isolation, bounded cache and teardown. Use
`LUMIVERSE_SOURCE` to select either checkout; `CHROMIUM_PATH` selects Chrome.

NOT RUN: authenticated live chat/GPU generation, full ChatView reproduction of
the reported disappearing-message/raw-tag sequence, Firefox/WebKit and manual
mobile acceptance. The guarded compatibility paths do not claim the native PR
fixes on hosts that have not installed them.

## Delivery and rollback

The release ZIP is cumulative editable extension source with required compiled
`dist/backend.js` and `dist/frontend.js`, matching package/manifest versions,
tests, scripts, assets, docs and checksums. It excludes dependencies, personal
configuration, test output and the separately delivered swarm-tag core PR.
The core archive remains in the original checkout's artifacts/tag-lifecycle-delivery.

New base-only split changes: `src/backend.ts`; backend/ownership/replay fixture
profiles; new `tests/fixtures/tag-host-compatibility.mjs`,
`tests/tag-host-compatibility.mjs`, `scripts/check-tag-host-compatibility.mjs`;
browser-fixture defaults; version metadata, release docs and rebuilt bundles.

Keep a backup before overlaying an installed extension. To undo this split,
use the previous cumulative archive or the preserved original checkout. Do not
remove account job/terminal/removal receipts when reverting code, since they
prevent completed image requests being commissioned again.
