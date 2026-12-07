import * as fs from 'node:fs/promises';
import { constants } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { discoverPowerShell, probeInstallation, runFile, userProfileDirectory } from './discovery';
import { buildProfileLocations, type Installation, type PowerShellInventory, type ProfileRow } from './profiles';

async function checkedPath(file: string, device: number, directory: boolean, trusted = false): Promise<void> {
  if (!file.startsWith('/') || file !== path.posix.normalize(file) || file.includes('\\')
    || /^\/(mnt|run\/desktop\/mnt\/host)(\/|$)/.test(file)) {
    throw new Error('Expected a canonical path on the WSL distribution filesystem');
  }
  let current = '/';
  for (const part of ['', ...file.split('/').filter(Boolean)]) {
    current = path.posix.join(current, part);
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const info = await fs.lstat(current);
    if (info.dev !== device || !(current === file && !directory ? info.isFile() : info.isDirectory())) {
      throw new Error('Linked, mounted, or unsupported path');
    }
    if (trusted && (info.uid !== 0 || (info.mode & 0o022) !== 0)) {
      throw new Error('PowerShell installation must be system-owned');
    }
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

export async function discoverWslProfiles(
  generation: number,
  canProbe: () => boolean,
  publish: (inventory: PowerShellInventory, device: number) => void,
): Promise<void> {
  const {homedir} = os.userInfo();
  if (homedir !== process.env.HOME) throw new Error('Connected Linux home does not match the account home');
  const device = (await fs.stat('/')).dev;
  await checkedPath(homedir, device, true);
  const env: NodeJS.ProcessEnv = Object.assign(Object.create(null), {
    HOME: homedir, POWERSHELL_TELEMETRY_OPTOUT: '1',
  });
  if (process.env.XDG_CONFIG_HOME) {
    try {
      await checkedPath(process.env.XDG_CONFIG_HOME, device, true);
    } catch (error) {
      // An uncreated directory still has a candidate path. Its existing ancestors were checked.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    env.XDG_CONFIG_HOME = process.env.XDG_CONFIG_HOME;
  }
  Object.freeze(env);

  const editions = await discoverPowerShell(undefined, false);
  const edition = editions[0]!;
  const candidates = await Promise.all(edition.installations.map(async installation => {
    try {
      await verifyInstallation(installation, device);
      return installation;
    } catch {
      return undefined;
    }
  }));
  edition.installations = candidates.filter(installation => installation !== undefined);
  edition.userDirectory = edition.installations.length
    ? userProfileDirectory('linux', edition.edition, env, homedir) : undefined;
  const rows = await Promise.all(buildProfileLocations('linux', editions)
    .map(location => inspectWslRow({...location, readOnly:true, state:'unresolved', actions:[]}, device)));
  const available = edition.installations.length > 0;
  const initial = {
    ...edition,
    resolving:available && canProbe(),
    reason:available ? undefined : 'No supported system PowerShell installation found.',
  };
  publish({editions:[initial], rows, wsl:true}, device);
  if (!available || !canProbe()) return;

  const verified = new Set<string>();
  for (const installation of edition.installations) {
    if (!canProbe()) return;
    try {
      const reported = await probeInstallation(installation, edition.edition, async (executable, args) => {
        await verifyInstallation(installation, device);
        if (!canProbe()) throw new Error('Runtime discovery was revoked');
        return runFile(executable, args, env);
      });
      if (reported.home === installation.home && reported.userDirectory === edition.userDirectory
        && reported.userProfilePath === path.posix.join(edition.userDirectory!, 'profile.ps1')) {
        verified.add(installation.id);
      }
    } catch {
      // Keep rows passive if the installation cannot report validated profile paths.
    }
  }
  if (!canProbe()) return;
  const reason = verified.size === edition.installations.length ? undefined : 'Some PowerShell profile paths could not be verified.';
  const settled = await Promise.all(rows.map(async row => {
    const current = await inspectWslRow(row, device);
    const agreed = current.installation
      ? verified.has(current.installation) : verified.size === edition.installations.length;
    return current.state === 'existing' && agreed
      ? {...current, actions:['open', 'copy'] as ProfileRow['actions'], generation} : current;
  }));
  publish({editions:[{...initial, resolving:false, reason}], rows:settled, wsl:true}, device);
}
