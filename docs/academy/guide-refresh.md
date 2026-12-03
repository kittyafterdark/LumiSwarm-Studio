# Studio Academy guide refresh

## Scope and audit

Extension-owned changes only. The checkout already contained extensive user changes and an untracked Academy implementation; those were preserved. No Lumiverse core files, real chat content, renderer settings or installed extension preferences were modified by the implementation.

| Concern | Evidence and cause | Severity | Implemented change | Verification |
| --- | --- | --- | --- | --- |
| Blunt step navigation | `studio-tour.mjs` removed the guide before preparing the next view; intermediate panels were exposed | P2 | Snapshot crossfade between prepared real surfaces, eased guide entrances, navigation locked until transition finishes, reduced-motion path | Packaged opaque-frame browser fixtures |
| Settings guide too shallow | Eleven broad steps; several descriptions bundled multiple independent controls | P2 | Twenty focused steps covering General, storage, protocol, history, previews, cleanup, finishing, image counts, direction, theme, metadata and diagnostics | Every step traversed at desktop and mobile sizes |
| Tiny toggle spotlight / poor scrolling | Targets were checkbox inputs; `scrollIntoView(nearest)` operated on the input rather than its explanation | P1 | Promote targets to their owning labelled setting row; center the complete row in the scroll container before positioning the guide | Target geometry plus inspected Settings screenshots |
| Shortcuts unlike the frontend | Painted `.academy-menu-example` illustrations substituted for actual launcher, toolkit and Quick Create | P1 | Removed mock menu markup and obsolete CSS; use production launcher, floating toolbar, recipe panel, menus, expressions, layer menu and inspector | Real controls in isolated fixture; explicit occlusion check |
| Mobile shortcut occlusion | Production Studio portals its fullscreen root outside the modal | P1 | Practice-only visibility helper hides/restores both fixture modal and portaled Studio root; mobile Quick Create enabled only inside the fixture | Desktop, 390px and 320px shortcut traversal and screenshot inspection |
| First-load retry and save warnings | Read and save attempts expired at five seconds. The reported first-load failure did not reproduce during live inspection | P1 | Twelve-second deadline; neutral reconnect wording; confirm ambiguous saves by readback; retry a completion only after confirming the idempotent set-add is absent | Virtual-time slow startup/save, dropped acknowledgement, dropped request and teardown tests |
| Completion screen and course continuity | Generic completion message; repeated save renders replayed the entrance | P2 | Gabi celebration, concise recap, named next workshop and course route; avoid replaying entrance on save acknowledgement | Compiled-parent course, rejection/retry, readback, catalog-return and close fixture |
| Lessons too brief | Several workshops had only three steps | P2 | Added focused demonstrations to Visuals, Cast, Expressions, Backgrounds, Lore and Finalize | All sixteen packaged lessons traversed |
| Inconsistent Gabi cards | Studio and Theater had separate width/image rules | P2 | Shared guide-card size, mascot size, controls and motion rules; removed superseded Studio overrides | Desktop/mobile card bounds and screenshots |
| Cramped mounted workspace | Academy capped at 1100 by 860, with another padded fixture modal inside | P1 | Academy up to 1480 by 980; practice desktop workspace at 88% scale, guide card remains at normal scale | Styles and Settings screenshots; narrow layout bounds |

## Runtime contract

The real extension UI is compiled into the isolated practice documents. Practice controls still use ephemeral fixtures and cannot launch real renderer work or read live assets. Account progress remains in the backend account lock. A missing acknowledgement is reconciled by reading saved preferences; an absent completion can be repeated safely because completion adds one stable lesson key to a set. Confirmed state remains the source of truth.

The practice-player hook is injected only into packaged sandbox documents by `scripts/build-academy.mjs`; it is not exposed by the installed frontend bundle. The live core API and extension command contract are unchanged.

## Intended files

- `src/academy/controller.ts`, `src/academy/styles.ts`
- `docs/academy/studio-tour.mjs`, `studio-tour.css`, `tour.mjs`, `tour.css`
- `scripts/build-academy.mjs`
- `tests/academy-progress-contract.mjs`, `academy-refresh-browser.mjs`, `academy-navigation-browser.mjs`
- Updated existing `tests/academy-browser.py`, `academy-host-browser.py`
- `package.json`, generated `src/academy/payload.generated.ts`, required `dist/frontend.js`, `dist/backend.js`, and `SHA256SUMS.txt`
- This report. Screenshots and test logs are evidence artifacts, not runtime source.

## Reproduction

```powershell
npm run build
npm run typecheck
npm test
npm run test:academy:refresh
```

The Node browser fixtures use locally installed Chrome by default; set `ACADEMY_BROWSER` to another Playwright Chromium channel if necessary. `ACADEMY_WIDTHS`, `ACADEMY_REDUCED_MOTION=1`, and `ACADEMY_SCREENSHOTS` configure the real lesson fixture. The existing Python fixture command remains available, but Python Playwright was unavailable in this environment, so equivalent Node Playwright checks were added and used. Start browser fixtures from their routed HTTP origin: this machine's Chromium versions crash when attaching these opaque frames to an `about:blank` document.

## Limits and rollback

These browser tests use mocked Spindle transport and real compiled frontend controls; they do not prove live renderer, GPU, real-device touch, or installed-host account persistence. The old installed Settings lesson loaded successfully during a brief live check, without a retry banner; the reported intermittent failure is therefore mitigated and covered under delayed-response fixtures, not claimed reproduced or resolved on the live account. The new bundle was built locally; it was not installed or reloaded into the user's active chat.

For rollback, restore only the intended Academy files and their matching generated frontend/backend payloads from a known pre-change cumulative source backup. Do not reset this working tree: it contains substantial pre-existing changes. No commit, push, branch switch or core checkout mutation was performed.
## Verification results

- **PASS:** final build and unique fixture anchors; TypeScript checks; default contract suite.
- **PASS:** all 16 packaged lessons at 1440px, 390px and 320px in the broad sweep (48 lesson runs).
- **PASS:** follow-up Cast-menu traversal at all three widths after adding target reacquisition for hydrated DOM.
- **PASS:** compiled-parent course advance, completion recap, rejected-write retry, lost-ack readback, catalog return and close at all three widths.
- **PASS:** virtual-time progress protocol for 6.5-second startup/save latency, dropped acknowledgements, dropped requests, readback and teardown.
- **PASS:** reduced-motion navigation and Tab/Shift+Tab focus containment on narrow Settings, shortcuts and Theater fixtures.
- **PASS:** final crossfade, keyboard focus, visible targets, and Quick Create occlusion follow-up for Settings and shortcuts at 1440px, 390px and 320px.
- **NOT RUN:** original Python Playwright command (module unavailable); Node Playwright exercised the production documents and parent instead.
- **NOT RUN:** installing the rebuilt extension into the live account, GPU generation, and physical-device touch validation.

The final spotlight also observes structural changes and reacquires the active control after a production rerender. A temporarily absent control hides its spotlight instead of leaving a small ring at an obsolete coordinate.

## Evidence

Evidence is kept outside runtime source, under `artifacts/academy-refresh/`:

- `evidence-final/settings-8-1440.png`: complete labelled setting highlighted after scrolling.
- `evidence-final/settings-8-390.png` and `settings-8-320.png`: narrow Settings and Gabi card.
- `evidence-final/widgets-3-390.png`: actual mobile Quick Create recipe, with the portaled Studio shell hidden.
- `evidence-refresh/completion-1440.png`, `completion-390.png`, `completion-320.png`: completed lesson, saved progress, next lesson and course route.
- `evidence-refresh/styles-1-1440.png`: scaled desktop practice workspace.

Default-suite, build and typecheck logs are in `artifacts/academy-contracts.log`, `artifacts/academy-build.log`, and `artifacts/academy-typecheck.log`.

## Fullscreen and surfaces correction

The follow-up supersedes the earlier inset-workspace scaling approach:

- Academy fills the browser viewport. The practice Studio enters its native fullscreen layout, removing the second fixture modal from the visible workspace.
- Desktop practice uses one 88% zoom on the entire practice document, including dialogs and Gabi. Fullscreen viewport variables and spotlight coordinates account for that scale. This does not change the user's browser zoom preference or live Studio.
- Gabi's Studio overlay now has a Shadow DOM containing the shared guide stylesheet. Cast and Expression dialog heading selectors cannot change its fonts. Browser assertions require 15px system-ui headings at weight 650 across the checked surfaces.
- Each floating-tool step resets the native panel state. Entering the toolkit menu closes Quick Create and its recipe panel. The practice stage positions the toolbar, menu and guide separately; menu entrypoints are protected when placing Gabi.
- Superseded descendant styling was removed from the Studio tour stylesheet after moving card styling into the shadow root.

Additional intended source: `docs/academy/studio-data-fixture.mjs` (native fullscreen entry). Rebuilt frontend/backend practice payloads and checksums accompany these changes.

Follow-up verification: **PASS** build, TypeScript, default contracts, progress protocol, overview/menu/Styles traversals at 1100px and 390px, explicit heading-style checks across overview/menu/Settings, toolkit separation at 1100px/592px/390px, and the short 592×582 viewport from the reported collision. Screenshots were inspected for fullscreen bounds, Expression footer alignment and toolkit entrypoint visibility. These remain isolated mock-host checks; the installed extension was not reloaded in the user's chat.

Latest evidence: `artifacts/academy-fullscreen-final/overview-0-1100.png`, `artifacts/academy-fullscreen-dialogs/menus-3-1100.png`, `artifacts/academy-fullscreen-toolkit/widgets-4-1100.png`, and `artifacts/academy-short-toolkit/widgets-4-592.png`.
