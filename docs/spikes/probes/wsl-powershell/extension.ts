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

async function requireUnlinkedLinuxPath(file: string): Promise<void> {
  if (!safeLinuxPath(file)) throw new Error('Windows-mounted or non-Linux path rejected');
  // The input is checked above and any symlink or redirected ancestor is rejected below.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const resolved = await fs.realpath(file);
  if (resolved !== file) throw new Error('Linked path or ancestor rejected');
}

function requireWslHost(context: vscode.ExtensionContext, user: os.UserInfo<string>): void {
  const verified = [
    vscode.env.remoteName === 'wsl', process.platform === 'linux',
    context.extension.extensionKind === vscode.ExtensionKind.Workspace,
    os.release().toLowerCase().includes('wsl2'), user.homedir === process.env.HOME,
  ];
  if (!verified.every(Boolean)) throw new Error('Not a verified WSL 2 workspace host/user');
}

async function observeInventory(user: os.UserInfo<string>, result: Record<string, unknown>): Promise<string> {
  const editions = await discoverPowerShell(undefined, false);
  const edition = editions.find(item => item.edition === 'PowerShell 7');
  const installation = edition?.installations[0];
  if (!edition || !installation) throw new Error('No supported Linux PowerShell installation');
  await requireUnlinkedLinuxPath(installation.executable);
  const probe = await probeInstallation(installation, edition.edition);
  const expected = userProfileDirectory('linux', edition.edition, process.env, user.homedir);
  if (!expected || probe.userDirectory !== expected || edition.userDirectory !== expected) {
    throw new Error('Current-user profile path mismatch');
  }
  await requireUnlinkedLinuxPath(probe.home);
  await requireUnlinkedLinuxPath(expected);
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
  await requireUnlinkedLinuxPath(existing.path);
  return existing.path;
}

async function observeCopyAndOpen(file: string, result: Record<string, unknown>): Promise<void> {
  await vscode.env.clipboard.writeText(file);
  result.copiedPathMatches = await vscode.env.clipboard.readText() === file;
  await new Promise(resolve => setTimeout(resolve, 1000));
  result.copiedPathMatchesAfterDelay = await vscode.env.clipboard.readText() === file;
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(document, {preview:false});
  await new Promise(resolve => setTimeout(resolve, 500));
  result.documentUri = document.uri.toString();
  result.documentFsPath = document.uri.fsPath;
  result.samePathOpenDocuments = vscode.workspace.textDocuments.filter(item =>
    path.normalize(item.uri.fsPath) === path.normalize(file)).map(item => item.uri.toString());
  result.openTabUris = vscode.window.tabGroups.all.flatMap(group => group.tabs).flatMap(tab =>
    tab.input instanceof vscode.TabInputText ? [tab.input.uri.toString()] : []);
}

async function runProbe(context: vscode.ExtensionContext): Promise<void> {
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
    requireWslHost(context, user);
    await observeCopyAndOpen(await observeInventory(user, result), result);
  } catch (error) {
    result.error = String(error);
  }
  const outputDirectory = await fs.mkdtemp('/tmp/personas-issue-182-');
  // The destination is inside a newly created private directory; wx prevents replacement.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  await fs.writeFile(path.join(outputDirectory, 'observation.json'), JSON.stringify(result, null, 2), {flag:'wx',mode:0o600});
  void vscode.window.showInformationMessage('Personas WSL probe wrote its observation file.');
}

// Development-host probe only. It has no create, reveal, delete, or watch action.
export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(vscode.commands.registerCommand('personas.wslProbe.run', () => runProbe(context)));
  void vscode.commands.executeCommand('personas.wslProbe.run');
}
