import * as vscode from 'vscode';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import { discoverPowerShell, probeInstallation, runFile, userProfileDirectory } from '../../../../src/powershell/discovery';
import { buildProfileLocations } from '../../../../src/powershell/profiles';
import type { Installation, ProfileLocation } from '../../../../src/powershell/profiles';

// Linux O_PATH is not named by node:fs; this probe runs only in a verified WSL 2 Linux host.
const O_PATH = 0o10000000;

function safeLinuxPath(value: string): boolean {
  // Absolute Linux path, with no backslash or known Windows-drive mount prefix.
  return /^\/(?!mnt\/|run\/desktop\/mnt\/host\/)[^\\]*$/.test(value);
}

async function requireUnlinkedLinuxPath(file: string, rootDevice: number): Promise<void> {
  assert.ok(safeLinuxPath(file), 'Windows-mounted or non-Linux path rejected');
  // The input is checked above and any symlink or redirected ancestor is rejected below.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const resolved = await fs.realpath(file);
  assert.equal(resolved, file, 'Linked path or ancestor rejected');
  // WSL Windows-drive mounts retain a different device from the distribution root,
  // even when mounted outside /mnt or bind-mounted beneath the user home.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  assert.equal((await fs.stat(file)).dev, rootDevice, 'Non-distribution filesystem rejected');
}

async function requireTrustedInstallationPath(file: string, rootDevice: number, directory: boolean): Promise<void> {
  await requireUnlinkedLinuxPath(file, rootDevice);
  let current = '/';
  for (const segment of ['', ...file.split('/').filter(Boolean)]) {
    current = path.join(current, segment);
    // Check ancestors from the root down before trusting a child pathname for execution.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const metadata = await fs.open(current, O_PATH | fsConstants.O_NOFOLLOW);
    try {
      const inspected = await metadata.stat();
      assert.equal(inspected.dev, rootDevice, 'PowerShell installation is off the distribution filesystem');
      assert.equal(inspected.uid, 0, 'PowerShell installation has an untrusted owner');
      assert.equal(inspected.mode & 0o022, 0, 'PowerShell installation is writable by an untrusted user');
      assert.ok(current === file && !directory ? inspected.isFile() : inspected.isDirectory(),
        'PowerShell installation has an unexpected file type or link');
    } finally {
      await metadata.close();
    }
  }
}

async function inspectLinuxDirectory(directory: string, rootDevice: number): Promise<'existing' | 'missing'> {
  assert.ok(safeLinuxPath(directory), 'Windows-mounted or non-Linux directory rejected');
  let current = '/';
  for (const segment of directory.split('/').filter(Boolean)) {
    current = path.join(current, segment);
    let metadata: Awaited<ReturnType<typeof fs.open>>;
    try {
      // Metadata-only inspection distinguishes an absent component from a dangling link.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      metadata = await fs.open(current, O_PATH | fsConstants.O_NOFOLLOW);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'missing';
      throw error;
    }
    try {
      const inspected = await metadata.stat();
      assert.ok(inspected.isDirectory() && inspected.dev === rootDevice,
        'Linked, non-directory, or non-distribution profile ancestor rejected');
    } finally {
      await metadata.close();
    }
  }
  return 'existing';
}

async function inspectWithoutFollowing(location: ProfileLocation, rootDevice: number): Promise<{path: string; scope: string; host: string; state: string}> {
  assert.ok(location.path, 'Unresolved profile row');
  const row = {path:location.path,scope:location.scope,host:location.host};
  let metadata: Awaited<ReturnType<typeof fs.open>>;
  try {
    // A metadata-only descriptor cannot read a FIFO, device node, or other mounted file.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    metadata = await fs.open(location.path, O_PATH | fsConstants.O_NOFOLLOW);
  } catch (error) {
    return {...row,state:(error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'inaccessible'};
  }
  try {
    const inspected = await metadata.stat();
    assert.equal(inspected.dev, rootDevice, 'Profile file is on a non-distribution filesystem');
    if (inspected.isSymbolicLink()) return {...row,state:'link-rejected'};
    if (!inspected.isFile()) return {...row,state:'inaccessible'};
    try {
      // /proc/self/fd keeps the checked inode pinned while read access is tested.
      const readable = await fs.open(`/proc/self/fd/${metadata.fd}`, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK);
      try {
        const opened = await readable.stat();
        return {...row,state:opened.dev === inspected.dev && opened.ino === inspected.ino ? 'existing' : 'inaccessible'};
      } finally {
        await readable.close();
      }
    } catch {
      return {...row,state:'inaccessible'};
    }
  } finally {
    await metadata.close();
  }
}

function requireWslHost(context: vscode.ExtensionContext, user: os.UserInfo<string>): void {
  const verified = [
    vscode.env.remoteName === 'wsl', process.platform === 'linux',
    context.extension.extensionKind === vscode.ExtensionKind.Workspace,
    os.release().toLowerCase().includes('wsl2'), user.homedir === process.env.HOME,
  ];
  assert.ok(verified.every(Boolean), 'Not a verified WSL 2 workspace host/user');
}

async function requireNativeInstallation(installation: Installation, rootDevice: number): Promise<void> {
  assert.ok(installation.home, 'PowerShell launcher has no verified native installation home');
  const home = installation.home;
  assert.equal(path.dirname(installation.executable), home, 'PowerShell launcher has no verified native installation home');
  await requireTrustedInstallationPath(home, rootDevice, true);
  await requireTrustedInstallationPath(path.join(home, 'System.Management.Automation.dll'), rootDevice, false);
  await requireTrustedInstallationPath(installation.executable, rootDevice, false);
  // Pin the launcher before testing its header; a replaced FIFO cannot block this read.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const metadata = await fs.open(installation.executable, O_PATH | fsConstants.O_NOFOLLOW);
  try {
    const inspected = await metadata.stat();
    assert.ok(inspected.isFile() && inspected.dev === rootDevice, 'PowerShell launcher is not a local regular file');
    const executable = await fs.open(`/proc/self/fd/${metadata.fd}`, fsConstants.O_RDONLY | fsConstants.O_NONBLOCK);
    try {
      const opened = await executable.stat();
      assert.equal(opened.dev, inspected.dev, 'PowerShell launcher changed during inspection');
      assert.equal(opened.ino, inspected.ino, 'PowerShell launcher changed during inspection');
      const header = Buffer.alloc(4);
      await executable.read(header, 0, 4, 0);
      assert.ok(header.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46])), 'PowerShell launcher is not a native Linux executable');
    } finally {
      await executable.close();
    }
  } finally {
    await metadata.close();
  }
}

async function observeInventory(user: os.UserInfo<string>, rootDevice: number, result: Record<string, unknown>): Promise<string> {
  await requireUnlinkedLinuxPath(user.homedir, rootDevice);
  // Do not pass loader or runtime overrides from the extension host into this research query.
  const childEnv: NodeJS.ProcessEnv = Object.create(null);
  childEnv.HOME = user.homedir;
  childEnv.POWERSHELL_TELEMETRY_OPTOUT = '1';
  const xdgConfigHome = process.env.XDG_CONFIG_HOME;
  if (xdgConfigHome) {
    assert.equal(path.posix.normalize(xdgConfigHome), xdgConfigHome, 'Non-canonical XDG_CONFIG_HOME rejected');
    await inspectLinuxDirectory(xdgConfigHome, rootDevice);
    childEnv.XDG_CONFIG_HOME = xdgConfigHome;
  }
  // Node may otherwise add NODE_V8_COVERAGE or permission flags despite an explicit env.
  Object.freeze(childEnv);
  const editions = await discoverPowerShell(undefined, false);
  const edition = editions.find(item => item.edition === 'PowerShell 7');
  assert.ok(edition, 'No supported Linux PowerShell edition');
  result.discoveryReason = edition.reason;
  const rejectedLaunchers: {executable: string; passiveHome?: string; reportedHome?: string; reason: string}[] = [];
  result.rejectedLaunchers = rejectedLaunchers;
  let accepted: {installation: Installation; probe: Awaited<ReturnType<typeof probeInstallation>>;
    rows: Awaited<ReturnType<typeof inspectWithoutFollowing>>[]} | undefined;
  const expected = userProfileDirectory('linux', edition.edition, childEnv, user.homedir);
  for (const candidate of edition.installations) {
    let reportedHome: string | undefined;
    try {
      await requireNativeInstallation(candidate, rootDevice);
      const response = await probeInstallation(candidate, edition.edition,
        (executable, args) => runFile(executable, args, childEnv));
      reportedHome = response.home;
      assert.equal(response.home, candidate.home, 'Passive and reported PowerShell homes differ');
      assert.ok(expected, 'Current-user profile path mismatch');
      assert.equal(response.userDirectory, expected, 'Current-user profile path mismatch');
      assert.equal(edition.userDirectory, expected, 'Current-user profile path mismatch');
      assert.equal(response.userProfilePath, path.join(expected, 'profile.ps1'), 'Reported full profile path mismatch');
      await requireUnlinkedLinuxPath(response.home, rootDevice);
      const userDirectoryState = await inspectLinuxDirectory(expected, rootDevice);
      const locations = buildProfileLocations('linux', [{...edition,userDirectory:response.userDirectory,installations:[candidate]}]);
      const candidateRows = await Promise.all(locations.map(async location => {
        assert.ok(location.path, 'Unresolved profile row');
        if (location.scope === 'Current User' && userDirectoryState === 'missing') {
          return {path:location.path,scope:location.scope,host:location.host,state:'missing'};
        }
        await requireUnlinkedLinuxPath(path.dirname(location.path), rootDevice);
        return inspectWithoutFollowing(location, rootDevice);
      }));
      const allHosts = candidateRows.find(row => row.scope === 'Current User' && row.host === 'All Hosts');
      assert.equal(response.userProfilePath, allHosts?.path, 'Reported full profile path mismatch');
      accepted = {installation:candidate,probe:response,rows:candidateRows};
      break;
    } catch (error) {
      rejectedLaunchers.push({executable:candidate.executable,passiveHome:candidate.home,reportedHome,reason:String(error)});
    }
  }
  assert.ok(accepted, 'No verified native Linux PowerShell installation');
  result.installation = accepted.installation;
  result.probe = accepted.probe;
  result.rows = accepted.rows;
  const existing = accepted.rows.find(row => [row.state === 'existing', row.scope === 'Current User',
    safeLinuxPath(row.path)].every(Boolean));
  assert.ok(existing, 'No regular existing current-user profile for open proof');
  await requireUnlinkedLinuxPath(existing.path, rootDevice);
  return existing.path;
}

async function observeCopyAndOpen(file: string, rootDevice: number, result: Record<string, unknown>): Promise<void> {
  assert.ok(!['ms-vscode.PowerShell', 'ms-vscode.powershell-preview'].some(id => vscode.extensions.getExtension(id)),
    'Disable stable and preview PowerShell extensions in this WSL test window');
  try {
    const previous = await vscode.env.clipboard.readText();
    if (previous === file) {
      result.clipboardPreflight = 'already-matched';
    } else {
      await vscode.env.clipboard.writeText(file);
      result.copiedPathMatches = await vscode.env.clipboard.readText() === file;
      await new Promise(resolve => setTimeout(resolve, 1000));
      result.copiedPathMatchesAfterDelay = await vscode.env.clipboard.readText() === file;
    }
  } catch (error) {
    result.clipboardError = String(error);
  }
  await requireUnlinkedLinuxPath(file, rootDevice);
  assert.ok((await fs.lstat(file)).isFile(), 'Profile is no longer a regular file');
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(document, {preview:false});
  await new Promise(resolve => setTimeout(resolve, 500));
  result.documentUri = document.uri.toString();
  result.documentFsPath = document.uri.fsPath;
  const selectedPath = path.normalize(file);
  result.samePathOpenDocuments = vscode.workspace.textDocuments.filter(item =>
    path.normalize(item.uri.fsPath) === selectedPath).map(item => item.uri.with({query:'',fragment:''}).toString());
  result.openTabUris = vscode.window.tabGroups.all.flatMap(group => group.tabs)
    .filter(tab => tab.input instanceof vscode.TabInputText && path.normalize(tab.input.uri.fsPath) === selectedPath)
    .map(tab => (tab.input as vscode.TabInputText).uri.with({query:'',fragment:''}).toString());
}

async function runProbe(context: vscode.ExtensionContext): Promise<void> {
  const user = os.userInfo();
  try {
    requireWslHost(context, user);
  } catch (error) {
    void vscode.window.showErrorMessage(`Personas WSL probe stopped: ${String(error)}`);
    return;
  }
  const result: Record<string, unknown> = {
    time: new Date().toISOString(),
    extensionHost: 'workspace',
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
    const rootDevice = (await fs.stat('/')).dev;
    await observeCopyAndOpen(await observeInventory(user, rootDevice, result), rootDevice, result);
  } catch (error) {
    result.error = String(error);
  }
  const outputDirectory = await fs.mkdtemp('/tmp/personas-issue-182-');
  // The destination is inside a newly created private directory; wx prevents replacement.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  await fs.writeFile(path.join(outputDirectory, 'observation.json'), JSON.stringify(result, null, 2), {flag:'wx',mode:0o600});
  void vscode.window.showInformationMessage(`Personas WSL probe wrote ${outputDirectory}/observation.json`);
}

// Development-host probe only. It has no create, reveal, delete, or watch action.
export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(vscode.commands.registerCommand('personas.wslProbe.run', () => runProbe(context)));
  void vscode.commands.executeCommand('personas.wslProbe.run');
}
