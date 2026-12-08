import * as fs from 'node:fs/promises';
import type { Stats } from 'node:fs';
import * as os from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as discovery from '../../src/powershell/discovery';
import type { PowerShellInventory, ProfileRow } from '../../src/powershell/profiles';
import { discoverWslProfiles, inspectWslRow } from '../../src/powershell/wsl';

vi.mock('node:fs/promises', {spy:true});
vi.mock('node:os', {spy:true});
vi.mock('../../src/powershell/discovery', {spy:true});

const home = '/home/test';
const xdg = home + '/config';
const pwshHome = '/opt/pwsh';
const executable = pwshHome + '/pwsh';
const profile = xdg + '/powershell/profile.ps1';
const device = 10;

function stats(kind: 'directory' | 'file' | 'link', overrides: Partial<Stats> = {}): Stats {
  return {
    dev:device, uid:0, mode:0o755,
    isDirectory: () => kind === 'directory',
    isFile: () => kind === 'file',
    isSymbolicLink: () => kind === 'link',
    ...overrides,
  } as Stats;
}

const entries = new Map<string, Stats | Error>();
const launcher = {
  read: vi.fn(async (buffer: Buffer) => Buffer.from([0x7f, 0x45, 0x4c, 0x46]).copy(buffer)),
  close: vi.fn(async () => undefined),
};

const matchingReport = Buffer.from(
  '#< CLIXML\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04">'
  + '<S S="Output">/opt/pwsh</S><S S="Output">/home/test/config/powershell/profile.ps1</S>'
  + '<S S="Output">7</S><S S="Output"></S></Objs>',
);
const mismatchingReport = Buffer.from(
  matchingReport.toString().replace('/home/test/config/powershell/profile.ps1', '/home/test/different/profile.ps1'),
);
beforeEach(() => {
  entries.clear();
  entries.set(executable, stats('file'));
  entries.set(pwshHome + '/System.Management.Automation.dll', stats('file'));
  entries.set(profile, stats('file'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('XDG_CONFIG_HOME', xdg);
  vi.stubEnv('PSModulePath', '/outside/modules');
  vi.mocked(os.userInfo).mockReturnValue({homedir:home, username:'test', uid:1000, gid:1000, shell:'/bin/sh'});
  vi.mocked(fs.stat).mockResolvedValue(stats('directory'));
  vi.mocked(fs.lstat).mockImplementation(async file => {
    const entry = entries.get(String(file));
    if (entry instanceof Error) throw entry;
    return entry ?? stats('directory');
  });
  vi.mocked(fs.open).mockResolvedValue(launcher as unknown as Awaited<ReturnType<typeof fs.open>>);
  vi.mocked(fs.access).mockResolvedValue(undefined);
  vi.mocked(discovery.discoverPowerShell).mockResolvedValue([{
    edition:'PowerShell 7', installations:[{id:'wsl', home:pwshHome, executable}],
  }]);
  vi.mocked(discovery.runFile).mockResolvedValue(matchingReport);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

async function inventories(enabled = true): Promise<PowerShellInventory[]> {
  const result: PowerShellInventory[] = [];
  await discoverWslProfiles(8, () => enabled, inventory => { result.push(inventory); });
  return result;
}

it('publishes passive inventory before verified actions and uses a restricted child environment', async () => {
  const [initial, settled] = await inventories();
  expect(initial?.rows.flatMap(row => row.actions)).toEqual([]);
  expect(settled?.rows.filter(row => row.actions?.length)).toMatchObject([
    {path:profile, generation:8, actions:['open', 'copy']},
  ]);
  expect(discovery.runFile).toHaveBeenCalledWith(executable, expect.arrayContaining(['-NoProfile']), {
    HOME:home, XDG_CONFIG_HOME:xdg, POWERSHELL_TELEMETRY_OPTOUT:'1',
  });
});

it('keeps passive rows and starts no PowerShell process when discovery is disabled', async () => {
  const [initial] = await inventories(false);
  expect(initial?.rows.flatMap(row => row.actions)).toEqual([]);
  expect(discovery.runFile).not.toHaveBeenCalled();
});

it('keeps rows passive when the reported profile path disagrees', async () => {
  vi.mocked(discovery.runFile).mockResolvedValue(mismatchingReport);
  const result = await inventories();
  expect(result.at(-1)?.rows.flatMap(row => row.actions)).toEqual([]);
});

it('rejects an installation when a directory is user-owned', async () => {
  entries.set(pwshHome, stats('directory', {uid:1000}));
  const [initial] = await inventories();
  expect(initial?.editions[0]?.installations).toEqual([]);
  expect(discovery.runFile).not.toHaveBeenCalled();
});

it('rejects a mismatched HOME before discovery', async () => {
  vi.stubEnv('HOME', '/other');
  await expect(inventories()).rejects.toThrow('account home');
  expect(discovery.discoverPowerShell).not.toHaveBeenCalled();
});

it('keeps a candidate path when the XDG directory is absent', async () => {
  entries.set(xdg, Object.assign(new Error('missing'), {code:'ENOENT'}));
  const [initial, settled] = await inventories();
  expect(initial?.editions[0]?.userDirectory).toBe(xdg + '/powershell');
  expect(settled?.rows.find(row => row.path === profile)).toMatchObject({state:'missing', actions:[]});
  expect(discovery.runFile).toHaveBeenCalledTimes(1);
});

it.each([
  [profile, profile, stats('link'), 'linked'],
  [profile, xdg, stats('link'), 'linked'],
  ['/mnt/c/profile.ps1', '/mnt/c/profile.ps1', stats('file'), 'inaccessible'],
  [profile, xdg, stats('directory', {dev:20}), 'inaccessible'],
] as const)('keeps a disallowed row passive (%s, %s)', async (file, entry, metadata, state) => {
  entries.set(entry, metadata);
  const row: ProfileRow = {
    id:'profile', edition:'PowerShell 7', scope:'Current User', host:'All Hosts',
    path:file, state:'unresolved', readOnly:true, actions:[],
  };
  await expect(inspectWslRow(row, device)).resolves.toMatchObject({state, actions:[]});
  expect(fs.access).not.toHaveBeenCalled();
});
