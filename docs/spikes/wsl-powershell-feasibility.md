# WSL 2 Remote PowerShell Profiles feasibility (#182)

**Observed:** 2026-12-07, VS Code 1.149.0 on Windows x64 connected to Ubuntu WSL 2. **Result:** The existing discovery, response validator, and inventory builder ran in a WSL workspace extension host. The probe opened one existing file through VS Code document APIs; it did not exercise the product's guarded open action. Copy-path remains unproven in this setup. No production WSL support or remote file mutation is enabled.

## Method and observation

The development-only probe in [`probes/wsl-powershell`](probes/wsl-powershell) declared `extensionKind: ["workspace"]`. It ran from WSL temporary storage in a VS Code WSL Remote development window. The production `package.json` was not changed. The probe imported the repository's `discoverPowerShell`, `probeInstallation`, and `buildProfileLocations`, then used a no-follow file check so it would not inspect a linked profile target. It required a discovered native ELF launcher and engine assembly in the same verified home, matched that home to PowerShell's reported `$PSHOME`, and rejected profile files on a different filesystem device from the WSL distribution root. This is a conservative check for this connected WSL 2 distribution, not a general mount-type attestation. Its own action set had no create, delete, reveal, or watcher operation. PowerShell was started by the existing bounded `-NoProfile -NonInteractive -OutputFormat XML` probe and its existing response validator.

| Check | Direct observation |
| --- | --- |
| Extension placement | `context.extension.extensionKind = Workspace`, `vscode.env.remoteName = wsl`, `process.platform = linux`, `context.extensionUri = file:///tmp/personas-issue-182-probe`; the effective `personas.powerShellProfiles.allowRuntimeDiscovery` setting in the latest run was `false` |
| Connected user | WSL 2 kernel `6.18.58.1-microsoft-standard-WSL2`, UID `1000`, passwd home and `HOME` both `/home/samerde` |
| PowerShell | Linux candidate `/opt/microsoft/powershell/7/pwsh`; reported `$PSHOME = /opt/microsoft/powershell/7` and `$PROFILE.CurrentUserAllHosts = /home/samerde/.config/powershell/profile.ps1`; the full profile path matched the built All Hosts row |
| Inventory | Six rows for that installation; the existing current-user All Hosts file was found at the reported path; no Windows profile path appeared |
| Open existing | `openTextDocument(Uri.file(...))` and `showTextDocument` succeeded. In the remote extension host, the document and plain-text tab URI were `file:///home/samerde/.config/powershell/profile.ps1`; one matching open document and one matching plain-text tab were observed. The local UI's URI representation and possible UNC aliases were not captured, so duplicate detection is unverified. |
| Copy path | In earlier runs, `vscode.env.clipboard.writeText(path)` resolved, but immediate and one-second `readText()` comparisons both failed; a separate Windows clipboard read found length zero. In the latest run the clipboard already contained the path, so the probe skipped the write proof and recorded `clipboardPreflight = already-matched`. Copy-path is **unproven**. |

The first launch supplied a development path from Windows and did not activate the probe. Starting the development extension from the WSL side with a WSL-local path activated it in the remote extension host. The observations above were reproduced with stable and preview PowerShell extensions disabled in the test window at 2026-12-07 14:08 UTC. The latest output was read from the private `/tmp/personas-issue-182-ZjaZin/observation.json` in that WSL instance. The research query ran directly regardless of the product's runtime-discovery setting; the latest recorded effective setting was `false`.

## Design result and remaining gates

The host-placement result refutes a claim that PowerShell code cannot run in the connected WSL host at all. A single extension entry point with workspace preference might be viable if the other three areas remain unavailable in remote windows and ordinary local windows continue to work. That product design has not been exercised. Keeping those areas active locally in the *same* WSL window would require a companion extension or local/remote bridge, which #182 excludes from its smallest solution.

The minimum success case is not met: copy-path remains unproven, the existing PowerShell webview inventory was not rendered in the WSL host, and the local UI document URI was not captured. Do not change production `extensionKind` or remove the remote guard from `PowerShellController` on this evidence. In particular, deleting the guard would also expose create-on-open, reveal, Trash, watchers, and reconciliation. A future read-only implementation must verify user and probe-path agreement before publishing actionable rows; the current service paints passive rows before its background probes settle.

Create, reveal, watching, symlink handling, and recoverable Trash remain unavailable remotely. Before any of those are proposed, verify the specific action in a disposable WSL Remote window: creation without a symlink or path race; reveal targeting the connected distribution; watcher recovery through file and directory replacement; rejection of links into Windows mounts and ambiguous targets; and link-only, recoverable Trash behavior. A successful open of one regular file proves none of these mutations.

Continue #182 only after the copy-path behavior is explained and the existing view is tested in the remote host with a host-side read-only allowlist. Record the remote and local view behavior, a local UI URI, and a local-window regression run before deciding on a production manifest change. WSL 1, SSH, dev containers, and local browsing of distributions remain out of scope.

## Local-window regression

In the issue worktree, `npm run lint` and `npm run build` passed, and `npm test` passed 611 tests with 21 skipped. `npm run test:integration:prebuilt` passed against sandboxed VS Code 1.149.0 and 1.101.0 Windows x64 hosts, including Home view contributions, effective Git configuration, and opening a disposable PowerShell profile. The minimum-engine Git test needed an active-editor wait, tracked in [#205](https://github.com/SamErde/Personas/issues/205); it then passed locally and in hosted Windows CI. This is local-window evidence, not a WSL production-view test.
