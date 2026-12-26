# Studio release announcements

Studio 2.1.0 uses `src/updates/notice.ts` for curated announcements. The semantic `revision` controls first-entry display independently of package/spindle versions. Hotfixes leave the revision unchanged. For a new announcement, edit the content and bump the revision; rebuild both bundles. `enabled: false` disables automatic display while keeping manual release notes available, and is the quickest rollback for announcement display.

Acknowledgement uses Spindle account-scoped user storage in `studio-update-notice-v1.json`, under `lastSeenUpdateNotice`. Only the authenticated caller's account is read or written. Reads and writes are serialized per account; stale revisions are rejected. Workshop has independent announcements and is untouched.

The notice opens on Studio workspace entry, never on extension startup. Close and Escape dismiss for the current extension session; Got it dismisses immediately and saves in the background. Failed reads do not obstruct Studio. Failed saves leave the manual entry available with retry feedback; they never trap the user in a dialog. The sparkle beside Output Library and Settings reopen the notes. Optional valid Academy lesson IDs produce Learn with Gabi actions when the host supports Academy.

Native dialog semantics, application appearance variables, reduced motion, scrollable content, and a visible footer support small screens. Requests require the public frontend UUID helper and use bounded timeouts. Teardown/logout cancels pending requests and removes listeners. Academy's isolated practice account reports the current revision as already seen so teaching surfaces are not interrupted.

Run `npm run typecheck`, `npm run build`, `npm test`, and `npm run test:updates`. Browser smoke tests use synthetic data and the compiled production controllers at 1440, 768, 640, 390 and 320px, including scaled touch layouts, 568×320 landscape and simulated keyboard clearance; set `CHROMIUM_PATH` if needed. Screenshots are written to `test-results/update-notice-*.png`. This does not claim a live installed-host or cross-browser test.

Changed announcement sources: `src/updates/{notice,backend,controller,styles}.ts`; integration: `src/{backend,frontend}.ts`, `src/host/setup.ts`, `src/studio/{controller,styles}.ts`, build/typecheck source lists and the Academy host fixture. Package metadata, README/changelog, compiled bundles, checksums and update-notice tests accompany the source. Existing cumulative extension work stays in the checkout; no archive or upstream patch is required.
