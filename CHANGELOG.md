# Changelog

All notable changes to the Personas extension are documented in this file.

## [1.8.1](https://github.com/SamErde/Personas/compare/v1.8.0...v1.8.1) (2026-12-21)


### Bug Fixes

* keep Git Configuration watching the current repository after read failures ([#228](https://github.com/SamErde/Personas/issues/228)) ([832caf0](https://github.com/SamErde/Personas/commit/832caf0e6d035f8da7840bb8efb454f24d650faa)), closes [#226](https://github.com/SamErde/Personas/issues/226)
* keep named PowerShell retries available with registry fallback ([#234](https://github.com/SamErde/Personas/issues/234)) ([219c65d](https://github.com/SamErde/Personas/commit/219c65d7a497051516b368016bc65dd0905b0455)), closes [#231](https://github.com/SamErde/Personas/issues/231)
* recheck Matrix eligibility and keep changes pending through refreshes ([#224](https://github.com/SamErde/Personas/issues/224)) ([60c3da7](https://github.com/SamErde/Personas/commit/60c3da73b7bc22d7bcfec5f17ca148ee09a7c10c)), closes [#221](https://github.com/SamErde/Personas/issues/221)
* recheck orphan folders after confirmation and share registry reads ([#222](https://github.com/SamErde/Personas/issues/222)) ([96c8a30](https://github.com/SamErde/Personas/commit/96c8a30911e07f9eba23bed247f584429463287f)), closes [#220](https://github.com/SamErde/Personas/issues/220)
* recheck profiles inheriting Default after removal confirmation ([#232](https://github.com/SamErde/Personas/issues/232)) ([b0c35c2](https://github.com/SamErde/Personas/commit/b0c35c2be8f2ba61c22714c74e1aacc3ff9f1c3e)), closes [#229](https://github.com/SamErde/Personas/issues/229)
* verify cached PowerShell paths when runtime discovery is enabled ([#227](https://github.com/SamErde/Personas/issues/227)) ([b163721](https://github.com/SamErde/Personas/commit/b163721a800b2382860552c5e286879230fdc13a)), closes [#225](https://github.com/SamErde/Personas/issues/225)
* watch the shared Git config in linked worktrees ([#233](https://github.com/SamErde/Personas/issues/233)) ([3c7de31](https://github.com/SamErde/Personas/commit/3c7de3134d1c1ac6f45aa5b64d1263c3e4eb1488)), closes [#230](https://github.com/SamErde/Personas/issues/230)

## [1.8.0](https://github.com/SamErde/Personas/compare/v1.7.0...v1.8.0) (2026-12-11)


### Features

* warn when Git identity is overridden ([#212](https://github.com/SamErde/Personas/issues/212)) ([a39d904](https://github.com/SamErde/Personas/commit/a39d9042f8945eea7841809d063a22bad588b6ea))

## [1.7.0](https://github.com/SamErde/Personas/compare/v1.6.0...v1.7.0) (2026-12-08)


### Features

* add experimental apply-to-all-profiles action ([#188](https://github.com/SamErde/Personas/issues/188)) ([a914f88](https://github.com/SamErde/Personas/commit/a914f88bd17c1c0b49daeefe9833245cabf7f391))
* discover standard PowerShell Preview installations ([#201](https://github.com/SamErde/Personas/issues/201)) ([965eb16](https://github.com/SamErde/Personas/commit/965eb16c26ae6f6d15fd3c7a72ab387b7407ff49))
* support read-only PowerShell Profiles in WSL 2 ([c09ce5d](https://github.com/SamErde/Personas/commit/c09ce5da68a1b39441626d2f767da487a49bacc5))


### Bug Fixes

* hide bulk removal when no direct profile targets remain ([#199](https://github.com/SamErde/Personas/issues/199)) ([5d8604a](https://github.com/SamErde/Personas/commit/5d8604af8ba5443571047fb2b901c268141f79c2))

## [1.6.0](https://github.com/SamErde/Personas/compare/v1.5.0...v1.6.0) (2026-11-27)


### Features

* **extension-matrix:** localize workspace-local extension display names ([fc43d26](https://github.com/SamErde/Personas/commit/fc43d26512ed403c557c8649b9a0a8f533e80338))
* **extension-matrix:** resolve localized installed extension display names ([a6926e7](https://github.com/SamErde/Personas/commit/a6926e7df9596e976ca8136129f147d9295d5bdd))
* **powershell:** resolve profile paths asynchronously ([b659167](https://github.com/SamErde/Personas/commit/b659167d0f3a6bfddc95bb8acacaace0e79b2e8b))

## [1.5.0](https://github.com/SamErde/Personas/compare/v1.4.0...v1.5.0) (2026-11-26)


### Features

* add a read-only Git Configuration view to Home ([#156](https://github.com/SamErde/Personas/issues/156)) ([03f5b72](https://github.com/SamErde/Personas/commit/03f5b723d3293bf0e8c2dbafe9bb3e5f25dc7835))
* add Home settings and turn PowerShell runtime discovery off by default ([ba3e757](https://github.com/SamErde/Personas/commit/ba3e7574041b18a4fec85ae0e4b17a7c2296d2ff))
* size Home views, add a settings gear, show PowerShell help in a dialog ([#160](https://github.com/SamErde/Personas/issues/160)) ([#161](https://github.com/SamErde/Personas/issues/161)) ([337c7c0](https://github.com/SamErde/Personas/commit/337c7c0e95ea48811e52c910747de47ae1a8fc6b))
* split Home into VS Code Profiles and PowerShell Profiles views ([#155](https://github.com/SamErde/Personas/issues/155)) ([6bd7660](https://github.com/SamErde/Personas/commit/6bd76607d1c3c81b278a280f742357d50bbdda09))


### Bug Fixes

* load each Home section once per show and repaint from last known state ([#153](https://github.com/SamErde/Personas/issues/153)) ([e5292da](https://github.com/SamErde/Personas/commit/e5292da700a55c1aed75bac62a52e04bfe599b53))

## [1.4.0](https://github.com/SamErde/Personas/compare/v1.3.0...v1.4.0) (2026-11-21)


### Features

* accessible Extension Matrix cells with distinct states ([#131](https://github.com/SamErde/Personas/issues/131)) ([fcd68f4](https://github.com/SamErde/Personas/commit/fcd68f4c0d38c94b078cf53a8542cf3592664810))
* add categories and install sources to extension records ([#130](https://github.com/SamErde/Personas/issues/130)) ([f89ea31](https://github.com/SamErde/Personas/commit/f89ea316e96e631399b20f68f8c84ca209178f4a))
* category, publisher, and source filters for the Extension Matrix ([#137](https://github.com/SamErde/Personas/issues/137)) ([4deccd3](https://github.com/SamErde/Personas/commit/4deccd36d43290ebbbfecb3ba1f4a21b25cca75c))
* Extension Matrix filter model, publisher search, and session view state ([#135](https://github.com/SamErde/Personas/issues/135)) ([5b8812c](https://github.com/SamErde/Personas/commit/5b8812cfe845ee1a38df3dd816468c332da64f2e))
* group the Extension Matrix by name or publisher ([#138](https://github.com/SamErde/Personas/issues/138)) ([278080b](https://github.com/SamErde/Personas/commit/278080b82c5d35d6fcd91fb6822abba9b003ca30))
* keep keyboard focus through Extension Matrix rebuilds ([#134](https://github.com/SamErde/Personas/issues/134)) ([2033a6b](https://github.com/SamErde/Personas/commit/2033a6b0cab726ea85086bb08a230e65a09d6410))
* one control style for the Extension Matrix toolbar, with a Legend disclosure ([#147](https://github.com/SamErde/Personas/issues/147)) ([4204d95](https://github.com/SamErde/Personas/commit/4204d954045c471025e42a176c2c7f9e45834bbd))
* shared profile order and Home's VS Code Profiles section ([#132](https://github.com/SamErde/Personas/issues/132)) ([ec1fb02](https://github.com/SamErde/Personas/commit/ec1fb022ccfd4f00713b5ed13b9c60756d1146e6))


### Bug Fixes

* give scrolling filter counts room and shorten the matrix filter placeholder ([#145](https://github.com/SamErde/Personas/issues/145)) ([1dcf730](https://github.com/SamErde/Personas/commit/1dcf730ddf45dfecb0e89b5e2c19456484a1cd41))
* reconcile PowerShell profile state when a watcher event is dropped ([#139](https://github.com/SamErde/Personas/issues/139)) ([bad70fa](https://github.com/SamErde/Personas/commit/bad70fab2a80b4dc8a121621484fe65ab3910ee8))

## [1.3.0](https://github.com/SamErde/Personas/compare/v1.2.0...v1.3.0) (2026-11-15)


### Features

* manage PowerShell profiles from Personas Home ([#116](https://github.com/SamErde/Personas/issues/116)) ([75e58aa](https://github.com/SamErde/Personas/commit/75e58aa449bf1af85d89cdf1b99a5709e516f2f9))
* **matrix:** present the Agents window profile for what it is ([#110](https://github.com/SamErde/Personas/issues/110)) ([44e24b8](https://github.com/SamErde/Personas/commit/44e24b82736e9d4cc83994ab99c211ed54b63ac6))


### Bug Fixes

* outline buttons in high-contrast themes ([#118](https://github.com/SamErde/Personas/issues/118)) ([30db0de](https://github.com/SamErde/Personas/commit/30db0def88259d52f9271a8e706f97c898bccaa0))

## [1.2.0](https://github.com/SamErde/Personas/compare/v1.1.3...v1.2.0) (2026-10-23)


### Features

* **matrix:** hand off workspace enable/disable to the Extensions view ([#103](https://github.com/SamErde/Personas/issues/103)) ([9a1ee99](https://github.com/SamErde/Personas/commit/9a1ee9982cd135baed78b9e01a2a73b936f84695))
* **matrix:** highlight the row and column under the pointer or focus ([#100](https://github.com/SamErde/Personas/issues/100)) ([b50629d](https://github.com/SamErde/Personas/commit/b50629d4eb768aec20329907a461d599c75a9ac0))
* **matrix:** keep the extension-name column visible when scrolling sideways ([#106](https://github.com/SamErde/Personas/issues/106)) ([f1e68b9](https://github.com/SamErde/Personas/commit/f1e68b98b93d95b0579971c0687d5b9d60d201c2))


### Bug Fixes

* **matrix:** outline crosshair labels in high-contrast themes ([#104](https://github.com/SamErde/Personas/issues/104)) ([96eb416](https://github.com/SamErde/Personas/commit/96eb416bbe149c89585404ef7158292b4f261b16))

## [1.1.3](https://github.com/SamErde/Personas/compare/v1.1.2...v1.1.3) (2026-10-22)


### Bug Fixes

* **release:** publish with the locked vsce and keep sourcemaps out of the VSIX ([#93](https://github.com/SamErde/Personas/issues/93)) ([ff7e865](https://github.com/SamErde/Personas/commit/ff7e865d1b6ce7100056a1ac25d113227a6c554e))

## [1.1.2](https://github.com/SamErde/Personas/compare/v1.1.1...v1.1.2) (2026-10-22)


### Bug Fixes

* surface swallowed IO errors, remove dead code, merge duplicated helpers ([#88](https://github.com/SamErde/Personas/issues/88)) ([7903b37](https://github.com/SamErde/Personas/commit/7903b372ed701feff69caa3a89c9a5566926a823))

## [1.1.1](https://github.com/SamErde/Personas/compare/v1.1.0...v1.1.1) (2026-10-21)


### Bug Fixes

* shared CLI runner with timeout and injected platform ([#84](https://github.com/SamErde/Personas/issues/84)) ([2b18807](https://github.com/SamErde/Personas/commit/2b188072d36f79a95f84bae088c9acd3d80d8e10))

## [1.1.0](https://github.com/SamErde/Personas/compare/v1.0.1...v1.1.0) (2026-10-21)


### Features

* require VS Code 1.101 or later ([ac901bc](https://github.com/SamErde/Personas/commit/ac901bc604783f9b850658ac33efe3f2937c37cc)), closes [#81](https://github.com/SamErde/Personas/issues/81)


### Bug Fixes

* compare manifest file identity with exact bigint stats ([3d60b8c](https://github.com/SamErde/Personas/commit/3d60b8c4ae1fee526d2534367cc0ddc4f477aa16)), closes [#81](https://github.com/SamErde/Personas/issues/81)
* read workspace-local extensions on Windows under Node 22 hosts ([3dc5002](https://github.com/SamErde/Personas/commit/3dc5002bd3e404ed3727162b5a49f8af52e93360)), closes [#81](https://github.com/SamErde/Personas/issues/81)

## [1.0.1](https://github.com/SamErde/Personas/compare/v1.0.0...v1.0.1) (2026-10-11)


### Bug Fixes

* keep VS Code API types aligned with supported engine ([#58](https://github.com/SamErde/Personas/issues/58)) ([9299de8](https://github.com/SamErde/Personas/commit/9299de897814a8a8a4ac3d779f2d2b75d1c25902))

## [1.0.0] - 2026-08-11

Personas 1.0 is the first stable release. It adds current-workspace extension
visibility alongside the existing profile extension matrix and orphan-cleanup
tools. No configuration changes or migration steps are required.

### Added

- A read-only **Current workspace** card in the Primary Side Bar whenever a
  folder or workspace is open. The card shows the workspace name, associated
  VS Code profile when it can be determined, extension counts, and any
  limitations affecting the reported status.
- A visually separated **Current workspace** column in the Extension Matrix.
- Workspace extension statuses of **Enabled**, **Not enabled**,
  **Not installed in profile**, **Workspace-local**, and **Unknown**, based only
  on evidence available through supported VS Code APIs and documented files.
- Discovery of unpacked workspace-local extensions under
  `.vscode/extensions`, including extensions that are not installed in any
  VS Code profile.
- Read-only **Open** and explicit **Edit** actions for a saved local
  `.code-workspace` manifest.
- Automatic workspace-status refreshes when extensions, workspace folders,
  workspace trust, local extension manifests, or the saved workspace manifest
  change.
- A local build, packaging, isolated-sandbox testing, versioning, and release
  guide for contributors.

### Changed

- Workspace-local extension rows are clearly identified with `✓ W` and remain
  read-only for profile operations, preventing profile toggles or bulk actions
  from being applied to potentially unpublished local extensions.
- Workspace names are displayed without the redundant `(Workspace)` suffix.
- The Current workspace card has clearer visual separation from the profile
  list.
- Pending matrix operations now use the Personas Cell Sky cyan treatment for
  clearer and more consistent feedback.
- Workspace recommendations remain distinct from installation state;
  `.vscode/extensions.json` recommendations are not reported as installed or
  enabled extensions.

### Fixed

- Overlapping matrix and Primary Side Bar refreshes can no longer publish
  mismatched workspace and profile snapshots.
- Workspace-to-profile association matching now preserves POSIX path semantics
  while continuing to normalize Windows drive-letter and UNC paths correctly.
- Workspace-local extension discovery is bounded by entry count and manifest
  size, and safely handles missing files, malformed manifests, symbolic links,
  non-regular files, path escapes, and duplicate extension identities.
- Unavailable or contradictory workspace evidence now produces an explicit
  **Unknown** status instead of a guessed result.

[1.0.0]: https://github.com/SamErde/Personas/compare/v0.8.6...v1.0.0

## [0.8.6](https://github.com/SamErde/Personas/compare/v0.8.5...v0.8.6) (2026-07-06)


### Bug Fixes

* replace rectangle with circle in activity icon SVG ([f3ff194](https://github.com/SamErde/Personas/commit/f3ff194a620dcc1461fc8a78ca7f73c24cbbf26d))


### Miscellaneous Chores

* realign release-please to published 0.8.5 and trigger 0.8.6 ([e2a04fc](https://github.com/SamErde/Personas/commit/e2a04fc906dc10fea4cd9d9ee116271e1f8abee2))

## [0.8.5](https://github.com/SamErde/Personas/compare/v0.8.3...v0.8.5) (2026-07-06)


### Miscellaneous Chores

* rebrand extension from "Profile Extension Manager" to "Personas"; command, view, and configuration identifiers moved to the `personas.*` namespace ([e493519](https://github.com/SamErde/Personas/commit/e4935195bb70577bfb1d5b004506906251c9774b))

## [0.8.3](https://github.com/SamErde/Personas/compare/v0.8.2...v0.8.3) (2026-07-04)


### Miscellaneous Chores

* first Marketplace release ([8a48630](https://github.com/SamErde/Personas/commit/8a4863008bca44d6fa4a237646f4cf4b4f340562))

## [0.8.2](https://github.com/SamErde/Personas/compare/v0.8.1...v0.8.2) (2026-07-04)


### Bug Fixes

* refresh on silent no-op paths so local pending state always clears ([290fb58](https://github.com/SamErde/Personas/commit/290fb58d1b00c34d2a9320fa2b22180addc7ceed))
* **webview:** instant pending feedback and visible hover-card border ([b8569c5](https://github.com/SamErde/Personas/commit/b8569c52a9d3e492b2d4956468faa45555ab6059))

## [0.8.1](https://github.com/SamErde/Personas/compare/v0.8.0...v0.8.1) (2026-07-04)


### Bug Fixes

* verify message origin in welcome-view handler (code scanning alert 2) ([56e117a](https://github.com/SamErde/Personas/commit/56e117a603c8cda34c6f851c14a6b12e2b7683cd))

## [0.8.0](https://github.com/SamErde/Personas/compare/v0.7.1...v0.8.0) (2026-07-04)

Re-release of the 0.7.1 content with no code changes. A release-automation
fault (draft releases being invisible to release-please's boundary
detection) re-collected the full project history into this version's notes;
the generated entries duplicated earlier releases and were removed. See
the 0.7.0 and 0.6.0 sections below for the actual feature history.

## [0.7.1](https://github.com/SamErde/Personas/compare/v0.7.0...v0.7.1) (2026-07-04)


### Bug Fixes

* attach vsix to draft release before publishing (immutable releases) ([db1fb79](https://github.com/SamErde/Personas/commit/db1fb79b7f72edc57f21bfda04bee8e7a12f69aa))

## [0.7.0](https://github.com/SamErde/Personas/compare/v0.6.0...v0.7.0) (2026-07-04)


### Features

* core types and path resolution from runtime context ([c0fdd75](https://github.com/SamErde/Personas/commit/c0fdd75b9404aa88a21a15bb7e08fd40133b9796))
* defensive parsers for profile registry and extension manifests ([afe9170](https://github.com/SamErde/Personas/commit/afe9170226260c9df20b554586fd29dcbf6d6d8f))
* extension detail hover card and roomier sidebar profile rows ([2930173](https://github.com/SamErde/Personas/commit/29301735fdce4ccbbb1db0d82293cfbfa9a832e3))
* extension icons in matrix, themed welcome button, clearer labels ([85de57f](https://github.com/SamErde/Personas/commit/85de57f9bc5d2f438e84e4489f2fe9bebe5529ab))
* inventory composition and IO service ([a586935](https://github.com/SamErde/Personas/commit/a5869358826e321141ff0465f88cbc8aaa1e1bd9))
* live-refresh read-only profile documents ([05bcf07](https://github.com/SamErde/Personas/commit/05bcf07ee7ed09dd9479d7b165f357374987e11b))
* matrix panel host, service wiring, file watchers, guarded mutations ([b710e52](https://github.com/SamErde/Personas/commit/b710e52d2bf67aa05f3bc5dfca3f56ce0265cac5))
* matrix webview UI with filters, chips, and cleanup flow ([4d0770d](https://github.com/SamErde/Personas/commit/4d0770d5f50cc394627f4b5c1db87c56b25e0873))
* open the matrix automatically from the activity bar (configurable) ([12894de](https://github.com/SamErde/Personas/commit/12894dea898e2e372e942db89548563a37e173d4))
* orphan computation and trash-based cleanup service ([0609589](https://github.com/SamErde/Personas/commit/060958918fef37c5cd611d3b6736c196c750421f))
* per-row bulk install/remove across profiles and apply-to-all guide action ([b22e19f](https://github.com/SamErde/Personas/commit/b22e19f724e4236b509abdc4d1da1cf12854eeb1))
* profiles dashboard in the activity sidebar ([524c734](https://github.com/SamErde/Personas/commit/524c73426bfc1f5280164851bd8a5f2f575ea34d))
* rename to Profile Extension Manager, brand assets, CI, publishable README ([ad7e56b](https://github.com/SamErde/Personas/commit/ad7e56b4bca1cc8e120312bb9d472d1cc61bf0c0))
* serialized CLI mutation service with windows cmd-shim handling ([8d7c418](https://github.com/SamErde/Personas/commit/8d7c418b7b02fc81744ca04948a2b14216443fb7))


### Bug Fixes

* degrade safely on default-manifest and .obsolete parse failures ([5432926](https://github.com/SamErde/Personas/commit/54329260462ac1926c3cc2e2039391a27030d5d6))
* exclude app-scoped extensions from bulk actions; listener/style cleanup ([413729a](https://github.com/SamErde/Personas/commit/413729a3e0f638737c3cddf43d73adc77da2018b))
* icon path guard, stale page title, unsupported-state cleanup ([bbffe86](https://github.com/SamErde/Personas/commit/bbffe860d5fae4b5dfda6def4577378de006fd9f))
* improve README clarity and privacy statement ([119a1b1](https://github.com/SamErde/Personas/commit/119a1b1f77d297f88272e28ee170a26f6edd1eb9))
* keep hover card through keyboard-path refreshes, restore card focus ([28d3f78](https://github.com/SamErde/Personas/commit/28d3f78e3783b3d95335a295cf9e1a2205514dea))
* last-profile confirm with inherited profiles, cancel resync, watcher and stat resilience ([ba4d6c8](https://github.com/SamErde/Personas/commit/ba4d6c88fc603612c53938c91e5c0a8a299e07c2))
* persistent webview toolbar preserving filter focus, live orphan refresh, manual refresh ([7e703c0](https://github.com/SamErde/Personas/commit/7e703c017622ca3416c65b599ae0d201eaf01208))
* prepublish build, unreadable-vs-missing state files, dev-host guard, unsupported panel state ([2ffa6e5](https://github.com/SamErde/Personas/commit/2ffa6e5fc58fe1ea6f2fc9595df87129e350dde1))
* register file watchers with service construction, not matrix open ([47a0723](https://github.com/SamErde/Personas/commit/47a0723564f154b6a6490a2259d1489feda4ba2d))
* reject profile names with double quotes; document deleteFolders contract ([58093aa](https://github.com/SamErde/Personas/commit/58093aafddd36f67755f3c04ea85caed80248beb))
* suppress orphan reporting when profile registry is unreadable ([5c8f54d](https://github.com/SamErde/Personas/commit/5c8f54d607c687f64111c746ca8fe93eb7c18fae))
* validate extension-page opens, honest marketplace disclosure, card survives refresh ([8a42a4b](https://github.com/SamErde/Personas/commit/8a42a4bb6464c13b4707e71e308ea47165d224c8))

## 0.6.0 (2026-07-04)

### Added

- Extension × profile matrix view.
- Cross-profile install/uninstall via the VS Code CLI.
- `ALL` badge distinguishing extensions applied to all profiles via VS Code's native flag from those merely installed in every profile.
- Orphaned-extension cleanup (review + confirm, moves to Recycle Bin/Trash).
- No telemetry — this extension does not collect or transmit any data.
- Clicking the activity-bar icon now opens the Extension Matrix automatically; configurable via `profileExtensionManager.openMatrixOnActivityBarClick`.
- Per-row bulk actions in the extension matrix: install in every profile via the CLI, remove from every profile where it's directly installed, and a guided "Apply to all profiles…" shortcut that opens the Extensions view for VS Code's native toggle.
- UX polish: extension icons in the matrix (with a themed letter-tile fallback), a correctly-themed "Open Extension Matrix" button in dark themes, a clearer "Applied to all profiles" filter label, and a "Profile Extension Matrix" tab title.
- Profiles dashboard in the activity sidebar: per-profile extension counts ("N direct + M shared"), an orphaned-extensions summary with reclaimable size and a shortcut into the cleanup view, and parse-warning notices. Profile files open as live-updating read-only documents (with an explicit edit affordance for the raw file).
- Sidebar profile rows now wrap onto two lines — name (with a tooltip for long names) on the first, the "N direct + M shared" counts in dimmer text on the second — so long profile names no longer crowd the counts.
- Extension detail hover card in the matrix: hovering (or focusing) an extension's name shows its icon, publisher, description, version, and local install date, plus the row's bulk actions (install/remove/apply to all profiles), replacing the version text and always-hidden per-row action buttons. All data shown in the card is read from the offline extension manifests/package.json; the card's clickable name opens the extension's page via VS Code (which may contact the Marketplace per VS Code's own settings).
