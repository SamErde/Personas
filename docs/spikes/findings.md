# Verified VS Code facts

This file records facts about VS Code's state files, CLI, and workbench that Personas depends on,
each with how it was verified. Code comments and ADRs cite it. Add a new fact as a dated section
with the VS Code version and method.

**Index**

- Profile registry, per-profile extension lists, the global manifest, application scope, the
  extension pool, `.obsolete`, and orphans: Spike A, Facts 1–7.
- `code --profile` scoping, the Agents window profile, unique profile names, and how `--profile`
  resolves a name: the later sections of Spike A.
- The private two-argument "Apply Extension to all Profiles" command, including the superseded
  one-argument conclusion: Spike B.
- Custom `--user-data-dir`/`--extensions-dir`, headless profile creation, and partial CLI flags:
  Spike C.
- Install sources in `metadata.source`: [Install sources](#install-sources).
- Opening Settings with a query: [Opening Settings](#opening-settings-from-an-extension).
- View sizing, title bar actions, the `...` menu, and webview clipping: [Home view layout](#home-view-layout-vs-code-main-8cfcc55-checked-2026-11-26).
- What VS Code removes by itself at startup (stale profile folders, extension versions no profile lists): [VS Code's startup cleanup](#vs-codes-startup-cleanup-vs-code-11010-and-11511-checked-2026-12-24).

**About the older sections.** Spikes A–C were written against the v1 implementation plan, now
removed. Their "Task N" references point to tasks in that plan
([permalink](https://github.com/SamErde/Personas/blob/7cfc5ac/docs/superpowers/plans/2026-07-03-visex-v1.md)). Evidence paths under
`.superpowers/` were never committed.

# Spike A — state-file semantics findings

**Machine:** Windows 11, VS Code Stable 1.127.0 (`4fe60c8b1cdac1c4c174f2fb180d0d758272d713`), running during the spike.
**Script:** `docs/spikes/probes/spike-formats.mjs` (read-only; run with no args to use platform defaults).
**Date:** 2026-07-03

## Step 1-2: `docs/spikes/probes/spike-formats.mjs` output vs. the plan's "Verified file-format facts"

Ran `node docs/spikes/probes/spike-formats.mjs` against the live `%APPDATA%\Code` and `~/.vscode/extensions`.

### Fact 1 — profile registry (`storage.json` -> `userDataProfiles`)

Confirmed. The `userDataProfiles` array in storage.json holds one entry per named profile; the default profile is absent from the list, exactly as documented. Trimmed real output:

```json
[
  {
    "location": "4328b3eb",
    "name": "Blog",
    "icon": "book",
    "useDefaultFlags": { "keybindings": true, "settings": true }
  },
  {
    "location": "builtin/agents",
    "name": "Agents",
    "useDefaultFlags": {
      "settings": true,
      "keybindings": true,
      "prompts": true,
      "mcp": true,
      "languageModels": true,
      "snippets": true,
      "tasks": true,
      "extensions": true
    }
  }
]
```

Also observed: `location` can be a bare hex id (`4328b3eb`) or a slash-containing path (`builtin/agents`), confirming the plan's note that location may contain `/`. `icon` is present on user-created profiles and absent on the built-in "Agents" profile.

How the profile list was checked: the five names printed by the script (Blog, Work, Maester, .NET Projects, Agents) were compared against the machine's Profiles UI list — exact match, no extras or missing entries.

### Fact 2 — `useDefaultFlags.extensions: true` = inherits default profile's extensions

Confirmed. Only "Agents" sets `useDefaultFlags.extensions: true`, and it has no `extensions.json` file under its profile folder (script reports `own=none`). The other four named profiles ("Blog", "Work", "Maester", ".NET Projects") omit `extensions` from `useDefaultFlags` (implicitly false) and each has its own `extensions.json`, including one with zero entries (".NET Projects", `own=0` — an empty-but-present array, distinct from "no file").

```text
profile "Blog" (4328b3eb) inheritsExtensions=false own=11
profile "Work" (7cdc4d19) inheritsExtensions=false own=11
profile "Maester" (6d1aeaf5) inheritsExtensions=false own=8
profile ".NET Projects" (3360ee34) inheritsExtensions=false own=0
profile "Agents" (builtin/agents) inheritsExtensions=true own=none
```

This confirms parsers must treat "own=0" (empty array, independent list) and "own=none" (no file, inherits) as distinct states, not collapse both to "no extensions."

### Fact 3 — per-profile `extensions.json` schema

Confirmed, with more metadata fields present in practice than the plan's minimal schema (harmless — extra fields, parser should ignore unknowns). Trimmed real entry from Blog's `extensions.json`:

```json
{
  "identifier": {
    "id": "ginfuru.vscode-jekyll-snippets",
    "uuid": "7891ba3a-fe11-4e55-bf8f-21479bed022c"
  },
  "version": "0.9.3",
  "location": {
    "$mid": 1,
    "path": "/c:/Users/SamErde/.vscode/extensions/ginfuru.vscode-jekyll-snippets-0.9.3",
    "scheme": "file"
  },
  "relativeLocation": "ginfuru.vscode-jekyll-snippets-0.9.3",
  "metadata": {
    "installedTimestamp": 1771712642827,
    "pinned": false,
    "source": "gallery",
    "isApplicationScoped": false
  }
}
```

`identifier.id`, `version`, `relativeLocation`, and `metadata.isApplicationScoped` (when present) all match the plan's fact. `identifier.uuid` and a larger `metadata` object (timestamps, publisher info, pre-release flags) are also present but not required by the plan's parser scope.

### Fact 4 — global manifest = default profile's list, and does not include profile-only extensions

Confirmed. `~/.vscode/extensions/extensions.json` had 42 entries vs. 66 folders on disk at the start of the spike (67 after the temporary hexeditor install, see Step 2). The delta is extensions installed only into named profiles (e.g. `ginfuru.vscode-jekyll-snippets`, seen in Blog's list above, does not appear in the global manifest).

### Fact 5 — `metadata.isApplicationScoped: true`

Confirmed. 21 entries in the global manifest carry `isApplicationScoped: true` (e.g. `esbenp.prettier-vscode`, `github.vscode-pull-request-github`, `anthropic.claude-code`). Sample entry:

```json
{
  "identifier": { "id": "johnpapa.vscode-peacock", "uuid": "5a7017bf-c571-4d77-b902-6e56b16f539a" },
  "version": "4.2.2",
  "relativeLocation": "johnpapa.vscode-peacock-4.2.2",
  "metadata": { "isApplicationScoped": true }
}
```

Cross-check: `code --profile "Blog" --list-extensions` returned exactly 32 distinct ids — the **exact, non-overlapping union** of Blog's 11 own `extensions.json` entries and the 21 application-scoped ids (verified programmatically: intersection of the two id sets is empty; 11 + 21 = 32). No dedup case exists in this data: an id appears in a profile's own list or in the app-scoped set, never both. This is consistent with app-scoped extensions being visible in every profile regardless of that profile's own `extensions.json`.

### Fact 6 — extension pool + `.obsolete`

Confirmed. All versions live as `<publisher.name>-<version>[-<platform>]` folders directly under `~/.vscode/extensions`. `.obsolete` is a flat JSON object mapping folder name to `true`, e.g.:

```json
{
  "analysis-services.tmdl-1.6.3": true,
  "ms-toolsai.jupyter-2025.9.1-win32-x64": true,
  "anthropic.claude-code-2.1.96-win32-x64": true
}
```

New observation (not previously documented): after the Step 2 uninstall (below), `ms-vscode.hexeditor-1.11.1` appeared as a new `.obsolete` entry, and the folder itself was still present on disk (67 folders, up from 66). This confirms `.obsolete` is VS Code's own deferred-deletion marker — `--uninstall-extension` marks a folder obsolete immediately but the physical folder is swept later (on next full GUI session's extension GC), not synchronously by the CLI. ([VS Code's startup cleanup](#vs-codes-startup-cleanup-vs-code-11010-and-11511-checked-2026-12-24) later observed the timing in a probe: deleted at the same window start or a later one.) Parsers/orphan logic (fact 7) should keep excluding `.obsolete`-marked folders from "orphan" regardless of whether they were marked by GUI or CLI action.

### Fact 7 — orphan definition

Not directly exercised this spike (orphan computation is Task 9's scope); nothing observed contradicts the orphan definition.

## Step 2: CLI profile-scoping check (`code --profile "Blog"`)

Ran the exact sequence against the real "Blog" profile:

```text
$ code --profile "Blog" --list-extensions
anthropic.claude-code
bierner.github-markdown-preview
... (32 entries total, no hexeditor)

$ code --profile "Blog" --install-extension ms-vscode.hexeditor
Installing extensions...
Installing extension 'ms-vscode.hexeditor'...
Extension 'ms-vscode.hexeditor' v1.11.1 was successfully installed.

$ code --profile "Blog" --list-extensions
... (33 entries, ms-vscode.hexeditor present)

$ code --list-extensions          # default profile
... (hexeditor NOT present, grep for "hexeditor" returned no match)

$ code --profile "Blog" --uninstall-extension ms-vscode.hexeditor
Uninstalling ms-vscode.hexeditor...
Extension 'ms-vscode.hexeditor' was successfully uninstalled!

$ code --profile "Blog" --list-extensions
... (32 entries, identical to the pre-install list, hexeditor gone)
```

Full raw output is captured in `.superpowers/sdd/task-2-report.md`.

Verdict: install/uninstall via `code --profile <name>` are scoped strictly to the named profile. Installing into "Blog" did not touch the default profile's `--list-extensions` output, and uninstalling from "Blog" left the default profile and every other profile untouched. Re-running `docs/spikes/probes/spike-formats.mjs` after the sequence showed Blog's own `extensions.json` count back at 11 (its pre-spike value) and the global manifest still at 42 entries — no leakage in either direction. MutationService (Task 8) can rely on `--profile` scoping without an extra guard for install/uninstall crossing profile boundaries.

The one side effect (folder + `.obsolete` entry lingering until VS Code's own GC) is normal CLI/product behavior, not something the spike introduced or needs to work around — it does not appear in any profile's `extensions.json` and is already covered by fact 7's "not-orphan while obsolete" rule.

## Deviations from the plan's "Verified file-format facts"

None of facts 1-7 were contradicted. Two refinements to record for later tasks:

- Fact 2 needs a third state, not just "inherits" vs. "has own list": an own `extensions.json` can be present but empty (`own=0`, seen on ".NET Projects"). Parsers (Task 6) must distinguish "own file, empty array" from "no file, inherits" from "own file, N entries."
- Fact 6 is extended: CLI-driven uninstalls, like GUI uninstalls, defer physical folder deletion and go through the same `.obsolete` marking — confirmed empirically rather than assumed.

No task adjustments are required as a result; both are refinements within the existing model, not breaking changes.

## macOS/Linux re-verification (issue #168, 2026-11-26)

Hosted probes against VS Code 1.148.0 now retain reproducible evidence for Linux x64 and macOS
ARM64. The detailed evidence record is
[issue-168-runtime.md](evidence/issue-168-runtime.md).

| Claim | Evidence class | Result |
| --- | --- | --- |
| Existing integration suite | Existing CI | Runs real VS Code on Ubuntu, Windows, and macOS, but supplies temporary `--user-data-dir` and `--extensions-dir` values and mutates only the Default profile. It does not prove platform defaults or Portable Mode. |
| Default user-data root, `storage.json`, and extensions root | New hosted runtime | Linux resolved `$HOME/.config/Code`; macOS resolved `$HOME/Library/Application Support/Code`; both used `User/globalStorage/storage.json` and `$HOME/.vscode/extensions` without path overrides. The extensions root also matches [official VS Code documentation](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_where-are-extensions-installed). |
| Named-profile isolation | New hosted runtime | A target and control profile were associated with separate disposable workspaces. Installing and uninstalling in the target changed only its CLI listing and manifest; a separate shared-fixture phase proved that uninstalling Target preserved Control's CLI entry, manifest entry, and physical folder. |
| Slash-containing profile location | Fixture plus live CLI/filesystem | `nested/profile-target` produced and used `User/profiles/nested/profile-target/extensions.json`; control profiles did not change. Automatic creation of slash-containing locations is not claimed. |
| `.obsolete` flat object | New hosted runtime plus exact-build source | On Linux x64 and macOS ARM64, CLI uninstall first left the folder present with no marker; the owned workbench then produced raw `{"personas-tests.personas-hello-fixture-0.0.1":true}` while the folder remained for deferred deletion. Exact-build source independently corroborates the boolean dictionary and serialization. |
| Extension folder grammar | Runtime plus exact-build source | Target-specific `linux-x64` and `darwin-arm64` VSIX files installed into the valid base form `publisher.name-version`. Exact-build `ExtensionKey` source proves the optional `-platform` suffix grammar. No hosted run observed the suffixed branch. |
| True Portable Mode | New hosted runtime | Linux used distribution-local `data/{user-data,extensions}`; macOS used sibling `code-portable-data/{user-data,extensions}`. Both launched the real workbench and completed CLI install/list/uninstall without directory overrides. These layouts match [official Portable Mode documentation](https://code.visualstudio.com/docs/setup/portable). |

Each probe used a fresh owned distribution and HOME, checked cleanup after terminating its process
group, and removed the owned root. Linux workbench launches used `--no-sandbox` because an
unprivileged hosted runner cannot make the extracted `chrome-sandbox` root-owned and mode 4755;
the CLI and filesystem assertions did not use that flag. Intel macOS remains unverified; the
hosted `macos-latest` runner was ARM64.

## The Agents window profile (VS Code 1.143.0, checked 2026-10-23)

The local registry stores it as `{ "location": "builtin/agents", "name": "Agents", "useDefaultFlags": { "settings", "keybindings", "prompts", "mcp", "languageModels", "snippets", "tasks", "extensions": all true } }`, so it uses Default's settings as well as its extensions. Across all profiles, only the keys `location`, `name`, `icon` and `useDefaultFlags` are stored. The internal `agents` id and `isInternal` flag exist only in memory, so the registry location is the only marker on disk. Personas recognises the profile by that exact location; a user profile named "Agents" stays ordinary.

Whether an extension runs in the Agents window is decided by `canExecuteOnSessionsWindow` in `src/vs/workbench/services/extensions/common/extensionManifestPropertiesService.ts` (VS Code revision `aacb2f715e638130e30998cc6abdbe5caf99c2be`). It checks these in order:

1. VS Code's `product.json` allow-list.
2. The per-extension user setting `extensions.supportAgentsWindow`.
3. The manifest's `capabilities.agentsWindow.supported`. This counts only for built-in extensions, or when `extensions.experimental.enableAgentsWindowCapability` is on.
4. Built-in extensions with no declaration qualify unless they contribute debuggers, views, view containers, or walkthroughs.
5. Any other extension with a `main` or `browser` entry point is excluded. One without them qualifies only if every contribution point it uses is in VS Code's permitted set (declarative points such as themes).

Because of steps 1–3, Personas can't reliably tell from a manifest whether an extension runs there, so it doesn't warn per extension. Personas has a `main` entry point and deliberately doesn't opt in, so by default it doesn't run in the Agents window. A user could still opt it in by ID with `extensions.supportAgentsWindow`; that isn't a supported way to use Personas.

## Profile names must be unique

Verified fact: VS Code's profile editor rejects creating a profile whose name duplicates an
existing profile's, with the error "A profile with the name X already exists" (X being the
requested name). Profiles created through the VS Code UI therefore have unique names within one
user-data directory.

## How `--profile <name>` resolves a name

**Machine:** Windows 11, VS Code 1.143.0 from `.vscode-test/`, against throwaway
`--user-data-dir`/`--extensions-dir` sandboxes (never the real install). **Date:** 2026-10-21.
**Method:** each scenario wrote its own `userDataProfiles` registry to the sandbox `storage.json`,
ran `code --profile <name> --install-extension <fixture.vsix>`, and checked which manifest gained
the fixture. A control run (`Work` → `--profile Work`) landed in that profile, so a hand-written
registry is honoured. Hand-written registries are the representative case here: duplicates only
arise outside the profile editor.

| Registry (in order) | `--profile` | Result |
| --- | --- | --- |
| `Work` | `work` | `Profile 'work' not found.` (exit 1) |
| `Work`, `work` | `work` | installed into `work` |
| `Work`, `work` (either order) | `Work` | installed into `Work` |
| `Work` (p1), `Work` (p2) | `Work` | installed into p1, the first in registry order |
| `Work` (p2), `Work` (p1) | `Work` | installed into p2, the first in registry order |
| `Default` (named) | `Default` | installed into the **built-in Default** profile's manifest |
| `Work` | `Default` | installed into the built-in Default profile's manifest |
| `Default` (named) | `default` | `Profile 'default' not found.` (exit 1) |

Verified facts:

- Names match **case-sensitively**; profiles differing only in case are each reachable.
- With exact duplicates, the CLI silently targets the **first** match in registry order.
- `--profile Default` always reaches the built-in Default profile, so a named profile called
  exactly `Default` is unreachable by name, and a change aimed at it lands in Default instead.

`composeInventory` disables changes for both hazards (`kind: 'duplicateName'` warnings).

---

# Spike B — apply-to-all-profiles toggle invocability findings

> **Correction verified 2026-11-26:** the original probe supplied only one command argument. The
> VS Code 1.127.0 handler actually accepts an extension ID and a second `IExtensionArg`; it reads
> `extensionArg.location`. In a disposable VS Code 1.148.0 instance, the original one-argument
> call reproduced the `location` error, while
> `executeCommand(command, extension.id, { location: extension.extensionUri })` persisted
> `metadata.isApplicationScoped: true`. This remains an undocumented, unsupported private
> contract. The original probe and inference are preserved below as dated history.

**Machine:** Windows 11, VS Code Stable 1.127.0 (`4fe60c8b1cdac1c4c174f2fb180d0d758272d713`), downloaded fresh into `.vscode-test/` for this spike — not the machine's real install, and never touched it.
**Method:** Interactive F5 debugging is unavailable in this environment, so the brief's Steps 1-2 were replaced with an automated sandbox probe using `@vscode/test-electron`'s `runTests`. Harness lived entirely under `.superpowers/spike-b/` (gitignored, throwaway, not committed): `run.mjs` (launcher: downloads/resolves VS Code stable, creates fresh temp `--user-data-dir`/`--extensions-dir` via `mkdtempSync`, installs `ms-vscode.hexeditor` into that sandbox via the VS Code CLI, then launches the Task 1 stub extension as `extensionDevelopmentPath` with a probe suite as `extensionTestsPath`) and `suite/index.js` (runs inside the sandboxed Extension Development Host: enumerates commands, tries toggle candidates, reads the sandbox's own `extensions.json` after each attempt).
**Date:** 2026-07-03. Two full runs (run 2 added a fourth argument shape for extra rigor); raw evidence preserved at `.superpowers/spike-b/results-run1.json` and `.superpowers/spike-b/results.json` (both gitignored).

## Environment gotcha worth carrying into Task 12 (CI integration tests)

This machine has `ELECTRON_RUN_AS_NODE=1` set globally. That variable forces any Electron binary — including VS Code's `Code.exe` — to run as a bare Node process instead of launching the real Chromium/Electron GUI, which is exactly how VS Code's own `bin/code.cmd` CLI wrapper works internally (it sets that same variable before invoking `Code.exe <path-to-cli.js>`). With it set process-wide, `@vscode/test-electron`'s `runTests()` (which spawns `Code.exe` directly with workbench flags, not through the CLI wrapper) fails immediately: every flag is misparsed as a Node CLI flag (`Code.exe: bad option: --user-data-dir=...`) and `Code.exe --version` prints a bare Node version string instead of VS Code's version banner. Deleting `ELECTRON_RUN_AS_NODE` from `process.env` before calling `runTests()` (done in `run.mjs`) fixed it. Task 12's CI runner should check for this if integration tests mysteriously fail with "bad option" errors.

## Step 1-2: command enumeration

`vscode.commands.getCommands(true)` filtered for `/profile/i` **and** `/extension/i` returned exactly 6 commands (both runs, consistent):

```text
workbench.action.extensionHostProfiler.stop
workbench.extensions.action.extensionHostProfile
workbench.extensions.action.openExtensionHostProfile
workbench.extensions.action.saveExtensionHostProfile
workbench.extensions.action.stopExtensionHostProfile
workbench.extensions.action.toggleApplyToAllProfiles
```

Five of these are the unrelated extension-host **performance profiler** feature (they match the regex because "extensionHostProfile" contains both "extension" and "Profile"). Only the sixth, `workbench.extensions.action.toggleApplyToAllProfiles`, is the real feature. A second, wider filter (`/extension/i` and `/(apply|scope|allprofiles|application)/i`) was run as a cross-check against missing an oddly-named command — it converged on that exact same single command, no others. Total registered commands at enumeration time: 3046 (run 1) / 3042 (run 2) — small run-to-run variance from extension activation timing, not relevant here.

Of the brief's two hypothesized ids, only the "action"-suffixed one actually exists:

- `workbench.extensions.command.toggleApplyToAllProfiles` — **does not exist**. Every attempt (both runs, all argument shapes) failed identically: `Error: command 'workbench.extensions.command.toggleApplyToAllProfiles' not found`.
- `workbench.extensions.action.toggleApplyToAllProfiles` — **exists and is invocable** (no "not found" error) — see below.

## Step 3: argument-shape attempts against the real command

`workbench.extensions.action.toggleApplyToAllProfiles` was tried with four argument shapes against `ms-vscode.hexeditor` (installed fresh into the sandbox for this purpose). All four failed with the identical error, byte-for-byte across both runs:

| Arg shape | Value | Result |
| --- | --- | --- |
| string | `"ms-vscode.hexeditor"` | Threw `TypeError: Cannot read properties of undefined (reading 'location')` |
| object | `{ id: "ms-vscode.hexeditor" }` | Same `TypeError` |
| array | `["ms-vscode.hexeditor"]` | Same `TypeError` |
| public API object | `vscode.extensions.getExtension("ms-vscode.hexeditor")` (the real `vscode.Extension` handle — the most legitimate non-string thing a well-behaved extension could pass) | Same `TypeError` |

Stack trace (identical every time) bottoms out in the command's own handler, not in argument validation:

```text
TypeError: Cannot read properties of undefined (reading 'location')
    at Object.run (...workbench.desktop.main.js:3672:2910)
    at K.run (...workbench.desktop.main.js:3672:7968)
    at handler (...workbench.desktop.main.js:441:38449)
    ...
    at Zrt.executeCommand (...workbench.desktop.main.js:1893:4376)
```

At the time, this failure shape was incorrectly inferred to require an inaccessible internal
workbench view-model. Source inspection later showed that the missing value was the second command
argument, an `IExtensionArg` whose `location` can be supplied from the public extension URI.

Confirmation the flag never moved: `ms-vscode.hexeditor`'s `metadata.isApplicationScoped` was read from the sandbox's on-disk `extensions.json` after every single attempt (21 attempts in run 1, 28 in run 2, one per candidate-command × arg-shape pair, including the 5 unrelated profiler commands, all included for completeness) and after all of them combined, both runs — it never appeared as `true`. It started and ended `undefined` (absent from `metadata`, the normal state for a freshly-installed extension), matching the launcher's own before/after check via the VS Code CLI-installed manifest.

## Original verdict (superseded 2026-11-26)

**`TOGGLE_SUPPORTED: no — fallback UI required`**

The original test set established only that each attempted *single argument* was insufficient. Its
"not invocable" conclusion was superseded by the two-argument result recorded above. The fallback
remains necessary because the working command is private and unsupported.

---

# Spike C — portable mode / custom `--user-data-dir` CLI behavior findings

**Machine:** Windows 11, VS Code Stable 1.127.0 (`4fe60c8b1cdac1c4c174f2fb180d0d758272d713`), running during the spike — same machine/version as Spikes A and B; the real install was otherwise idle throughout.
**Method:** Per controller adjustment, the brief's manual "create a profile via the Profiles UI, install an extension via the Extensions view" step was replaced with a fully scripted, automated sandbox: two fresh temp dirs (`%TEMP%\personas-spikec-data`, `%TEMP%\personas-spikec-ext`) plus a throwaway workspace folder (`%TEMP%\personas-spikec-workspace`), driven entirely via the `code` CLI and PowerShell process management — no interactive UI clicking. A re-review follow-up added two more short-lived temp dirs for the partial-arg checks in Step 4 (read-only, windowless, deleted after). Full raw command transcript (every command, full output, process lists) is in `.superpowers/sdd/task-4-report.md` (gitignored, not committed); this section summarizes the evidence and verdicts.
**Date:** 2026-07-03.
**Scope note:** This exercises explicit `--user-data-dir`/`--extensions-dir` CLI flags, not VS Code
Portable Mode. Custom directories are not portable-mode evidence: Portable Mode is selected by an
archive-local `data` folder on Linux/Windows or a sibling `code-portable-data` folder on macOS, and
that layout overrides the two command-line options. True Linux and macOS portable layouts are
verified separately in [the issue #168 evidence record](evidence/issue-168-runtime.md).

## Verdicts at a glance

- **(a) Same schemas under custom dirs?** Yes — confirmed, no differences from Spike A Facts 1-6.
- **(b) Does the CLI require both explicit args, with no fallback warning?** Yes — confirmed. Omitting both silently targets the real default install; omitting exactly one silently produces a **hybrid** — only the missing flag's half falls back to its real platform-default path. No warning or error in any omission case.
- **Headless (no-window) named-profile creation possible?** No — a profile is only created as a side effect of opening a real workbench window scoped to that name; every pure data-operation flag refuses a not-yet-created name outright.

## Step 1: sandbox launch

```
$dataDir = "$env:TEMP\personas-spikec-data"; $extDir = "$env:TEMP\personas-spikec-ext"; $wsDir = "$env:TEMP\personas-spikec-workspace"
code --user-data-dir "$dataDir" --extensions-dir "$extDir" --new-window "$wsDir"
```

`<dataDir>\User\globalStorage\storage.json` (plus `state.vscdb`, `vscode.git`) existed on the very first poll (0s wait) — VS Code's first-run user-data layout write-out is effectively synchronous from the CLI dispatcher's point of view, no meaningful startup race to guard against. `Get-CimInstance Win32_Process -Filter "Name='Code.exe'"` filtered on `CommandLine -like "*personas-spikec-data*"` showed 8 processes (main + crashpad-handler + gpu-process + renderer + 4 utility/node-service helpers — the normal multi-process Electron model), all correctly scoped to the sandbox path, none overlapping the real install's 19 pre-existing `Code.exe` processes recorded as a baseline beforehand.

## Step 2 / fact (a): schema verification under custom dirs

Ran `node docs/spikes/probes/spike-formats.mjs "<dataDir>" "<extDir>"` twice: immediately after launch (no named profile yet) and again after Step 3 created `SpikeTest` and installed `ms-vscode.hexeditor` into it.

Immediately after launch — only the implicit default profile exists, exactly like a freshly installed real VS Code:
```
--- userDataProfiles ---
[]
```

After Step 3:
```
--- userDataProfiles ---
[
  {
    "location": "384de42c",
    "name": "SpikeTest"
  }
]
--- global manifest: 0 entries; 1 folders on disk ---
appScoped: []
profile "SpikeTest" (384de42c) inheritsExtensions=false own=1
.obsolete: (absent)
```

Every shape matches Spike A's Facts 1-6 exactly; only the root paths differ (sandbox dirs instead of `%APPDATA%\Code` / `~/.vscode/extensions`):

- **Fact 1** (`userDataProfiles` schema): the vivified entry is `{location, name}` — a subset of the real install's richer entries (which also carry `icon`/`useDefaultFlags` when created via the full "New Profile" dialog with options). Consistent with Spike A's own note that `icon` is optional and can be absent (there: the built-in "Agents" profile); this is simply another instance of that same optionality, not a schema difference.
- **Fact 2** (`useDefaultFlags.extensions` inheritance signal): `SpikeTest` has no `useDefaultFlags` at all (implicit non-inheriting default) and its own `extensions.json` with 1 entry — `own=1`, the same three-state model (own-N / own-0 / own-none via inherits) Spike A documented.
- **Fact 3** (per-profile `extensions.json` entry schema) — trimmed real content of `<dataDir>\User\profiles\384de42c\extensions.json` (full untrimmed entry also carries `location._sep`/`location.external` and a few more `metadata` id/platform fields, omitted here as noise, exactly as Spike A trimmed its own Fact 3 example):
  ```json
  [{
    "identifier": { "id": "ms-vscode.hexeditor" },
    "version": "1.11.1",
    "location": {
      "$mid": 1,
      "fsPath": "c:\\Users\\SamErde\\AppData\\Local\\Temp\\personas-spikec-ext\\ms-vscode.hexeditor-1.11.1",
      "path": "/c:/Users/SamErde/AppData/Local/Temp/personas-spikec-ext/ms-vscode.hexeditor-1.11.1",
      "scheme": "file"
    },
    "relativeLocation": "ms-vscode.hexeditor-1.11.1",
    "metadata": { "installedTimestamp": 1783096827011, "source": "gallery", "publisherDisplayName": "Microsoft", "isPreReleaseVersion": false }
  }]
  ```
  Field-for-field identical to Spike A Fact 3's real-install example (`identifier.id`, `version`, `location.$mid/path/scheme`, `relativeLocation`, `metadata.installedTimestamp`/`source`) — only the path *values* point under the sandbox extensions dir instead of `~/.vscode/extensions`.
- **Fact 4/5** (global manifest = default profile's list; app-scoped flag): global manifest at `<extDir>\extensions.json` is `[]` — correct array shape, empty because nothing was installed into the sandbox's own default profile (everything went into the named `SpikeTest` profile instead). Shape is what's being confirmed; an empty array is a valid instance of the same schema, not a different one.
- **Fact 6** (extension pool + `.obsolete`): `ms-vscode.hexeditor-1.11.1` folder present directly under `<extDir>`, matching the `<publisher.name>-<version>` convention exactly. `.obsolete` is absent (no uninstall happened this spike) — consistent with Spike A's documented "absent is a valid state."

**Verdict (a): CONFIRMED.** Every state-file schema documented in Spike A (Facts 1-6) reproduces identically under custom `--user-data-dir`/`--extensions-dir`. No new fields, no missing required fields, no different empty/absent representations — only the filesystem roots move. Task 6's parsers need zero special-casing for custom-dir installs.

## Step 3: headless named-profile creation attempt (Task 12 question)

Per the controller adjustment, tried its exact command (`--install-extension`; the original brief's own literal example was the read-side `--profile "SpikeTest" --list-extensions`, exercised just below) against a profile name that did not exist yet (no prior UI/window step for it):

```
$ code --user-data-dir "<dataDir>" --extensions-dir "<extDir>" --profile "SpikeTest" --install-extension ms-vscode.hexeditor
Profile 'SpikeTest' not found.
exit=1
```

Same refusal on the read path, to rule out this being install-specific:
```
$ code --user-data-dir "<dataDir>" --extensions-dir "<extDir>" --profile "SpikeTest" --list-extensions
Profile 'SpikeTest' not found.
exit=1
```

Neither call created a profile entry, a profile folder, or installed anything — `docs/spikes/probes/spike-formats.mjs` still showed `userDataProfiles: []` after both attempts. The CLI's data-operation flags never auto-create a named profile.

Surprise, not anticipated by either brief: opening an actual **window** against the same not-yet-existing name does create it:
```
$ code --user-data-dir "<dataDir>" --extensions-dir "<extDir>" --profile "SpikeTest" --new-window
```
After this, `storage.json`'s `userDataProfiles` gained `{"location":"384de42c","name":"SpikeTest"}` — the profile now exists. Retrying the original install command against the now-real profile succeeds cleanly:
```
$ code --user-data-dir "<dataDir>" --extensions-dir "<extDir>" --profile "SpikeTest" --install-extension ms-vscode.hexeditor
Installing extensions...
Installing extension 'ms-vscode.hexeditor'...
Extension 'ms-vscode.hexeditor' v1.11.1 was successfully installed.
exit=0
```

**Verdict (headless creation, for Task 12): NO — there is no headless/no-window profile-creation path.** A named profile is only vivified as a side effect of opening a real workbench **window** scoped to that profile name (either through the Profiles UI, as the original brief assumed, or equivalently — and just as non-headless — via `--profile <newName> --new-window`, which still opens a real GUI window; there is no dedicated profile-creation CLI verb). Pure data-operation flags (`--install-extension`, `--list-extensions`, and by the same logic `--uninstall-extension`) refuse outright with `Profile '<name>' not found.` (exit 1) against a name that hasn't been window-vivified yet, with no auto-create fallback. This confirms Task 12's existing assumption — CI/headless test fixtures must stick to the default profile — and sharpens it: even a one-shot CLI trick can't manufacture a named-profile fixture without flashing a real window, so that door is fully closed for headless CI, not merely impractical.

## Step 4 / fact (b): CLI targeting — explicit args vs. silent fallback

Three-way comparison, run back to back:

| Call | Dir args | `--profile` | Result | Interpretation |
| --- | --- | --- | --- | --- |
| `code --user-data-dir <d> --extensions-dir <e> --profile "SpikeTest" --list-extensions` | both | SpikeTest | `ms-vscode.hexeditor` (1 entry) | targets sandbox's named profile |
| `code --user-data-dir <d> --extensions-dir <e> --list-extensions` | both | none | *(empty)* | targets sandbox's own default profile |
| `code --list-extensions` | **none** | none | 42 entries (`anthropic.claude-code`, `davidanson.vscode-markdownlint`, … full real list) | targets the **real** default install |

Row 3's output is identical (`diff` of the two captured listings, zero differences) to a `code --list-extensions` capture taken *before* the sandbox was ever launched. `node docs/spikes/probes/spike-formats.mjs` (no args → platform defaults) run before, during, and after the entire spike produced identical output all three times — a field-level comparison of the profile registry, global extension manifest, and `.obsolete` (everything the script prints). No warning, no error, no degraded/partial mode when both dir args are omitted — the CLI simply falls back to its normal platform-default paths and operates on the real install as if the sandbox never existed.

### Partial omission (exactly one flag) — a silent hybrid, not a clean fallback

Follow-up prompted by re-review: the rows above only cover both-args and no-args, but the likelier real-world Task 8 bug is dropping *one* of the two flags. Both partial cases were tested explicitly — read-only (`--list-extensions` only, no write ops) and headless (pure CLI data ops, no window) — each against a fresh empty temp dir, with a `--profile "Blog"` probe per case to pin down which half (profile registry vs. extensions pool) the invocation was actually reading. ("Blog" exists only in the real install's registry: own=11, visible=32, per Spike A.)

| Call (all read-only) | Result | Which half fell back to the real install |
| --- | --- | --- |
| `code --user-data-dir <freshTemp1> --list-extensions` | the real default profile's full 42-entry list, identical to the pre-spike baseline capture | **extensions pool** = real; profile-registry half = the temp dir |
| `code --user-data-dir <freshTemp1> --profile "Blog" --list-extensions` | `Profile 'Blog' not found.` (exit 1) | confirms the registry half really was the fresh temp dir, not the real one |
| `code --extensions-dir <freshTemp2> --list-extensions` | empty list (exit 0) | **profile registry** = real; extensions-pool half = the empty temp dir |
| `code --extensions-dir <freshTemp2> --profile "Blog" --list-extensions` | exactly Blog's 11 own entries (exit 0) — not the 32 it lists with no dir args at all | confirms the registry half really was the real one, resolved against the temp pool |

The fourth row is the sharpest demonstration that partial omission is a **hybrid**, not a fallback: Blog's 11 own entries came from the real user-data dir (per-profile `extensions.json` lives there), while the 21 application-scoped extensions vanished from the listing because the app-scoped set lives in the global manifest *inside the extensions dir*, which pointed at the empty temp. The result — 11 instead of 32, exit 0 — is a plausible-looking, silently wrong answer sourced half from each install.

So each flag independently overrides only its own half; every omitted flag's half silently falls back to its real platform-default path; and the CLI never warns or cross-checks that the two halves belong to the same install. Also observed (harmless here, but worth knowing): even these read-only listings scaffold state under the supplied dirs — a supplied `--user-data-dir` gained `logs/<timestamp>/cli.log` (one per invocation), a `machineid` file, and an empty `User/` folder; a supplied `--extensions-dir` gained an empty `extensions.json` (`[]`).

**Verdict (b), stated concretely for Task 8: CONFIRMED, and sharpened.** `code`'s targeting is determined flag-by-flag on each specific invocation — there is no session/env-var affinity to a previously-launched sandbox window, and no error signal if either flag is dropped. Omit both and every operation silently targets the user's real default install; omit exactly one and the operation runs against a silent hybrid of the two installs — the nastier failure mode, because results can look half-right (a real 42-entry list under a sandbox registry; a real named profile listing 11 of its 32 visible extensions). Task 8's `CliRunner` **must** pass both flags together on every single CLI invocation it makes (list/install/uninstall/anything else), sourced from Personas's own runtime paths (its `globalStorageUri`-derived userData root and the sibling extensions root) — never omit either one "just this once," because the failure mode isn't a crash, it's silently reading or mutating the user's real, possibly-production state in whole or in half. `extraArgs` should be treated as a mandatory, inseparable pair on every call site — not optional, and never passed piecemeal.

## Cleanup and isolation confirmation

- All `Code.exe` processes were enumerated via `Get-CimInstance Win32_Process -Filter "Name='Code.exe'"` and filtered to `CommandLine -like "*personas-spikec-data*"` before any kill — 11 matched (two windows' worth of main+helper processes by that point), 0 overlap with the 19 real-install PIDs recorded as a pre-spike baseline. All 11 were stopped (`Stop-Process -Force`, matched by PID from that same filtered list only); a post-kill re-scan found 0 sandbox-tagged processes remaining, and all 19 original real PIDs (plus one unrelated new one — normal churn in a long-running IDE, confirmed to not reference the sandbox path) still running untouched.
- Both temp dirs and the throwaway workspace folder were deleted (`Remove-Item -Recurse -Force`) and confirmed absent afterward. The follow-up partial-omission checks used two additional fresh temp dirs (`personas-spikec-partial-data`, `personas-spikec-partial-ext`), spawned no window or lingering process (pure CLI data ops), and were likewise deleted afterward, with the real install re-verified once more.
- Real install untouched at every level checked — field-level comparison of the profile registry, extension manifests, and CLI listings (`diff` of the captured outputs, zero differences each time): (1) `node docs/spikes/probes/spike-formats.mjs` (platform defaults) captured before the spike vs. during vs. after the main sandbox vs. after the partial-omission checks — identical profile list, global manifest, and `.obsolete` every time; (2) `code --list-extensions` (42 entries) captured before vs. during vs. after — identical; (3) no sandbox-tagged process ever appeared outside the temp-dir-matched filter and no real PID was ever targeted by a kill command. (Incidental real-install state outside the script's output — e.g. window-layout fields the user's own running VS Code rewrites continuously anyway — was not compared; the untouched claim is scoped to the profile/extension state Personas cares about.)

## Surprises / notes for later tasks

- The window-open-vivifies-but-data-ops-refuse asymmetry (Step 3) was not anticipated by either brief and should be folded into Task 12's design notes verbatim — it upgrades "we didn't try headless profile creation" to "we tried the exact headless op, it explicitly refuses every time, and the only thing that works requires a real window."
- Partial flag omission is a silent hybrid, not a clean fallback (Step 4 follow-up): each flag overrides only its own half of the state. Concretely, `--user-data-dir` alone still lists the real install's 42 extensions, and `--extensions-dir` alone lists a real named profile at 11 of its 32 visible extensions (the app-scoped union half lives in the extensions dir's global manifest). This is the strongest single argument for Task 8 treating the two `extraArgs` as an inseparable pair rather than two independent options.
- `storage.json`/`state.vscdb` appeared before the first poll fired (effectively immediate on this machine) — nothing for Task 12 to guard against there.
- A cosmetic Node `DEP0169` deprecation warning (`url.parse()`) appeared on stderr during the second `--install-extension` call — harmless noise from the CLI's bundled Node runtime, unrelated to Personas, not worth guarding against.

---

# Home view layout (VS Code main `8cfcc55`, checked 2026-11-26)

These facts come from the VS Code source at commit `8cfcc55`, and they explain the choices made in
[#160](https://github.com/SamErde/Personas/issues/160).

- **No runtime sizing.** An extension cannot set a view's height or make a view fit its content.
  - `WebviewView` has no size API.
  - VS Code's size-to-content hooks are internal: `ViewPane.setSizeToContent`, `getOptimalHeight`,
    and the minimum and maximum body sizes. Only built-in views such as Open Editors use them.
- **`initialSize`** is a flex-like weight with a default of 20. VS Code honours it only when the
  extension owns the view container (`viewsExtensionPoint.ts`). `computeInitialSizes()` splits the
  container height in proportion to the weights, and only for views with no saved size
  (`viewPaneContainer.ts`).
- **Sizes are saved without the user resizing anything.** VS Code saves them after every layout,
  per workspace, under `workbench.view.extension.personas.state`. So a new weight reaches only
  workspaces that have not shown Home yet. "Reset View Locations" does not reset sizes.
- **A view's weight moves with it.** If a Home view is moved into another container, it keeps
  its weight there.
- **Small windows.** With Home's 5 / 3 / 2 weights, Git Configuration reaches VS Code's minimum
  body size of 120px (`paneview.ts`) in a container shorter than about 710px.
- **When title bar buttons show.**
  - Webview view panes use `ViewPaneShowActions.WhenExpanded` (`webviewViewPane.ts`), so their
    title bar buttons show whenever the view is expanded.
  - Tree view panes use the default, which shows them only on hover or focus.
  - No per-view option changes this. Only the global `workbench.view.alwaysShowHeaderActions`
    setting does.
- **The `...` menu** appears only when a view has menu items outside the `navigation` group.
  VS Code adds none of its own there.
- **`viewContainer/title` is proposed and limited to the Debug container**
  (`menusExtensionPoint.ts`), so Home cannot have one gear for the whole container.
- **Webview content is clipped to its view.** A `<dialog>` cannot draw outside the iframe, but a
  modal `showInformationMessage` with `detail` can.
  - In the custom dialog style, `detail` keeps its line breaks (`white-space: pre-wrap`).
  - Esc and the X both return the Cancel choice.
  - Native dialogs are the default style. On macOS a native dialog has no X; Esc still cancels.

# Install sources

**Checked 2026-11-26, VS Code 1.148.0, Windows 11.** In a sandbox, extensions installed through
`code --install-extension <id>` carry `metadata.source: "gallery"`, and a local `.vsix` installed
through `code --install-extension <file>.vsix` carries `metadata.source: "vsix"`. The matrix
labels these Marketplace and VSIX. No install path that writes `resource` has been verified, so
that value, like any other unlabelled value, is shown as Other (`SOURCE_LABELS` in
`src/webview/render.ts`).

# Opening Settings from an extension

**Checked 2026-11-26 in an Extension Development Host on VS Code 1.101.0 and 1.148.0**
([PR #161](https://github.com/SamErde/Personas/pull/161#discussion_r4709361908)).

- `workbench.action.openSettings` with a query string opens the **graphical** Settings editor on
  the **User** tab: `PreferencesService.openSettings` sets the User target and turns off the JSON
  editor whenever a query is given. That holds even when `workbench.settings.editor` is `json`,
  and when Settings was last left on the Workspace tab, where machine-scoped settings are hidden.
- `workbench.action.openGlobalSettings` with `{ query }` follows the JSON preference. It opens
  `settings.json`, which loses the filter, and its argument sanitizer strips `jsonEditor`. Don't use
  it for filtered settings links (see `src/panel/settingsActions.ts`).

# VS Code's startup cleanup (VS Code 1.101.0 and 1.151.1, checked 2026-12-24)

**Why it matters:** these results closed the two deferred cleanup items in
[#164](https://github.com/SamErde/Personas/issues/164). VS Code already removes stale profile
folders and extension versions that no profile lists, so Personas doesn't add its own cleanup for
them.
Personas doesn't remove older versions that a profile still lists either: doing so would break
that profile, and which version a profile runs is up to VS Code's own update flow.

**Method:** `docs/spikes/probes/vscode-startup-cleanup.mjs`, on Linux x64 under `xvfb-run`, with
disposable `--user-data-dir` and `--extensions-dir` folders. Setup, through the real `code` CLI
plus hand edits:

- Profiles A (`aaa`) and B (`bbb`) in the registry.
- The `hello-ext` fixture packed as 0.0.1, 0.0.2 and 0.0.3. A installs 0.0.1. B installs 0.0.2.
  Default installs 0.0.2 and then 0.0.3, so A's 0.0.1 is an older version that a profile still
  lists.
- A version folder 0.0.0 that no extension list names.
- Unregistered profile folders `profiles/stale1/` and `profiles/builtin/staleagent/`, each with a
  `settings.json`.
- With VS Code closed, B removed from the registry only, leaving its folder and its extension
  list, the only one naming 0.0.2.

The desktop window then started twice, 45 seconds each. Both versions gave the same result,
except for `builtin/`:

| State | After start #1 | After start #2 |
| --- | --- | --- |
| `bbb` (B, deleted by hand) and `stale1` | Deleted | — |
| `builtin/staleagent` | Kept on 1.151.1; deleted on 1.101.0 | Kept on 1.151.1 |
| 0.0.0 (no list names it) and 0.0.2 (only B's list named it) | Added to `.obsolete` with the folders still on disk; in one of four 1.151.1 runs, already deleted | Folders deleted; `.obsolete` empty or absent |
| 0.0.1 (listed by A while Default runs 0.0.3) and 0.0.3 | Kept | Kept |

**Source**, read at tags
[1.101.0](https://github.com/microsoft/vscode/tree/1.101.0) and
[1.151.1](https://github.com/microsoft/vscode/tree/1.151.1):

- `src/vs/platform/userDataProfile/common/userDataProfile.ts`, `cleanUp()`: deletes every folder
  under the profiles home that no registered profile uses. At 1.151.1 it skips the folder named
  `builtin`; at 1.101.0 it skips nothing. At 1.151.1 it also saves the profile registry again
  without entries that have no `name` or `location` (not exercised by the probe).
- `src/vs/code/electron-utility/sharedProcess/contrib/userDataProfilesCleaner.ts`: calls
  `cleanUp()` once, 10 seconds after the shared process starts.
- `src/vs/platform/extensionManagement/node/extensionsWatcher.ts`: when VS Code's extension
  service starts, collects every `id@version` listed by any profile and marks every installed
  version not in that set for removal in `.obsolete`. Whenever a running VS Code removes a version
  from its last profile, it marks that version. The key has no platform part, so a
  platform-specific folder and a universal folder of the same version count as one.
- `src/vs/platform/extensionManagement/node/extensionManagementService.ts`,
  `deleteExtensionsMarkedForRemoval`: deletes marked folders later, but only those carrying VS
  Code's `installedTimestamp` install metadata. In the probe, 0.0.0 was copied from an installed
  folder, so it had that metadata.

**What this means for Personas**

- Marking: VS Code marks a version obsolete as soon as its last profile drops it, from the window
  or the CLI (Fact 6). Changes made while VS Code was closed are caught at the next window start.
  A CLI command can start the same check, but not reliably: on 1.151.1 one
  `code --install-extension --force` run marked an unlisted version and a repeat run didn't, and
  `--list-extensions` never did. Personas already hides obsolete folders, and orphan review lists
  only folders that aren't marked yet.
- Deleting: marked folders are deleted at a window start, usually a later one; in one of four
  1.151.1 runs the same start marked and deleted them. Only folders VS Code installed are deleted.
  A folder without that metadata (for example, unpacked by hand) stays marked and hidden (source
  only). Profile folders are deleted about 10 seconds
  after the window starts. Neither deletion ran from the CLI in two checks on 1.151.1, which matches
  the source.
- From the source, not tested: "listed by any profile" means the profiles of that one user data
  folder. If two user data folders share an extensions folder, one can mark versions the other still
  uses. The most common way is `code --user-data-dir <folder>` without `--extensions-dir`, which
  shares the main install's extensions folder (Spike C); a custom `--extensions-dir`, or portable and
  installed copies pointed at the same folder, also do it. Default's list lives in the extensions folder itself, so only versions listed solely by
  other profiles are at risk.
- Personas doesn't touch leftover folders under `profiles/builtin/`. VS Code owns that folder;
  the Agents window profile lives at `builtin/agents`.

**Not verified:** deleting a profile from the Profiles editor in a running window; the
`CachedProfilesData` folder; profile locations outside the profiles home; marked folders without
`installedTimestamp` (source only); the registry rewrite in `cleanUp()`; Windows and macOS (the
cleanup code is platform-neutral in source).
