# Issue #182: WSL 2 PowerShell Profiles feasibility

**Status:** Initial research stopped short of proving copy-path and the product view. See the [observed findings](../spikes/wsl-powershell-feasibility.md); #182 remains open. The remaining steps below are conditional, not completed evidence.

## Decision to make

Determine whether the connected WSL 2 Remote window can host the existing PowerShell Profiles slice for its current Linux user while VS Code Profiles, the Extension Matrix, and Git Configuration remain local-window-only. This is a research gate, not permission to ship remote file mutations.

## Current design boundary

Personas declares `extensionKind: ["ui"]`, so VS Code runs its single extension entry point in the local UI host in a WSL Remote window. `PowerShellController` rejects remote windows before discovery or actions. Changing the production manifest to prefer `workspace` would move the entire entry point, not just PowerShell Profiles. The other surfaces could remain *unavailable* in remote windows behind their existing guards, while local windows continue to run in their local extension host. The spike must prove that interpretation before any production manifest change. Keeping those surfaces active in the local host of the same WSL window would require a companion extension or bridge and would trigger the stop rule.

VS Code documents one selected extension host per extension and permits a temporary `remote.extensionKind` override for testing. Source: https://code.visualstudio.com/api/advanced-topics/remote-extensions and https://code.visualstudio.com/api/advanced-topics/extension-host.

## Spike design

1. First run a separate development-only workspace extension that imports the existing PowerShell slice to establish host, path, clipboard, and document behavior. If those checks pass, force a development copy of Personas into the WSL workspace extension host with `remote.extensionKind` and test the actual view. Do not commit a production manifest change or alter the normal installed extension.
2. Record the selected extension host, `vscode.env.remoteName`, platform, HOME, effective runtime-discovery setting, extension URI, and a document URI opened from an existing WSL PowerShell profile. Record the connected Linux user's UID and passwd home inside that window, without scanning installed distributions from the normal Windows window.
3. Use the existing bounded `-NoProfile` probe and response validator. Compare its `$PSHOME` and `$PROFILE.CurrentUserAllHosts` with the connected user's home/XDG environment and passive discovery. Treat the initial passive rows as provisional: withhold copy/open until the settled probe agrees, or report the unproven path rather than acting on it. Check inventory, copy-path, and opening an existing file, including one remote document identity and no UNC duplicate. Keep candidate discovery Linux-only and reject any interop executable or Windows path.
4. Apply a host-side allowlist for refresh, copy-path, and open-existing-file during the spike. Reject remote symlink rows and resolved targets, including links into `/mnt/c`, before copy/open. Disable create-on-open, delete, reveal, watchers, and reconciliation before remote actions become reachable; hiding controls in the webview is insufficient. Record the separate evidence needed before each unavailable behavior could be enabled.
5. Run local-window lint, tests, build, and VS Code integration checks. Observe a real WSL Remote VS Code run to prove host placement and document identity and to confirm VS Code Profiles, the Extension Matrix, and Git Configuration remain unavailable there; command-line PowerShell alone is not that proof.

## Acceptance and stop rule

The minimum success case is a correctly isolated WSL-user inventory with working copy-path and open-existing-file actions, with the other three surfaces remaining local-window-only. If a production solution needs a companion extension or local/remote command bridge, or if identity, path, or document identity cannot be proved, stop and report the evidence and gap under #182. Do not broaden support to WSL 1, SSH, containers, or local browsing of distributions. A research-only PR may preserve the probe and findings without claiming WSL support.
