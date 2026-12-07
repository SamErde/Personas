# WSL 2 PowerShell Profiles implementation (#182)

Prefer the workspace extension host with UI fallback. Require the Linux WSL 2 workspace host for remote PowerShell Profiles. Keep the other three surfaces unavailable remotely using their existing guards, and verify local behavior in an ordinary window.

Keep inventory and action resolution in the extension host. Reuse Linux candidate discovery, inventory construction, and the bounded runtime probe. Validate the effective home against the connected user's passwd home. Accept trusted native distribution-local installations and a canonical distribution-local HOME/XDG location. Check the reported PowerShell home and full current-user All Hosts path against passive discovery. Passively discovered, missing, linked, inaccessible, and disagreeing rows have no actions. With runtime discovery disabled, launch nothing and revoke actionable state immediately. Avoid keeping remote verification across explicit refreshes or setting changes.

Restrict remote row actions to Copy Path and Open Existing. Check the current preference, inventory generation, row ID, and latest filesystem metadata. Reject links in any component and paths outside the distribution filesystem. Use the stored path for Copy Path and VS Code's clipboard API only on that action. Open using the remote host's file URI and VS Code's existing document API, with no creation path. Disable watchers and reconciliation. Allow refresh and settings navigation. Stop if path identity or clipboard requires a companion extension or bridge.

Validate through the Home view in WSL 2 with a disposable XDG fixture and PowerShell extensions disabled. Observe runtime off/on, Windows clipboard paste, local UI remote URI and a single reused tab, missing and linked paths, and isolation of unsupported surfaces. Run lint, build, tests and local VS Code integration.

## Product validation on December 7, 2026

VS Code 1.149.0 on Windows connected to Ubuntu WSL 2 (kernel
`6.18.58.1-microsoft-standard-WSL2`). The baseline UI extension host ran on Windows and
Home displayed “PowerShell profiles support local desktop windows only.”
The candidate ran in the Linux workspace extension host as UID 1000 with account and
environment home `/home/samerde`. The development copy and the disposable XDG fixture were
under `/home/samerde/.cache/personas-product-test.MOhUab5M`. Test instrumentation supplied
the fixture directory through `XDG_CONFIG_HOME`, recorded the Home DOM, and clicked the same
controls a user sees. The test disabled the stable and preview PowerShell extensions.

- **Runtime discovery off.** The Home DOM contained nine passive rows and no row menus.
  The child-process trace recorded zero PowerShell probes.
- **Runtime discovery on.** The runtime trace recorded bounded `-NoProfile` queries.
  Stable PowerShell 7.6.9 and Preview 7.7.0-preview.5 both reported the same full path that
  Home displayed for Current User / All Hosts,
  `/home/samerde/.cache/personas-product-test.MOhUab5M/fixture/xdg/powershell/profile.ps1`.
  The existing row offered Open and Copy Path. Seven absent files were passive, and the
  VS Code profile symlink into the Windows drive was unavailable and had no actions.
- **Open.** Two Home clicks left a single tab. The Windows UI extension host reported
  `vscode-remote://wsl%2Bubuntu/home/samerde/.cache/personas-product-test.MOhUab5M/fixture/xdg/powershell/profile.ps1`
  and no matching UNC tab. The workspace extension host reported the same path as a
  `file:` URI, as expected for its local filesystem.
- **Copy Path.** Earlier clipboard checks could not read back their own sentinel. In the
  successful rerun, a Windows UI extension host confirmed a different sentinel, Home
  dispatched Copy Path on the verified row, and an independent Windows clipboard read
  matched the selected Linux path exactly. The validation harness never saved earlier
  clipboard contents.
- **Windows regression.** The ordinary local-window integration suite passed on
  VS Code 1.149.0 and 1.101.0. It exercised VS Code Profiles inventory, sidebar
  contributions, effective Git configuration and local profile Open.

## Follow-up

Create, reveal, recoverable Trash, watchers, and linked paths remain separately gated.
A later iteration can explain why a detected PowerShell launcher is unsupported without
changing the set of installations Personas starts.
