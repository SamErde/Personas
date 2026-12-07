import * as vscode from 'vscode';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { discoverPowerShell, probeInstallation, userProfileDirectory } from '../../../../src/powershell/discovery';
import { buildProfileLocations } from '../../../../src/powershell/profiles';
import { inspectProfile } from '../../../../src/powershell/files';

function safeLinuxPath(value: string): boolean {
  return path.posix.isAbsolute(value) && !value.includes('\\')
    && !value.startsWith('/mnt/') && !value.startsWith('/run/desktop/mnt/host/');
}

// Development-host probe only. It has no create, reveal, delete, or watch action.
export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(vscode.commands.registerCommand('personas.wslProbe.run', async () => {
    const user = os.userInfo();
    const result: Record<string, unknown> = {
      time: new Date().toISOString(),
      extensionHost: context.extension.extensionKind === vscode.ExtensionKind.Workspace ? 'workspace' : 'ui',
      remoteName: vscode.env.remoteName,
      platform: process.platform,
      release: os.release(),
      uid: user.uid,
      userHome: user.homedir,
      envHome: process.env.HOME,
      xdgConfigHome: process.env.XDG_CONFIG_HOME,
      extensionUri: context.extensionUri.toString(),
      allowRuntimeDiscoverySetting: vscode.workspace.getConfiguration('personas.powerShellProfiles')
        .get<boolean>('allowRuntimeDiscovery', true),
    };
    try {
      if (vscode.env.remoteName !== 'wsl' || process.platform !== 'linux'
          || context.extension.extensionKind !== vscode.ExtensionKind.Workspace
          || !os.release().toLowerCase().includes('wsl2')
          || user.homedir !== process.env.HOME) throw new Error('Not a verified WSL 2 workspace host/user');
      const editions = await discoverPowerShell(undefined, false);
      const edition = editions.find(item => item.edition === 'PowerShell 7');
      const installation = edition?.installations[0];
      if (!edition || !installation) throw new Error('No supported Linux PowerShell installation');
      const executableRealPath = await fs.realpath(installation.executable);
      if (!safeLinuxPath(installation.executable) || !safeLinuxPath(executableRealPath)
          || installation.executable !== executableRealPath) throw new Error('Interop or linked executable rejected');
      const probe = await probeInstallation(installation, edition.edition);
      const expected = userProfileDirectory('linux', edition.edition, process.env, user.homedir);
      if (!expected || probe.userDirectory !== expected || edition.userDirectory !== expected
          || !safeLinuxPath(probe.home) || !safeLinuxPath(expected)
          || await fs.realpath(probe.home) !== probe.home
          || await fs.realpath(expected) !== expected) throw new Error('Current-user or installation path mismatch');
      installation.home = probe.home;
      edition.userDirectory = probe.userDirectory;
      edition.installations = [installation];
      const rows = await Promise.all(buildProfileLocations('linux', [edition]).map(inspectProfile));
      result.installation = installation;
      result.probe = probe;
      result.rows = rows.map(row => ({scope:row.scope,host:row.host,path:row.path,state:row.state,target:row.target}));
      const existing = rows.find(row => row.state === 'existing' && !row.target && row.scope === 'Current User'
        && row.path && safeLinuxPath(row.path));
      if (!existing?.path) throw new Error('No regular existing current-user profile for open proof');
      if (await fs.realpath(existing.path) !== existing.path) throw new Error('Linked profile or ancestor rejected');
      await vscode.env.clipboard.writeText(existing.path);
      result.copiedPathMatches = await vscode.env.clipboard.readText() === existing.path;
      await new Promise(resolve => setTimeout(resolve, 1000));
      result.copiedPathMatchesAfterDelay = await vscode.env.clipboard.readText() === existing.path;
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(existing.path));
      await vscode.window.showTextDocument(document, {preview:false});
      await new Promise(resolve => setTimeout(resolve, 500));
      result.documentUri = document.uri.toString();
      result.documentFsPath = document.uri.fsPath;
      result.samePathOpenDocuments = vscode.workspace.textDocuments.filter(item =>
        path.normalize(item.uri.fsPath) === path.normalize(existing.path)).map(item => item.uri.toString());
      result.openTabUris = vscode.window.tabGroups.all.flatMap(group => group.tabs).flatMap(tab =>
        tab.input instanceof vscode.TabInputText ? [tab.input.uri.toString()] : []);
    } catch (error) {
      result.error = String(error);
    }
    const outputDirectory = await fs.mkdtemp('/tmp/personas-issue-182-');
    await fs.writeFile(path.join(outputDirectory, 'observation.json'), JSON.stringify(result, null, 2), {flag:'wx',mode:0o600});
    void vscode.window.showInformationMessage('Personas WSL probe wrote its observation file.');
  }));
  void vscode.commands.executeCommand('personas.wslProbe.run');
}
