# Swarm tag lifecycle hardening

The extension changes and the Lumiverse core patch are separate deliverables.
The base update runs before the core PR merges. `chat-conditional-message-v1`
adds atomic source checks when present. Without it, the extension re-reads and
compares source immediately before the established write. Metadata merging is
capability-guarded independently. See [current compatibility](base-update-alpha208.md).

## Behavior

- Shared packet eligibility excludes fenced/inline code, HTML comments and
  hidden reasoning/code blocks in streaming and backend parser paths. The
  native core interceptor applies the same exclusions before stripping tags.
- Durable, user-scoped terminal receipts survive backend restarts. Restored
  evidence always passes a fresh saved-source/role/swipe check. A receipt write
  failure is reported while current-session canonical proof remains usable.
- Source writes use atomic host checks when available, otherwise a fresh
  extension-side source comparison. Conflicts re-read and rebuild. Metadata
  uses native patches when available or merges the latest bag before writing.
- The optional core patch adds swipe identity to native deliveries. Older rows use full native event
  data before a content-only fallback; ambiguous swipe state fails closed.
- Row events refresh matching jobs. Preview passes group candidate jobs and
  collect committed figures once, and unrelated body mutations do not rescan
  anchors. Identical preview payloads avoid repeated base64 validation.
- Waiting without terminal proof performs no repeated full-chat/store scans.
  Unchanged upserts skip writes. Admission/removal receipts remain durable;
  the account admission ledger is deliberately uncapped and still uses its
  existing JSON format. This does not introduce a storage migration or claim
  constant-time access to an arbitrarily large history.
- Measured generation snapshots let finalization/delivery continue despite
  failed optional history enrichment. Native MESSAGE_EDITED remains the chat
  content authority; reconciliation notifications omit duplicate prose.

## Verification

PASS: extension typecheck/build; backend/frontend contracts; inline lifecycle;
ownership and replay integration; protected-packet/retry work-budget regression.
The backend contract includes auto-finalize starting despite failed draft
history, stale attempt isolation, concurrent slots and swipe-safe completion.
The ownership integration recovers a saved bitmap after restart without replaying
a terminal event. With 500 retained jobs, an unrelated row triggers zero widget
refreshes and a matching edit triggers one.

PASS: compiled extension + patched native interceptor/reconciler in Chromium
at 1440/390/320px, including decoded full-resolution PNG previews (~5.5 million
characters), stable anchors, scope isolation, bounded cache and teardown.

Core PASS: 36 Bun tests across native interception, host mutations and worker/
process transport; backend tsc; frontend typecheck and targeted ESLint; diff check.
The browser smoke harness passes at the same three widths.

NOT RUN: authenticated full-app session, real GPU/provider generation, Windows
manual visual acceptance, Firefox/WebKit. Browser fixtures use synthetic data.

## Core base and smoke test

The patch was prepared from pristine staging commit
`2143c8abf02df8549eafb06a11ed65bae506c75e`, verified against the remote staging
ref without fetching or switching the live checkout. The live checkout remained
at `4f3693227bb6bd711316fa5c749fad0af8f35568` with its preexisting generated
frontend output changes preserved.

Worktree: `C:\Users\eisen\Documents\Ai Tools\LumiTest\swarm-tag-core`.
Its dependency directories are junctions to already installed live dependencies;
no dependencies were installed or modified. From that worktree:

```powershell
node scripts/e2e-diagnostics/check-message-tag-lifecycle.mjs --serve
```

Open the printed loopback URL. The fixture bundles the worktree's real native
interceptor and HTML reconciler with synthetic artwork. It needs no login,
database, account configuration or GPU. See its diagnostic README for controls.
This makes the patch reviewable without replacing the live frontend build.

The core source ZIP contains modified/new files only, at original relative
paths, including the smoke fixture and API docs. The additive SDK contract must
be published upstream in lumiverse-spindle-types; the local compatibility type
is documented for removal when that happens.

## Intended extension files

`src/backend.ts`, `src/inline/controller.ts`, new `src/inline/packets.ts`, the
three compilation lists (`scripts/build.mjs`, `scripts/check-types.mjs`,
`scripts/frontend-sources.mjs`), backend/lifecycle/ownership/replay tests, new
`tests/tag-lifecycle-hardening.mjs`, and this report. Runtime bundles were rebuilt.
Existing Academy and other cumulative user changes are retained.

## Rollback

No commit, push, branch switch or live-core installation was performed. The
core worktree is independent: stop the smoke process and leave the live checkout
as it is. Review/transfer only the listed patch files when ready; do not copy
worktree dependency junctions, logs, databases or generated frontend output.

The extension's pre-hardening touched-file snapshots remain in the local ignored
`artifacts/tag-lifecycle-baseline/` directory. Compare those snapshots before any
manual rollback; do not reset the extension checkout, which contains prior work.
Keep terminal and admission receipts if reverting code, so saved job identity
is not accidentally treated as a new generation.

## Additional base-version symptom (user report)

On receipt of an image request, the newest assistant message stays hidden,
previous expressions revert to raw tags, new expression tags remain raw, a
Studio interceptor timeout badge appears, and expressions return when the image
finishes mounting. This was observed on base Studio, before these changes.

The small smoke fixture does not exercise full ChatView preprocessing/reveal
or prove this symptom fixed. Added regressions verify that the actual extension
expression processor remains synchronous and projects existing/new expression
packets while image finalization is deliberately stalled. Native worker and
process transport tests also verify display replies arrive before a deliberately
unanswered image-generation request completes. These pass, narrowing the issue
away from simple image-await head-of-line blocking. The reported whole-view
invalidation/reveal sequence still needs full ChatView reproduction; its cause
and resolution are not claimed by these tests.

## Extension-side progress fairness patch

A buffered provider stream reproduced an extension event-loop starvation case:
with immediately available progress chunks, each iterator await resumed in the
microtask queue. A timer representing queued display work could not run until
all 256 chunks drained. The synchronous expression projector itself was fine.

The extension now gives the event loop a turn before another stream read after
16 events or 8ms of processing. The timer wait observes cancellation. A terminal
result already received is handled immediately, before any further yield, so
this scheduling change does not defer or discard a saved bitmap.

Repeated progress states are coalesced. Distinct numeric progress and phase
changes continue to arrive, while duplicate preview data is omitted. Changing
previews are limited to one transfer per 80ms; the first preview arrives
immediately. This affects intermediate preview transport only. Final image
URLs, dimensions and full-resolution saved results are unchanged.

PASS before/after regression: queued expression display ran after chunk 256
before the patch and at chunk 16 after it. Cancellation ran at chunk 16, left
the original source intact and did not attach a cancelled unsaved result.
A 256-event duplicate burst forwarded all 128 distinct numeric states and the
repeated preview bitmap only once. Backend, replay, inline lifecycle and
frontend contracts pass, as do typecheck/build and the full-quality browser
fixture at 1440/390/320px.

This delta changes only extension backend progress delivery and tests; it adds
no core API dependency or core PR changes. The earlier blanket capability requirement is superseded by alpha.20.8.
The base API remains usable with a fresh source check; full atomicity becomes
available automatically after the optional core patch.

The exact full ChatView blanking/raw-tag/timeout sequence still requires live
acceptance. The regression proves this specific extension scheduling defect
and its fix, not that every possible cause of that sequence is eliminated.
Pre-fairness snapshots are in ignored artifacts/display-fairness-baseline/;
restore only after comparing later edits, without resetting prior user work.
