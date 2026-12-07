# WSL 2 workspace-host probe

This is a development-only extension for #182. It imports Personas' existing PowerShell discovery and response validator, opens an existing regular current-user profile, and records clipboard and document-URI observations in a private `/tmp/personas-issue-182-*/observation.json` file. It has no create, delete, reveal, or watch action. It writes no profile file. Its direct `-NoProfile` query is research instrumentation and does not follow the product setting, which it records separately.

Before launching PowerShell by path, the probe requires the launcher, engine assembly, and every installation-path ancestor from `/` down to be on the distribution filesystem, root-owned, and not writable by group or other users. This prevents an ordinary WSL user from replacing the checked executable before the bounded query starts. These checks do not attest every startup dependency: run the command only when you trust the selected WSL PowerShell installation and its runtime. User-owned PowerShell installations are intentionally excluded from this probe.
The child process receives the verified `HOME`, `POWERSHELL_TELEMETRY_OPTOUT=1`, and an optional canonical, no-follow, distribution-local `XDG_CONFIG_HOME`; it does not inherit loader or PowerShell runtime overrides from the extension host. The environment map is frozen so a Node runtime that attempts to add its own inherited variables stops the query instead. The existing five-second timeout and output limit still apply.

From the repository root, build `extension.js` with:

```sh
node -e "require('esbuild').buildSync({entryPoints:['docs/spikes/probes/wsl-powershell/extension.ts'],outfile:'docs/spikes/probes/wsl-powershell/extension.js',bundle:true,platform:'node',format:'cjs',external:['vscode']})"
```

From a standalone terminal in the **connected WSL distribution**, run the following commands with the repository root as the working directory. The source files must be accessible in WSL. `mktemp -d` creates a new private directory, and the exact resulting path is passed to VS Code. Do not launch this example from VS Code's integrated WSL terminal, whose open request can drop the development and extension-disable flags.

```sh
probe_dir="$(mktemp -d /tmp/personas-issue-182-probe.XXXXXXXX)"
cp docs/spikes/probes/wsl-powershell/package.json docs/spikes/probes/wsl-powershell/extension.js "$probe_dir/"
code --new-window --disable-extension ms-vscode.PowerShell --disable-extension ms-vscode.powershell-preview --extensionDevelopmentPath="$probe_dir" "$HOME"
```

Disabling stable and preview PowerShell extensions in this test window is a prerequisite: opening a `.ps1` document could otherwise activate one and run a separate session with profile loading. After the WSL window opens, run **Run Personas WSL PowerShell Probe** from the Command Palette; activation alone does not launch PowerShell. The probe also stops before any clipboard or open action if either extension is visible to its host. Check that the window is actually connected to WSL before using the output. Read the JSON in WSL; do not infer host placement from a command-line PowerShell run.

The probe reports its observation file path in a VS Code notification. In WSL, `find /tmp -maxdepth 2 -path '/tmp/personas-issue-182-*/observation.json'` locates observation files from recent runs.

The probe's clipboard operation changes the current clipboard to the profile path when it succeeds. Do not run it with a sensitive clipboard value you need to retain. If the clipboard already contains the path or cannot be read, the probe leaves copy-path unverified without recording the prior contents. The explicit command runs the probe once and writes one observation file.
