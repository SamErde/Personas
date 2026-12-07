import * as vscode from 'vscode';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { discoverPowerShell, probeInstallation, userProfileDirectory } from '../../../../src/powershell/discovery';
import { buildProfileLocations } from '../../../../src/powershell/profiles';
import type { ProfileLocation } from '../../../../src/powershell/profiles';

function safeLinuxPath(value: string): boolean {
  return path.posix.isAbsolute(value) && !value.includes('\\')
    && !value.startsWith('/mnt/') && !value.startsWith('/run/desktop/mnt/host/');
}

async function requireUnlinkedLinuxPath(file: string, rootDevice: number): Promise<void> {
  if (!safeLinuxPath(file)) throw new Error('Windows-mounted or non-Linux path rejected');
  // The input is checked above and any symlink or redirected ancestor is rejected below.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const resolved = await fs.realpath(file);
  if (resolved !== file) throw new Error('Linked path or ancestor rejected');
  // WSL Windows-drive mounts retain a different device from the distribution root,
  // even when mounted outside /mnt or bind-mounted beneath the user home.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  if ((await fs.stat(file)).dev !== rootDevice) throw new Error('Non-distribution filesystem rejected');
}

async function inspectWithoutFollowing(location: ProfileLocation, rootDevice: number): Promise<{path: string; scope: string; host: string; state: string}> {
  if (!location.path) throw new Error('Unresolved profile row');
  let stat: Awaited<ReturnType<typeof fs.lstat>>;
  try {
    // The parent is checked before this call; lstat does not follow the final link.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    stat = await fs.lstat(location.path);
  } catch (error) {
    return {path:location.path,scope:location.scope,host:location.host,
      state:(error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'inaccessible'};
  }
  if (stat.dev !== rootDevice) throw new Error('Profile file is on a non-distribution filesystem');
  return {path:location.path,scope:location.scope,host:location.host,
    state:stat.isSymbolicLink() ? 'link-rejected' : stat.isFile() ? 'existing' : 'inaccessible'};
}

function requireWslHost(context: vscode.ExtensionContext, user: os.UserInfo<string>): void {
  const verified = [
    vscode.env.remoteName === 'wsl', process.platform === 'linux',
    context.extension.extensionKind === vscode.ExtensionKind.Workspace,
    os.release().toLowerCase().includes('wsl2'), user.homedir === process.env.HOME,
  ];
  if (!verified.every(Boolean)) throw new Error('Not a verified WSL 2 workspace host/user');
}

async function observeInventory(user: os.UserInfo<string>, rootDevice: number, result: Record<string, unknown>): Promise<string> {
  await requireUnlinkedLinuxPath(user.homedir, rootDevice);
  const editions = await discoverPowerShell(undefined, false);
  const edition = editions.find(item => item.edition === 'PowerShell 7');
  const installation = edition?.installations[0];
  if (!edition || !installation) throw new Error('No supported Linux PowerShell installation');
  if (!installation.home || path.dirname(installation.executable) !== installation.home) {
    throw new Error('PowerShell launcher has no verified native installation home');
  }
  await requireUnlinkedLinuxPath(installation.home, rootDevice);
  await requireUnlinkedLinuxPath(installation.executable, rootDevice);
  await requireUnlinkedLinuxPath(path.join(installation.home, 'System.Management.Automation.dll'), rootDevice);
  const executable = await fs.open(installation.executable, 'r');
  try {
    const header = Buffer.alloc(4);
    if ((await executable.read(header, 0, 4, 0)).bytesRead !== 4 || !header.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) {
      throw new Error('PowerShell launcher is not a native Linux executable');
    }
  } finally {
    await executable.close();
  }
  const probe = await probeInstallation(installation, edition.edition);
  if (probe.home !== installation.home) {
    result.passiveHome = installation.home;
    result.reportedHome = probe.home;
    throw new Error('Passive and reported PowerShell homes differ');
  }
  const expected = userProfileDirectory('linux', edition.edition, process.env, user.homedir);
  if (!expected || probe.userDirectory !== expected || edition.userDirectory !== expected) {
    throw new Error('Current-user profile path mismatch');
  }
  await requireUnlinkedLinuxPath(probe.home, rootDevice);
  await requireUnlinkedLinuxPath(expected, rootDevice);
  edition.userDirectory = probe.userDirectory;
  edition.installations = [installation];
  const locations = buildProfileLocations('linux', [edition]);
  for (const location of locations) {
    if (!location.path) throw new Error('Unresolved profile row');
    await requireUnlinkedLinuxPath(path.dirname(location.path), rootDevice);
  }
  const rows = await Promise.all(locations.map(location => inspectWithoutFollowing(location, rootDevice)));
  const allHosts = rows.find(row => row.scope === 'Current User' && row.host === 'All Hosts');
  if (probe.userProfilePath !== allHosts?.path) throw new Error('Reported full profile path mismatch');
  result.installation = installation;
  result.probe = probe;
  result.rows = rows;
  const existing = rows.find(row => row.state === 'existing' && row.scope === 'Current User'
    && safeLinuxPath(row.path));
  if (!existing) throw new Error('No regular existing current-user profile for open proof');
  await requireUnlinkedLinuxPath(existing.path, rootDevice);
  return existing.path;
}

async function observeCopyAndOpen(file: string, rootDevice: number, result: Record<string, unknown>): Promise<void> {
  try {
    await vscode.env.clipboard.writeText(file);
    result.copiedPathMatches = await vscode.env.clipboard.readText() === file;
    await new Promise(resolve => setTimeout(resolve, 1000));
    result.copiedPathMatchesAfterDelay = await vscode.env.clipboard.readText() === file;
  } catch (error) {
    result.clipboardError = String(error);
  }
  await requireUnlinkedLinuxPath(file, rootDevice);
  if (!(await fs.lstat(file)).isFile()) throw new Error('Profile is no longer a regular file');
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
    const rootDevice = (await fs.stat('/')).dev;
    await observeCopyAndOpen(await observeInventory(user, rootDevice, result), rootDevice, result);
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
