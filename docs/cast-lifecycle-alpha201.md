# Cast lifecycle audit #74 — alpha.20.1

## Baseline and scope

Studio 1.1.0-alpha.20.0 cumulative source; inspected Lumiverse staging revision `8ded2d575c0b1ffa2e5e3cc1c878061677e00e10`. This release is the extension-side increment only. It does not alter Lumiverse, public Spindle contracts, inline CG interception, generation/admission rules, background deletion or the image-generation lifecycle.

## Rendering changes

- No Cast hydration subscription to ordinary `GENERATION_TOKEN` or `STREAM_TOKEN_RECEIVED` events. Exact placeholder/cue mutations, committed message lifecycle events and library/preferences changes drive scheduling. Mutation observation still covers the document for virtualized/remounted rows, but invalidates cached marker projections only on relevant changes.
- A hydration plan reads loaded IDs, mounted rows and recent messages once. Mounted row marker lists and incoming/outgoing direction checkpoints are reused; unmounted canonical direction parsing is reused when source and incoming state match. Unknown history gaps retain the previous fail-closed behavior. The existing recent-message limit is unchanged.
- Revision-scoped indexes cover expression keys, ambiguous members, wardrobe slots and reverse asset mapping. Card/member preferences do not invalidate unrelated cards. Memoized identities retain the same persisted format. Queue work prefers visible rows, permits at most six operations per animation frame and checks a cooperative six-millisecond budget between operations. Planning, layout reads and one expensive operation can still exceed that budget. New invalidations supersede pending jobs; chat switches and teardown discard old work.
- Invalid or unavailable artwork leaves the exact native fallback quote readable; a reused marker-less span releases Studio's Shadow DOM styles and restores native slot projection. The display parser recovers nested and unsupported envelopes, suppresses empty cards and escaped pending fragments, and accepts the maximum UTF-8 encoding of its existing 16,000 UTF-16-unit body limit. It never captures surrounding narration or unowned dialogue. Code, comments and foreign payload regions remain protected. Only render projection changes; stored source and strict generation/admission parsing are unchanged.

## Remaining upstream boundary

Lumiverse `src/routes/chats.routes.ts` `/display-preprocess` still runs the backend render-processor chain; the `src/spindle/worker-runtime.ts` registration and `src/spindle/worker-host.ts` bridge expose the existing processor. `frontend/src/hooks/useDisplayRegex.ts` and `frontend/src/components/chat/MessageContent.tsx` handle its asynchronous result. The supplied host documentation (`developer-docs/docs/backend-api/message-content-processor.md`) explains that an applicable processor prevents the no-processor optimistic plain-text path. Studio's existing registration is still necessary to create placeholders before Markdown. If it is absent, late, times out or the request fails, raw tag visibility can persist. This release cannot guarantee raw-tag-free chat entry or remove all server/worker latency.

A separate upstream design should provide a scoped, synchronous, pure frontend display-projection contract or a proven equivalent, with correct ordering relative to macros, regexes, Markdown and other processors, registry readiness/cache invalidation, public types, capability advertisement, extension-side consumption, ownership and legacy behavior. Do not implement a post-render text-node recovery path or a global event/log feed. Verify real host rendering and scroll anchoring before removing the old processor. No host files were modified in this release.

## Validation and live smoke test

- `npm run build`
- `npm run test:cast`
- `node tests/backend-contract.mjs`
- `npm run test:cast:hydration` (requires Python Playwright and Chromium; `CHROMIUM_PATH` can override the executable)
- `python tests/cast-compact-atelier-browser.py`
- `npm test` and `npm run typecheck` after installing the pinned project dependencies.

The deterministic compiled Chromium fixture checks 96 mounted cards from one history read, a maximum of six mounts per frame, visible-row priority, sixty ordinary token updates with zero new history/DOM reads or renders, append of one expression, invalid payload and marker removal recovery, member preference isolation and a maximum-length Unicode quote at 1440, 390 and 320px. These are measured operation counts in a mocked public context, not live latency measurements. Existing readiness, Stage Direction/Theater, remount and compact Atelier browser fixtures exercise additional regression paths. The registered backend render processor is exercised in the backend contract; the browser fixture uses the same compiled shared projector rather than running a real host server.

Executed checks: build, backend and Cast contracts, compiled UUID safety scan, hydration-budget fixture at 1440/390/320, readiness and Stage Direction fixtures at 1440/390/320, remount, and compact Atelier at 1440/650/390/320. The 57-command contract sweep passed 51 commands; six DOM commands could not load the missing `jsdom` dependency. TypeScript 5.8.3 was available, but strict frontend/backend checks reported missing `lumiverse-spindle-types` declarations; full pinned typechecking remains unverified. Academy practice documents were regenerated by the normal build, but its full browser matrix and live Spindle sandbox were not rerun. No live host or GPU tests were executed.

On live staging, open an expression-heavy chat while another generation is active; scroll through old and newly mounted messages; swipe a preceding scene cue; edit a Cast packet; switch chats during hydration; check that ordinary dialogue stays responsive and images do not duplicate or attach to the wrong swipe. Compare raw-tag visibility on entry, first-visible-card latency, scroll position and CPU usage. Capture exact raw packet plus swipe, browser console and Lumiverse preprocessing request timings if a duplicate or raw tag remains. Do not export private chats or provider secrets unnecessarily.

## Pinned follow-up (not implemented)

Background Workshop candidate veto/cancellation/deletion: user reports no Stop path and deletion errors before eventually finishing slowly. Audit queue ownership, cancellation, review state, cleanup, error handling and retry separately after Cast rendering. Exact failing request/error remains to be captured.

Update: alpha.20.2 implements the background lifecycle follow-up; see [Background lifecycle](background-lifecycle-alpha202.md). The upstream display contract investigation remains separate; see [handoff](cast-display-lifecycle-handoff.md).
