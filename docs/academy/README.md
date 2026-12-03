# Studio Academy

Meet Gabi, your practice-stage guide. Mina and Katsuki have stopped for coffee; their transparent expression images, dialogue and scenery are independent assets. The café rehearsal demonstrates how the existing Story Theater turns Cast dialogue into a continuous scene.

![Gabi guides a café rehearsal in the real Theater interface](../readme/current/academy-desktop.webp)

## Open Academy in Studio

Open **Studio Academy** from the extension sidebar/launcher or Studio Settings. Choose **Studio at a glance** for the general overview, or **Hidden in plain sight** for contextual actions. A small Guide pill beside a specialized workspace heading opens its lesson introduction. Generate is left unchanged. Nested workshops and Story Theater have their own guide entry points.

The catalog and completion screen follow the host theme and Studio’s appearance overrides; the isolated practice frames retain their authored demo theme. Gabi’s small header portrait is bundled locally. The catalog groups lessons into Start exploring, Bring a story to life, In the workshop, and Behind the scenes. The progress meter reflects completed lessons, and each lesson can be replayed. The Visuals practice uses Lior’s fictional appearance prompt: `1boy, extremely long black hair, red eyes`.

Choose Start guided lesson to open the isolated demonstration. Back and Next move between steps; Finish opens a completion screen. You can return to the catalog or workspace while saving; the catalog only marks confirmed completions, and offers a retry for unconfirmed completions in the current session. Course advancement still requires confirmed progress. Back to all lessons restores the catalog and focuses the finished lesson. A contextual lesson returns to the originating workspace instead, with an optional catalog link. Skip does not complete a lesson; Escape can close the guide. Replay is always available. Dismiss contextual guides to hide the pills, and restore them from the Academy catalog or Settings. Dismissal does not disable Academy.

| Lesson | Focus |
| --- | --- |
| Studio at a glance | Ten-step orientation across creative surfaces |
| Hidden in plain sight | Eight steps on context menus, the toolkit and chat actions |
| Build a visual style | Styles, LoRA folders and stack import/export/apply, character-folder Styles and Looks |
| Give a character a visual identity | Character and persona visual profiles, native Lumiverse prompt presets |
| Meet the Cast | Albums, shared identities and wardrobes |
| Finish an expression set | Expression Studio and processing recipes |
| Set the stage | Background Workshop and location variants |
| Give your world a visual identity | Native visual lore |
| The restoration workshop | Edit, layers and repair |
| The finishing touches | Finalize recipes |
| Tidy your collection | Library folder types, character-folder recipes, usage filters |
| A little café rehearsal | Theater, dialogue and expression changes |
| Your creative shortcuts | Sidebar, floating toolkit, Quick Create and recovery |
| Let the Cast grow | Cast Genesis, design review, production and activity |
| Make Studio yours | Settings: connections, storage, parser, tags, Stage Direction, appearance, metadata and diagnostics |
| Direct the Theater | Playback, backlog, gallery, quick settings and full Theater Atelier |

These are guided demonstrations, not live production jobs. Most highlighted controls use real compiled UI; host-specific contextual actions appear as read-only miniature surfaces with a visible trigger, cursor and adjacent actions. They are illustrations, not live context menus. The practice documents use mock host/provider data inside a public Spindle sandbox frame. They do not receive actual account assets, credentials or chat history. No GPU is needed. Only completion and guide preferences are saved by the real extension. Hosts without the sandbox API do not expose the installed Academy. Except for Gabi’s catalog portrait, practice artwork is loaded only when a lesson starts. The first start of each practice-document kind uses sequential 96 KiB chunks. A missing read response is retried once with a new request ID; a valid, unpacked document is reused for subsequent lessons in the same frontend session. Cancel loading to abandon an in-flight attempt. Each lesson still gets a fresh isolated sandbox. A lost preference-write response triggers an authoritative read rather than replaying the mutation. The worker includes two compressed practice documents, so the bundle is larger even when Academy is closed.

## Standalone café rehearsal

The original documentation preview remains available without an installed extension. It uses the checked-in production Theater controller and Cast presentation template, with an isolated in-memory host fixture. Its tutorial state is ephemeral.

Open the self-contained HTML preview (when distributed alongside this source), or serve the repository locally:

```sh
python -m http.server 8765 --bind 127.0.0.1
```

Visit `http://127.0.0.1:8765/docs/academy/`. Start the guided lesson or explore the stage freely. Gabi highlights the initial neutral portrait, Mina’s dialogue, Katsuki’s expression change and navigation during narration. The same actor identity and café remain in place as portraits change. Back and Next move through the four steps; Skip or Escape returns control to Theater. You can revisit the lesson after closing the stage. No GPU is necessary.

The guide positions a narrow bubble and chibi portrait beside the highlighted control, adapting to the viewport instead of using a full-width footer. While the lesson is active, the stage is read-only. Afterward, the actual playback controls are available. Live composer, provider actions and saved-asset catalogs are not simulated in this lesson.

## Where to start in the installed extension

Choose the workflow that interests you instead of learning everything at once.

| Goal | Starting point |
| --- | --- |
| Make one picture | Configure a SwarmUI connection in Lumiverse, then open Studio → Generate. [Setup and permissions](../feature-reference.md#install) |
| Illustrate your conversation | Configure inline generation and the optional narrative protocol. [Inline preview guide](../live-inline-previews.md) |
| Build a reusable character | Create a Cast album and member; import or generate an expression set. [Expression Studio](../expression-workshop.md) · [Wardrobes](../cast-wardrobes.md) |
| Make a visual novel | Set up Cast dialogue, register a background, and open Story Theater. [Cast](../cast.md) · [Theater](../story-theater.md) |
| Change weather and time | Add location variants and enable the optional Stage Direction protocol. [Locations](../cast-background-generation.md) · [Stage Direction](../stage-direction.md) |
| Finish an expression pack | Save a recipe in Finalize, then select it under Expression Studio → Enhance. [Postproduction](../postproduction.md) |
| Repair cut-off artwork | Open Edit, extend the canvas and use layers, pen, clone stamp or outpaint. [Edit](../studio-edit.md) · [Restoration](../restoration-delivery.md) |
| Organize and optimize assets | Open Library → Expressions; use Cast's Optimize cast action for smaller delivery copies. [Asset usage and cleanup](../expression-asset-usage.md) |

## Reproduce the README captures

The screenshots in `../readme/current/` were captured in Chromium against the compiled Alpha.19.13 frontend. Studio screenshots reuse the existing UI fixture with demo data; the Theater lesson uses the real production components. All provider metadata, recipe settings and account records are mock values. No GPU output is simulated as a successful live generation. The three supplied older inline illustrations shown in the Library fixture are separate artwork, not scenery.

Install Python Playwright and Pillow, and have Chromium available. From the repository root:

```sh
python scripts/capture-academy.py
python scripts/capture-academy.py --preview Academy-preview.html
```

Set `CHROMIUM_PATH` to the local Chromium executable (the default is `/usr/bin/chromium`). `ACADEMY_CAPTURE=theater` or `ACADEMY_CAPTURE=studio` limits the captures to one group. The script inlines the production bundle and demo assets for environments that restrict local navigation; unexpected network requests are blocked. The HTML export is self-contained and can be opened directly without a server.

Verification: Theater lesson navigation, completion, skip, Escape, replay, keyboard isolation, target bounds and two-actor continuity and reversible portrait changes were exercised at 1440, 390 and 320px. Studio captures were exercised at 1440 and 390px. Live Lumiverse and GPU behavior were not tested. These historical captures predate the installed Academy. See [release validation](validation.md) for the current runtime checks.

## Fixture artwork

Mina, Katsuki, the café and all five chibi Gabi expressions were supplied by the project author. The demo uses WebP copies of these assets; the original uploads remain unchanged. The artwork features third-party characters; the repository's software license does not establish rights to those characters or artwork. Do not import the practice fixture into a real account. The floating spotlight design is inspired by the LumiBooks Primer; no LumiBooks source code or artwork is included.

## Development and validation

See [release validation](validation.md) for reproduction commands, host smoke tests and known limitations. Keep lessons on demand; add only demo assets and mocked host operations to the practice workspace. Do not route tutorial actions to live providers or account mutation APIs.

## Guided courses

Use **Take course** on any curriculum section to run its four workshops in order. The Academy header tracks the current lesson; each completion screen offers Next lesson once progress is saved. The last workshop shows a course summary and returns to the catalog. You can leave at any time; saved lesson checkmarks remain. Replaying a course starts at its first workshop, and the course position itself is not persisted. Each workshop still receives a fresh isolated frame; validated practice documents are reused for the controller lifetime. Canceling a download returns to the current workshop intro so you can retry without losing your course position.
