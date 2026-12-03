# Alpha.20.0 Academy validation

Baseline: Alpha.19.13 Academy preparation v2 cumulative archive, SHA-256 `2f26a1c294e570e251c78f875428190a06f418c4754e52f3086cc1794df76e66`. No original baseline files removed. The preparation archive's runtime has been extended with the installed Academy.

## Reproduction

Use the repository's usual build and contract commands. Install Python Playwright and Chromium for browser tests (`CHROMIUM_PATH` overrides the executable path).

```sh
bun run build
bun run typecheck
bun run test
bun run test:academy:ui
```

The release verification used Node 22.16.0 and TypeScript 5.8.3 with the pinned Spindle 0.6.84 declarations, rather than the bundled Windows TypeScript 7 executable. `node scripts/build.mjs` and `npm test` ran in the verification environment. The typecheck used the existing script with a temporary compiler adapter dropping the TS7-only `--ignoreConfig` flag.

## Completed checks

- All 57 default contract commands, including compiled worker preference isolation, concurrent writes, request validation, rejection, and bounded document transfer.
- All twelve packaged lessons at 1440, 390 and 320px: correct step count, visible spotlight and bubble, viewport bounds, completion, and no browser errors. The expanded context-menu lesson was rechecked at all widths.
- Compiled parent integration at all three widths with an opaque-origin mock sandbox: no eager lesson transfer, malformed and interrupted chunk handling, isolation from the parent document, completion/replay, rejected preference rollback, logout during transfer, actual workspace Guide and Settings entry points. All browser network requests were blocked.
- Existing compiled browser regressions: startup, Library navigation and picker, large inventory, compact Cast, background generation and variants, shared Expression Finalize, Visuals, Visual Lore, Edit, Finalize and Story Theater. Style provenance also passed after correcting the mock renderer hydration flag; the uncorrected fixture timed out at the same assertion on the exact baseline. Two older source contract assertions were aligned with the intentional heading/style changes.
- The 5,001-image Library fixture took 16.6, 13.6 and 14.3 ms for median synchronous response processing and landing DOM construction at 1440, 390 and 320px. These are local fixture measurements, not live host timings.

## Live smoke test (not performed in this release environment)

1. Install the cumulative release and reload the extension on a host exposing the public Spindle sandbox frame API. Open the sidebar/launcher and choose Studio Academy. Verify the twelve lesson cards; no tutorial should open automatically.
2. Start Studio at a glance, advance through the workspaces, return to the catalog and open Hidden in plain sight. Verify the menus and illustrative slides, then close Academy. Verify that no actual generation, asset deletion, chat edit or Cast save occurred.
3. Open Styles, Visuals, Cast, Lore, Edit, Finalize and Library. Check Guide placement, particularly at narrow widths. Open Expression Studio and Background Workshop through Cast. Verify the contextual intro opens and closing it leaves the live workspace and any pending edits intact.
4. Open Story Theater in a populated chat. Use its Guide to start the café rehearsal. Step through the portrait change, go backward, complete the lesson and close Academy. Confirm the real Theater remains in its original state.
5. Dismiss contextual guides. Verify that the pills disappear, but Academy remains accessible from the launcher and Settings. Restore them and check that they return, including in newly mounted workspaces. Reload and verify completed lessons remain complete. If a second test account is available, confirm its preferences are independent.
6. Open and close ordinary Studio and Library without starting a lesson. Check that no `academy_document_chunk` request is made. Restart or disconnect during a tutorial load and verify the dialog can be closed and reopened.

If an issue occurs, capture the frontend console, host errors, affected lesson and step, viewport, and host/extension versions. For timing, distinguish ordinary Studio startup from first lesson preparation.

## Limits

No live Lumiverse sandbox or GPU validation was performed. Lessons are guided demonstrations, not hands-on production exercises. Some host-specific menus are illustrative read-only lists. Preference persistence was exercised against mock host/account boundaries. The original screenshots in the README remain labeled Alpha.19.13 demonstration captures. The installed Academy is optional and can be replayed; no compulsory onboarding was added. It is hidden on hosts without the sandbox-frame helper. No permission or dependency changes were needed. The worker carries two compressed practice documents (about 5.13 million encoded characters combined); normal startup makes a single small preference read, and only a started lesson requests document chunks. No live startup memory or wall-clock measurements are claimed.

## Alpha.20.5: launch and transport recovery

The supplied Lumiverse staging `frontend/src/ws/client.ts` implements `send()` as a no-op when its WebSocket is not open (or the active-tab signal is aborted). The Studio controller previously issued 27 sequential read requests per practice document and restarted the entire transfer if one reply was missing. This is a confirmed failure path, not proof of the exact live timeout's cause. A slow backend, dropped response, or disconnected frontend can produce the same symptom. No host changes are included in this release.

- Preference and document reads retry once after five seconds without a reply, using a new request ID; the second attempt has a twelve-second deadline. Only a validated, successfully unpacked document is cached. No partial or malformed document is reused. The two demo-only HTML documents occupy roughly 9.5 MB in UTF-8 combined, excluding browser string/iframe overhead. The cache lives for the frontend controller, clears on logout and teardown, and does not share lesson state or real account content. The first uncached transfer still uses sequential 96 KiB requests.
- A preference mutation is not automatically retried. If its acknowledgement times out, the controller reads the authoritative preferences and checks that the requested field/completion was saved. A still-unconfirmed write is surfaced, not silently marked successful. A pending initial preference read does not block practice, and completion remains visible while its save waits for the read to settle.
- The launch card and centered loading panel use Studio theme variables. A distinct progress label identifies transfer, retry, unpack and sandbox startup; Cancel aborts the attempt without changing completion. Every launch creates a fresh opaque-origin practice frame.

Reproduce with `bun run build` and `bun run test:academy:ui`. The parent browser fixture explicitly delays one chunk past its deadline, delivers its stale reply, tests zero additional requests when reusing a document, verifies a committed preference mutation with a lost acknowledgement, and exercises startup with a missing preference read and an exhausted document read. No real WebSocket or live provider is used by this fixture. The compiled backend preference isolation and bounds contract is unchanged.

For a live check: open Academy immediately after reloading Studio, start **Finish an expression set**, close or finish it, and open **Set the stage**. The second lesson should not fetch another copy of the Studio practice document. Try canceling a cold load, then restarting. If a timeout persists, record whether the screen reports practice download, sandbox startup, or saving guide progress, and the percentage/phase; include the Lumiverse backend console and whether the host WebSocket was reconnecting. Do not include account data or practice payloads in the report.

Release verification: compiled parent regression passed at 1440, 390 and 320px, including host button resets, theme overrides, cache reuse and logout during sandbox startup. The additional desktop startup-preference/exhausted-transfer case passed. The Expression Studio and Background Workshop practice walkthroughs passed at all three widths. All 51 runnable default contracts passed; six were blocked by missing `jsdom`. The pinned TypeScript executable is absent from this environment, so strict typechecking was not completed. Live Lumiverse integration has not been tested.

## Alpha.20.6: guided courses

Each catalog section launches its existing four lessons in order. The parent controller holds only the current route; advancement requires confirmed completion of the current lesson. No new backend operations or preference fields are introduced. Closing or skipping exits the course, retaining confirmed lesson progress. Each lesson mounts a fresh opaque-origin frame and reuses the existing validated document cache. The loading panel uses the existing Gabi investigation artwork, while the landing hero retains the thumbs-up artwork.

Run `bun run test:academy:ui` after building. To run only the new course scenarios, set `ACADEMY_COURSES_ONLY=1` and invoke `python tests/academy-host-browser.py`. The compiled course fixture passed at 1440, 390 and 320px: ordered traversal of Cast, Expressions, Backgrounds and Theater, cancellation and retry, exact loading mascot asset, single-frame isolation, rejected completion save and retry, Studio document cache reuse, Studio-to-Theater transition, final checkmarks, replay and skip. Backend contracts and bundle safety checks passed. The complete parent/lesson browser matrix and default regression suite were not rerun for this focused release. Strict typechecking was blocked by the absent local TypeScript installation. Live Lumiverse was not tested.


## Alpha.20.7: expanded curriculum and completion

The catalog contains sixteen stable lesson IDs, arranged in four courses. The previous twelve IDs and account-scoped completions are unchanged. The fourth course covers the sidebar/floating toolkit, Genesis, Settings, and Theater controls. The latter includes thirteen guided steps through the actual compiled Theater transport, quick panels and Full Theater Atelier. Host-only shortcuts are illustrated, not connected to a live host. Native image preset, Genesis activity, Stage Direction and diagnostics examples use mock data; no real provider jobs or account edits occur.

Completion sends its merge patch immediately instead of waiting for the initial preference read. The frontend cancels its obsolete read and ignores a late reply. The worker still uses an account-scoped storage lock and merges against authoritative preferences; it skips a redundant storage write. The first acknowledgement deadline is five seconds, followed by an authoritative read on timeout, not a second mutation. Users may leave the completion screen while saving. Unconfirmed progress is retriable from the catalog during the same session; persisted checkmarks remain authoritative. Course progression still awaits confirmation. This change does not remove backend storage latency or a server-side read already holding the lock.

The Finalize guide previously looked up the recipe by display name in the select option's value, although saved recipe values are indexes. It now uses the existing option label, waits for an enabled select, and reuses the opened workspace across adjacent slides. The production Finalize processing engine is unchanged.

Reproduce with `bun run build`, `bun run test:academy:ui`, and `bun run test`. The browser walkthrough checks that the actual saved recipe is selected and the source epoch stays unchanged across the three Finalize steps. Additional focused scenarios can run with `ACADEMY_PENDING_ONLY=1` or `ACADEMY_COURSES_ONLY=1 ACADEMY_NEW_COURSE=1` and `python tests/academy-host-browser.py` (set environment variables using your shell's syntax). The parent tests use an opaque-origin sandbox mock and block all network requests. Live Lumiverse latency and GPU execution remain unverified.

Verification: all 27 changed/new lesson-and-viewport combinations passed at 1440, 390 and 320px; all seven remaining lessons passed at desktop. Finalize source-epoch and recipe assertions passed at all three widths. The new fourth course passed the desktop end-to-end route, including rejected save recovery and the cross-document transition. The dedicated lost-response completion test passed: return before acknowledgement, initially unconfirmed checkmark, authoritative reconciliation, and exactly one write. All 51 runnable default contracts passed; six were blocked by missing jsdom. The compiled build and bundle safety audit passed. Strict typechecking was blocked by the missing pinned TypeScript dependency. No live Spindle sandbox or host storage timing was measured. Parent integration and the existing Bring a story to life course also passed at 1440, 390 and 320px. The initial high-concurrency browser sweep had timeout failures in the new course startup, mobile parent appearance reset and 390px overview; targeted lower-concurrency reruns passed. The test assertion timeout was increased to tolerate slow fixture loading; production sandbox deadlines were unchanged.
