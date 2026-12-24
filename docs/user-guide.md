# Personas user guide

This guide covers everything Personas does. The [README](../README.md) has the overview, and the [roadmap](roadmap.md) lists what's planned.

- [The Personas sidebar](#the-personas-sidebar)
- [Extension Matrix](#extension-matrix)
- [Current workspace](#current-workspace)
- [VS Code Profiles](#vs-code-profiles)
- [Orphan cleanup](#orphan-cleanup)
- [PowerShell Profiles](#powershell-profiles)
- [Git Configuration](#git-configuration)
- [Settings](#settings)
- [Commands](#commands)
- [How Personas works](#how-personas-works)
- [Troubleshooting](#troubleshooting)

## The Personas sidebar

Select the Personas icon in the Activity Bar to open the sidebar. It has three views: **VS Code Profiles**, **PowerShell Profiles**, and **Git Configuration**. You can collapse, reorder, or hide them, or move them elsewhere, as with any VS Code view. The `…` on the Personas title shows and hides views.

- **Opening the matrix.** Showing the VS Code Profiles view also opens the Extension Matrix, including when VS Code restores a window that was left with the view showing. Turn this off with `personas.extensionMatrix.openWithSidebar`. Collapsing the VS Code Profiles view also stops it, but only while another Personas view is shown: when only one view is left, VS Code expands it and removes its header, so it can't be collapsed.
- **Sizes.** The first time a workspace shows the sidebar, VS Code Profiles gets the most height and Git Configuration the least. After that VS Code keeps whatever sizes you drag the dividers to, separately for each workspace.
- **Title bar buttons.** Each view has a gear that opens Settings filtered to Personas. VS Code always shows the buttons on the VS Code Profiles and PowerShell Profiles views. It shows Git Configuration's buttons only while you hover over or focus that view. Set `workbench.view.alwaysShowHeaderActions` to show them all the time.

## Extension Matrix

![The Extension Matrix comparing four profiles, with the Current workspace column](images/overview.png)

The matrix shows every extension against every profile. Open it from the VS Code Profiles view, or run **Personas: Open Extension Matrix**.

### Cells

Each profile is a column and each extension is a row. A checkbox means you can change that cell: check it to install the extension in that profile, or clear it to uninstall. Uninstalling an extension from the last profile that has it asks you to confirm first.

A spinner marks a pending change. You can keep keyboard focus on that checkbox, but you can't toggle it again until the change finishes, fails, or is cancelled. Automatic refreshes can update the displayed installation state without unlocking the pending checkbox. Bulk changes and the experimental apply action temporarily lock all checkboxes in that row.

Cells that can't be changed show a symbol, and each symbol differs in shape as well as color. Select **Legend** for the same list in the matrix.

| Symbol | Meaning |
| --- | --- |
| ◆ | Applied to all profiles: VS Code installs it once for every profile. |
| ⤷ | Installed through Default: the profile uses the Default profile's extensions. |
| ✓ | Installed, can't change here. |
| — | Not installed. |
| ? | Unknown, list could not be read: the profile's extension list couldn't be read. |

An extension applied to all profiles also shows an **ALL** badge beside its name.

### Hover cards and row actions

Hover over an extension's name, or move keyboard focus to it, to see its publisher, description, and install details, with these actions:

For an extension already applied to all profiles, **Change in VS Code…** opens the native flow.

- **Install in every profile** installs the extension separately in each eligible existing profile where it is missing. It leaves VS Code's **Apply Extension to all Profiles** setting unchanged. New profiles that inherit Default's extensions also inherit this extension if Default has it.
- **Remove from every profile** uninstalls it from every eligible profile where it's installed directly.
- **Apply to all profiles (Experimental)…** is available by default for an ordinary local extension in the active profile on the source-inspected/tested VS Code 1.101-1.148 range. After a compatibility warning and confirmation, Personas invokes VS Code's undocumented command and reports success only after re-reading the saved state. The action is unavailable when the state is uncertain, the command is missing, the running VS Code version is outside that range, or the extension is built-in, remote, workspace-local, an extension pack, or part of a dependency/pack relationship.
- **Use VS Code instead…** (or **Apply to all profiles…** when the experiment is unavailable) opens the Extensions view at the extension so you can use VS Code's native **Apply Extension to all Profiles** option. This guided flow is always retained.

Before each install or uninstall, Personas rechecks the profile and extension. During a bulk change, it checks all remaining confirmed profiles before each step. If any is no longer eligible, the bulk action stops and the matrix refreshes. Changes already made stay in effect.

Turn off `personas.experimentalFeatures.enabled` to remove experimental actions. It is an application setting, so a workspace cannot enable it.

### Search, filters, and grouping

![Two category filters applied, shown as removable chips above the matrix](images/matrix-filtered.png)

- **Search** by name, ID, or publisher.
- **All / Applied to all profiles** switches between every extension and only the extensions applied to all profiles.
- **Filters** narrow the list by category, publisher, and install source (Marketplace, VSIX, Other, or Unknown). Each choice shows how many extensions it would match. Active filters appear as chips that you can remove one at a time, or all at once with **Clear all filters**.
- **Group by** arranges rows under A–Z or publisher headings, each with its count.

Your search, filters, and grouping last until the window is closed or reloaded.

### Keyboard and screen readers

- The row and column under the pointer or keyboard focus are highlighted. Extension names stay in view when the matrix scrolls sideways.
- Focus stays where you left it when the matrix updates.
- Screen readers announce each cell's extension, profile, and state, and the number of results as you filter.

### Keeping up to date

The matrix and the VS Code Profiles view refresh by themselves when profiles or extensions change, including changes made in VS Code itself. **Refresh** reads everything again.

## Current workspace

When a folder or workspace is open, the matrix adds a **Current workspace** column, and the VS Code Profiles view adds a **Current workspace** card. They report what VS Code says about the open workspace. They never change it.

| Status | Meaning |
| --- | --- |
| ✓ Enabled | The extension is running in this workspace. |
| ○ Not enabled | The extension is installed but not running here, for a reason Personas can't determine. One possibility is that it is disabled for the workspace. |
| — Not installed in profile | The active profile doesn't have it. |
| ✓ W Workspace-local | An unpacked extension under the workspace's `.vscode/extensions` folder that VS Code is running from there. |
| ? Unknown | There isn't enough evidence for a stronger claim. |

Select an **Enabled**, **Not enabled**, or **Workspace-local** cell to open that extension in VS Code's Extensions view. There you can use VS Code's own **Enable (Workspace)** or **Disable (Workspace)**. No VS Code command line saves workspace enablement, so Personas hands this off to VS Code.

**Workspace files.** For a saved `.code-workspace` file, the card can open the file read-only or for editing. VS Code doesn't keep extension enablement in that file, so editing it doesn't enable, disable, install, or remove extensions.

**Workspace-local extensions.** Each valid unpacked extension under `.vscode/extensions` is listed as a candidate, including ones that exist only in the workspace. Personas calls one `Workspace-local` only when VS Code reports that it's running the extension from that folder. Otherwise it stays `Unknown`. A workspace-only row's profile cells are read-only (—), and it has no row actions.

**Recommendations.** Extension recommendations in `.vscode/extensions.json` or a `.code-workspace` file are only suggestions. Personas never treats a recommendation as installed or enabled.

## VS Code Profiles

The VS Code Profiles view lists every profile in the same order as the matrix: Default first, then VS Code's Agents window profile, then the rest by name. Each profile shows:

- how many extensions are installed in it directly, or how many it uses from Default;
- how many extensions are applied to all profiles;
- a ✎ button that opens the profile's raw extension list. VS Code owns that file, so edit it with care. Profiles that use Default's extensions have no list of their own, so they have no ✎; the Agents window profile shows "Same extensions as Default".

**The Agents window profile** is VS Code's built-in profile for its separate Agents window. It always uses the Default profile's extensions, so its column always matches Default. Hide it with `personas.showAgentsWindowProfile`.

The view also shows the **Current workspace** card and a summary of orphaned extensions, with any warnings about profile data that couldn't be read.

Create, rename, and delete VS Code profiles in VS Code's built-in Profiles editor. Personas reads those changes and updates the view and matrix.

## Orphan cleanup

An extension is **orphaned** when it's still on disk but no profile includes it, and it isn't applied to all profiles. Orphans are found per extension, not per version.

- In the matrix, switch to **All** to see orphaned extensions struck through.
- Select **Review N orphaned…**, or **Review…** in the VS Code Profiles view. The list shows each orphaned extension's version folders, their sizes and last-modified dates. It excludes folders VS Code has marked as obsolete.
- Select the folders you want to remove. After you confirm, Personas checks again and moves only the selected folders it can still verify as orphaned to the Trash or Recycle Bin. A warning lists any folders skipped or left behind.

An older version folder of an extension that some profile still uses is not an orphan, so it isn't listed or removed here. VS Code handles old versions and leftover profile folders itself:

- It keeps a version while any profile lists it.
- When the last profile drops a version, VS Code marks it obsolete and Personas stops showing it. If that happened while VS Code was closed, VS Code marks it the next time it starts.
- It deletes a marked folder when it starts, if VS Code installed it. A folder VS Code didn't install (for example, one unpacked by hand) stays marked and hidden.
- It deletes leftover profile folders when its window starts. Recent versions leave their own `builtin` folder alone. Personas has no cleanup of its own for them.

If two VS Code installations share one extensions folder, one can mark versions that the other still uses. See [VS Code's startup cleanup](spikes/findings.md#vs-codes-startup-cleanup-vs-code-11010-and-11511-checked-2026-12-24) for details.

Personas stops reporting orphans if the profile registry disappears or becomes unreadable. It does the same if it can't read a profile's extension list or VS Code's record of obsolete versions. If Personas has to skip malformed profile or extension entries, it shows the entries it can read and withholds cleanup and experimental changes.

## PowerShell Profiles

![The Personas sidebar with the PowerShell Profiles view](images/sidebar.png)

The PowerShell Profiles view lists the PowerShell profile scripts that exist, grouped by edition and labeled by host and scope, in the order PowerShell loads them.

- PowerShell 7 is supported on Windows, macOS, and Linux. Windows PowerShell and ISE rows appear only on Windows.
- Standard PowerShell Preview installations appear in the PowerShell 7 group with a Preview label. Stable and Preview share the current-user rows; each installation root has its own all-users rows.
- Locations that have no script yet fold into one collapsed line per edition.
- Current-user files are listed once per edition, while separate installations have their own all-users paths.

**Actions**

- Select a row to open its script in the editor. For a missing file, confirm Create and Open.
- Each row's menu offers **Copy Path**, **Reveal in File Manager**, and **Delete PowerShell Profile…**, which moves the script to the Trash after you confirm.
- Deleting stops if the file has unsaved edits, or if the Trash or Recycle Bin isn't available.
- You can edit a linked profile, but remove the link itself with your file manager. Personas can't guarantee on every platform that only the link, and not its target, goes to the Trash.

**Finding profiles**

- Personas finds installations without starting PowerShell. It then asks the detected executables for `$PSHOME` and `$PROFILE.CurrentUserAllHosts` in the background, with profiles disabled and a five-second time limit. The view renders the passive results first, so this probe does not delay other views or known profile locations.
- Successful and failed results are kept for the session. Automatic and file-watcher refreshes reuse them. An explicit **Refresh PowerShell Profiles** retries failures; after a failure, **Run … to resolve** retries only the named installation.
- `personas.powerShellProfiles.allowRuntimeDiscovery` is on by default and machine-scoped. Turn it off in User settings to prevent both automatic and manual PowerShell probes. On Windows, Personas then uses the redirected Documents values in the registry only when they agree; otherwise it leaves the location unresolved rather than guessing.
- When you turn runtime discovery back on in Windows, Personas keeps the cached registry path visible while it checks the Current User location in the background. A verified path replaces the fallback. If the check fails, the fallback stays visible. Select **Run … to resolve** to retry that installation or **Refresh PowerShell Profiles** to retry all failed checks, even if you’ve turned discovery off and on again.
- On Windows, turn off `personas.powerShellProfiles.includeWindowsPowerShell` to leave Windows PowerShell 5.1 and ISE out of discovery, listing, and editing. PowerShell 7 stays available. This setting can differ between workspaces.

**Help.** The **?** in the view's title bar opens a help dialog. Its **Open PowerShell Settings** button shows the PowerShell Profiles settings, and **Profiles on Microsoft Learn** explains profiles and their load order.

**WSL 2 Remote windows.** The [read-only WSL implementation](plans/issue-182-wsl-implementation.md)
runs when Personas is installed in the connected WSL distribution. Home lists profiles for that
distribution's Linux user. Use **Refresh PowerShell Profiles** to read the inventory again.
Run **Preferences: Open Remote Settings (JSON)** from the WSL window and set
`"personas.powerShellProfiles.allowRuntimeDiscovery": true` to verify paths and open an existing profile. Use **Details** on a passive row to inspect its path and status while verification is unavailable.
Opening an existing profile uses VS Code's remote editor. **Copy Path** puts the Linux path
on the Windows clipboard. Creating, revealing, watching, and moving profiles to Trash are
unavailable in WSL. Personas also blocks symlinked paths, known Windows mount paths, and
paths on a different filesystem device from the distribution root. A bind mount on the root
device can still qualify if its profile path passes verification.

**Installation discovery.** Preview discovery covers the Windows
`Program Files\PowerShell\7-preview` installer and `pwsh-preview.exe` app alias, the macOS
`/usr/local/bin/pwsh-preview` launcher, and the Linux `/usr/bin/pwsh-preview` launcher.
WSL actions require a standard system-owned native PowerShell installation. Personas does
not search PATH or custom installation folders.

## Git Configuration

The Git Configuration view answers one question: which Git configuration is in effect here, and where does it come from? It is the first stage of Git personas; saving and applying named identities is [planned](roadmap.md).

- **Current repository.** This is the repository that contains the file in the active editor, or else the first workspace folder. Its name appears in the view's title.
- **Recovering from a read error.** If Git identifies the repository but can't list its configuration, the visible view watches the repository's shared `config` file and the current worktree's `config.worktree` and `HEAD`. A change refreshes the view and any open **Effective Git Configuration** document. Use **Refresh Git Configuration** if Git couldn't identify the repository or you repaired a file outside those locations.
- **Identity.** The view shows the configured `user.name` and `user.email` and the file each comes from. Hover over a warning to see which environment variable or role-specific Git config key applies. The email row names roles for which Git formats an override as an empty email or a role-specific setting suppresses email fallback.

  The warnings describe ordinary Git commands in VS Code’s environment. A terminal can pass different values. VS Code Source Control enables `git.requireGitUserConfig` by default, which can reject commits that would otherwise use the `EMAIL` fallback.
- **Config files.** It then lists the system, global, local, and worktree config files that hold values. Every `include` and `includeIf` file is nested under the file that names it, with the condition as written and one of these statuses:
  - **Applied:** Git takes values from the file for the current repository.
  - **Not applied here:** the file has values, but none are in effect.
  - **Empty:** the file exists and holds no values.
  - **Missing:** the file doesn't exist.

  Personas reads these statuses from Git's own output and doesn't evaluate conditions itself. Each rule is judged on its own, so a file that two rules name can be Applied under one and Not applied here under the other.
- **No repository.** With no repository open, the view shows system and global configuration only, and gives no status for `includeIf` rules.
- **Opening files.** Each file that exists has a button that opens it in the editor, where you edit and save it yourself. Personas never writes, creates, or deletes a Git config file.
- **Show Effective Git Configuration** (in the title bar) opens a read-only document of the configuration Git uses for ordinary commands in the current repository. It groups values by key in the order Git reads them and shows each value's scope and source file. `GIT_CONFIG` can redirect a terminal's `git config --list` to a single file. Personas reads the repository configuration regardless of that variable. Treat the document with care if your config holds credentials.
- **Which Git.** The view uses the first Git that VS Code's `git.path` setting names and that exists, or else the one on your `PATH`. It never runs a Git found in the folder being inspected.
- It works in local desktop windows only.

## Settings

Open them with the gear in any Personas view's title bar, or with **Personas: Open Personas Settings**.

| Setting | Default | Scope | Description |
| --- | --- | --- | --- |
| `personas.extensionMatrix.openWithSidebar` | `true` | Window | Opens the Extension Matrix whenever the VS Code Profiles view is shown, including when a window is restored. See [The Personas sidebar](#the-personas-sidebar). |
| `personas.showAgentsWindowProfile` | `true` | Window | Shows VS Code's Agents window profile in the matrix and the VS Code Profiles view. |
| `personas.powerShellProfiles.includeWindowsPowerShell` | `true` | Window | On Windows, includes Windows PowerShell 5.1 and ISE in discovery, listing, and editing. It can differ between workspaces. |
| `personas.powerShellProfiles.allowRuntimeDiscovery` | `true` | Machine | Lets detected PowerShell executables report their canonical profile paths in the background with profiles disabled. Turn it off to use only passive discovery and the Windows registry fallback. |
| `personas.openMatrixOnActivityBarClick` | `true` | Window | Deprecated. This is the old name of `personas.extensionMatrix.openWithSidebar`, still honored when the new setting isn't set. |

## Commands

| Command | Where | What it does |
| --- | --- | --- |
| Personas: Open Extension Matrix | Command Palette, VS Code Profiles view | Opens the matrix. |
| Personas: Open Personas Settings | Command Palette, gear in each view | Opens User Settings filtered to Personas. |
| Personas: Refresh PowerShell Profiles | Command Palette, PowerShell Profiles title bar | Looks for profiles again and retries failed background path probes. |
| Personas: PowerShell Profiles Help | Command Palette, **?** in the PowerShell Profiles title bar | Opens the help dialog. |
| Personas: Refresh Git Configuration | Command Palette, Git Configuration title bar | Reads the Git configuration again. |
| Personas: Show Effective Git Configuration | Command Palette, Git Configuration title bar | Opens every value in effect. |
| Open Git Config File | Button on each file in Git Configuration | Opens that config file in the editor. |

## How Personas works

- **Reading.** Personas reads the same files VS Code maintains: the profile registry and each profile's extension list. It doesn't read or write VS Code's internal SQLite state.
- **Installing and uninstalling.** All installs and uninstalls go through VS Code's official `code` command line, scoped to the right profile. Personas derives the active user-data and extensions roots from the running VS Code instance, including true Portable Mode, and passes those exact roots to the CLI.
- **Workspace status.** This also uses VS Code's stable extension API and a limited, read-only scan of each local workspace folder's `.vscode/extensions`.
- **PowerShell and Git.** PowerShell profiles are ordinary files that Personas creates, opens, and moves to the Trash at your request. Git configuration is read with `git` and never written.

The design decisions behind this are recorded as [architecture decision records](adr/).

## Troubleshooting

- **"Personas can't manage profiles in this environment."** Personas manages only the local desktop VS Code install it runs in. VS Code Profiles and the Extension Matrix are unavailable in remote windows and VS Code for the Web.
- **A cell shows `?`.** That profile's extension list couldn't be read. Check the warnings in the VS Code Profiles view, then select **Refresh**.
- **"Running in a development host — Personas manages the install it runs in; run from an installed build."** You're running Personas from source with F5. Install the packaged VSIX instead (see the [build guide](local-build-test-and-release.md)).
- **An extension shows its ID instead of its name.** Personas couldn't find a display name for it, either in its `package.json` or in its translation files (`package.nls.json` and the file for your display language).
- **The Git Configuration view says Git wasn't found.** Install Git, add it to your `PATH`, or set VS Code's `git.path` setting.
- **A PowerShell location is unresolved.** Select **Refresh PowerShell Profiles** to retry all failed probes, or **Run … to resolve** to retry one. If runtime discovery is off, either enable it or review the Windows registry disagreement described under [PowerShell Profiles](#powershell-profiles).
