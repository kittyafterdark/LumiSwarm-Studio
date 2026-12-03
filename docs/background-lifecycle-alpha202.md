# Alpha.20.2: Background review, stop and removal lifecycle

Baseline: alpha.20.1 cumulative source. No upstream host changes, permissions or provider protocol additions. Existing Cast hydration and Academy features retained.

## What changed

- Manual Background Workshop scene and location-variant jobs now expose Stop while queued or running. Exact account/job/run identity prevents stale Stop and late provider callbacks from altering a replacement attempt. Abort before queued work starts; propagate the existing provider AbortSignal for active work. If a provider or legacy generation path cannot interrupt compute, it may finish; its discarded attempt cannot become a review candidate. Any already saved output remains in Outputs. Automatic narrative background jobs are unchanged.
- Veto uses compact `review_cast_background` results and no Cast save queue or library read. The original generated artwork remains in Outputs, unregistered as a scene/variant. Legacy request/result shape remains supported. The form retains generation settings for another attempt.
- Stop and Veto can acknowledge an exact request through either its correlated terminal job event or direct RPC result. Stale events cannot clear a newer run. If both replies disappear, the operation may remain uncertain; no unconditional success is reported.
- Removing a canonical scene or atmosphere variant uses `remove_cast_background` with the saved scene snapshot and exact condition, rather than sending an entire client library as the removal operation. Existing unsaved edits are persisted first if necessary. Account-scoped locking and snapshot comparison prevent overwriting concurrent changes; an already absent reference is idempotent. Removing the default scene clears the default. Original artwork and Output Library references are retained. The backend still reads and writes the authoritative Cast library and returns its updated snapshot.
- A correlated library-change event or direct response can acknowledge removal. If storage errors after committing, the backend checks saved state. If the frontend's direct acknowledgement times out, it reloads authoritative state and checks whether the exact reference was removed. Other failures remain visible, rather than reporting unverified success.
- Distinguish generic operation timeouts from Cast-save timeouts. Acceptance retains existing optimization/ownership checks and gets a 120-second response budget instead of 20 seconds. This is a timeout allowance, not an optimization of acceptance time.

The user's reported message, `Lumiverse did not respond. Your edits are still here; retry saving.`, comes from the old generic Cast RPC timeout. The inefficient paths and simulated lost-acknowledgement cases are established in source/tests; the exact live failing request has not been captured. Physical image deletion in Output Library, persistent background-job recovery across restart, and automatic narrator-job cancellation are outside this batch.

## Verification

Executed: `node scripts/build.mjs`; `node tests/backend-contract.mjs`; all three widths (1440, 390, 320) in `python tests/cast-background-generation-browser.py`; `python tests/cast-worlds-browser.py`; default 57-command contract sweep (51 pass, six blocked by absent jsdom, no other failures). The mocked contracts verify compact Veto without storage, correlated events, queued/running Stop, stale-run and account isolation, late provider suppression, same-key restart, scoped scene and variant removal, idempotence, preserved outputs, and storage error after commitment. Compiled Chromium checks event-only and reply-only acknowledgement, replacement-run protection, retained draft settings, and no full client-library save for clean removal.

Strict frontend/backend TypeScript checks attempted using available TypeScript 5.8.3 were blocked by unavailable pinned `lumiverse-spindle-types` declarations. No live Lumiverse or GPU run; full Academy browser matrix not rerun. Mock results establish lifecycle behavior, not live provider cancellation speed or storage latency.

## Live smoke test

1. Open Cast > Backgrounds > Generate. Start one manual scene render, queue another, then Stop the queued render and the active render. Observe immediate dismissal/terminal state once acknowledged, and no late candidate from the old run. Check provider activity separately; it may not interrupt immediately.
2. Restart the same scene key. Let it enter review, Veto, verify the workshop retains its settings and the original output remains available in Outputs. Repeat for a location variant.
3. Remove a saved atmosphere variant; verify the canonical location and other variants survive. Remove a default scene; verify default clears, other Cast members/scenes survive, and artwork remains in Outputs.
4. Repeat while another generation runs or with a large Cast library. If a timeout recurs, capture exact action, elapsed time, Studio diagnostic events/console and matching Lumiverse worker logs. Distinguish a successful mutation with missing reply from a failed mutation; do not delete the original artwork to reproduce this issue.

The remaining upstream display-preprocessing investigation is in `docs/cast-display-lifecycle-handoff.md`.
