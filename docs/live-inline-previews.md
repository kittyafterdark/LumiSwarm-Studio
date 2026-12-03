# Live inline illustration windows (.17.26)

## Install

Install the current complete Studio package on a host advertising `message-tag-display-slot-v1 >= 1`. The bundled public SDK types (0.6.84) declare the slot contract; no additional overlay is needed on hosts already exposing it. Older hosts fall back to silent generation. Back up the installed extension; do not replace user data.

Studio Settings → General → Automation → Live inline previews defaults to enabled when the host advertises `message-tag-display-slot-v1 >= 1`. The checkbox can be turned off; an existing row may need a fresh render to acquire a new slot after enabling. URL-only and manual approval remain unchanged.

## Installation identity

The host stamps anchors with `host.extensionInstallationId`, not necessarily the manifest identifier. Studio discovers only those anchors and accepts both native and backend progress for its exact active attempt. The .17.24 fix needs no additional host overlay. A delayed native DOM mount retains the existing window when ownership is proven. Starting with .17.26, committed inline jobs never mount an automatic recovery image widget, even without a visible anchor or on older hosts. Saved figures remain native; explicit failed-attachment and retry actions are unchanged.

## Lifecycle

1. The complete automatic `<swarm-image>` tag produces an inert display-only anchor during host rendering. The source message and interception delivery identity are unchanged.
2. The anchor reserves the requested aspect ratio. When the job reports resolved dimensions it may adjust once, including rounding to model-compatible sizes.
3. A scoped progress event paints the existing shadow-root image in place. The frame cache is ephemeral and bounded to six frames, 12 million encoded characters total, 12 million per frame. It is independent of the existing Studio/Locket caches. No frames are persisted or added to model context.
4. A full-image preview may arrive before Swarm batch completion on a supporting host. It remains provisional and ephemeral until the authoritative result is saved. The ready draft can replace a preview before the LLM ends, provided the live reservation is unambiguous. On a committed packet rewrite the neutral window may remain while ownership is confirmed. Ambiguous matches never paint another attempt's pixels.
5. The saved native figure replaces the temporary anchor after existing backend verification; the figure reserves the resolved draft ratio. Optional Finalize replaces its bitmap without reserving a second slot. Theater consumes only native saved art, not the provisional anchor.

Initial tag appearance, resolved-ratio correction, streaming text, virtualization, custom HTML layouts and host scroll behavior can still move the viewport. The feature does not accelerate Swarm or repair the underlying provider progress plateau. It displays only preview/result events that have actually reached Studio.

## Validation

From Studio source with Node 22+, Python Playwright and Chromium:

```sh
npm run build
LUMIVERSE_SOURCE=/path/to/patched/Lumiverse python tests/inline-preview-browser.py
python tests/inline-recovery-browser.py
```

The fixture uses the real compiled Studio, native tag interceptor and prose reconciliation algorithm with mock provider/chat events and host readiness. It checks concurrent independent frames, unchanged image identity/paragraph position during frame updates, saved draft before terminal, rewritten packets, native handoff/upscale geometry, virtualization remount and swipe isolation, opt-out and URL mode. It does not run the full React/Markdown host or a live GPU.

From the patched Lumiverse staging checkout, run the included native tests with the usual frontend test environment:

```sh
cd frontend
bun test --isolate src/lib/spindle/message-interceptors.test.ts src/components/chat/MessageContent.long-message.test.tsx
```

These full-host tests require the installed staging dependency tree; they were added but not executed in the packaging environment. Run the standard staging typecheck/build before live use.
