import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { discoverPowerShell, probeInstallation, runFile, userProfileDirectory } from './discovery';
import { buildProfileLocations, type EditionInfo, type Installation, type PowerShellInventory, type ProfileRow } from './profiles';

class LinkedProfilePath extends Error {}

const windowsMountRoots = ['/mnt', '/run/desktop/mnt/host'];

function isDistributionPath(file: string): boolean {
  return file.startsWith('/') && file === path.posix.normalize(file) && !file.includes('\\')
    && !windowsMountRoots.some(root => file === root || file.startsWith(root + '/'));
}

function requireSystemOwner(info: {uid: number; mode: number}): void {
  if (info.uid !== 0 || (info.mode & 0o022) !== 0) {
    throw new Error('PowerShell installation must be system-owned');
  }
}

async function checkedPath(file: string, device: number, directory: boolean, trusted = false): Promise<void> {
  if (!isDistributionPath(file)) throw new Error('Expected a canonical path on the WSL distribution filesystem');
  let current = '/';
  for (const part of ['', ...file.split('/').filter(Boolean)]) {
    current = path.posix.join(current, part);
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const info = await fs.lstat(current);
    if (info.isSymbolicLink()) throw new LinkedProfilePath('Linked paths are unavailable in WSL.');
    if (info.dev !== device || !(current === file && !directory ? info.isFile() : info.isDirectory())) {
      throw new Error('Linked, mounted, or unsupported path');
    }
    if (trusted) requireSystemOwner(info);
  }
}

export async function inspectWslRow(row: ProfileRow, device: number): Promise<ProfileRow> {
  if (!row.path) return row;
  try {
    await checkedPath(row.path, device, false);
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await fs.access(row.path, constants.R_OK);
    return {...row, state:'existing'};
  } catch (error) {
    if (error instanceof LinkedProfilePath) return {...row, state:'linked'};
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {...row, state:'missing'};
    return {...row, state:'inaccessible', detail:String(error)};
  }
}

async function verifyInstallation(installation: Installation, device: number): Promise<void> {
  const {home, executable} = installation;
  if (!home || path.posix.dirname(executable) !== home) throw new Error('Unresolved Linux installation');
  await checkedPath(path.posix.join(home, 'System.Management.Automation.dll'), device, false, true);
  await checkedPath(executable, device, false, true);
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const file = await fs.open(executable, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const magic = Buffer.alloc(4);
    await file.read(magic, 0, magic.length, 0);
    if (!magic.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) throw new Error('Expected a Linux ELF launcher');
  } finally {
    await file.close();
  }
}

async function wslRuntimeEnvironment(): Promise<{env: NodeJS.ProcessEnv; homedir: string; device: number}> {
  const {homedir} = os.userInfo();
  if (homedir !== process.env.HOME) throw new Error('Connected Linux home does not match the account home');
  const device = (await fs.stat('/')).dev;
  await checkedPath(homedir, device, true);
  const env: NodeJS.ProcessEnv = Object.assign(Object.create(null), {
    HOME: homedir, POWERSHELL_TELEMETRY_OPTOUT: '1',
  });
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg) {
    try {
      await checkedPath(xdg, device, true);
    } catch (error) {
      // An uncreated directory still has a candidate path. Its existing ancestors were checked.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    env.XDG_CONFIG_HOME = xdg;
  }
  return {env:Object.freeze(env), homedir, device};
}

async function discoverWslEdition(device: number): Promise<EditionInfo> {
  const [edition] = await discoverPowerShell(undefined, false);
  if (!edition) return {edition:'PowerShell 7', installations:[]};
  const installations: Installation[] = [];
  for (const installation of edition.installations) {
    try {
      await verifyInstallation(installation, device);
      installations.push(installation);
    } catch {
      // Omit installations outside the supported native Linux layouts.
    }
  }
  return {...edition, installations};
}

async function verifyReportedPaths(
  edition: EditionInfo, userDirectory: string, device: number, env: NodeJS.ProcessEnv, canProbe: () => boolean,
): Promise<Set<string>> {
  const verified = new Set<string>();
  const expectedProfile = path.posix.join(userDirectory, 'profile.ps1');
  for (const installation of edition.installations) {
    if (!canProbe()) break;
    try {
      const reported = await probeInstallation(installation, edition.edition, async (executable, args) => {
        await verifyInstallation(installation, device);
        if (!canProbe()) throw new Error('Runtime discovery was revoked');
        return runFile(executable, args, env);
      });
      if (reported.home === installation.home && reported.userDirectory === userDirectory
        && reported.userProfilePath === expectedProfile) {
        verified.add(installation.id);
      }
    } catch {
      // Keep rows passive if the installation cannot report validated profile paths.
    }
  }
  return verified;
}

export async function discoverWslProfiles(
  generation: number,
  canProbe: () => boolean,
  publish: (inventory: PowerShellInventory, device: number) => void,
): Promise<void> {
  const {env, homedir, device} = await wslRuntimeEnvironment();
  const edition = await discoverWslEdition(device);
  const available = edition.installations.length > 0;
  const userDirectory = available ? userProfileDirectory('linux', edition.edition, env, homedir) : undefined;
  const initial = {
    ...edition,
    userDirectory,
    resolving:available && canProbe(),
    reason:available ? undefined : 'No supported system PowerShell installation found.',
  };
  const rows = await Promise.all(buildProfileLocations('linux', [initial])
    .map(location => inspectWslRow({...location, readOnly:true, state:'unresolved', actions:[]}, device)));
  publish({editions:[initial], rows, wsl:true}, device);
  if (!userDirectory || !canProbe()) return;

  const verified = await verifyReportedPaths(edition, userDirectory, device, env, canProbe);
  if (!canProbe()) return;
  const userPathsVerified = verified.size === edition.installations.length;
  const reason = userPathsVerified ? undefined : 'Some PowerShell profile paths could not be verified.';
  const settled = await Promise.all(rows.map(async row => {
    const current = await inspectWslRow(row, device);
    const agreed = current.installation ? verified.has(current.installation) : userPathsVerified;
    return current.state === 'existing' && agreed
      ? {...current, actions:['open', 'copy'] as ProfileRow['actions'], generation} : current;
  }));
  publish({editions:[{...initial, resolving:false, reason}], rows:settled, wsl:true}, device);
}
