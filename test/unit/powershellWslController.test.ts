import { afterEach, expect, it, vi } from 'vitest';
import type { PowerShellInventory, ProfileRow } from '../../src/powershell/profiles';
import { PowerShellController } from '../../src/panel/powerShellController';

const host = vi.hoisted(() => ({
  globalValue: undefined as boolean | undefined,
  copy: vi.fn(),
  open: vi.fn(async (uri: {toString(): string}) => ({uri})),
  show: vi.fn(),
  error: vi.fn(),
  run: vi.fn(),
  inspect: vi.fn(),
  watch: vi.fn(),
}));

vi.mock('vscode', () => ({
  env: {remoteName:'wsl', clipboard:{writeText:host.copy}},
  workspace: {
    getConfiguration: () => ({
      get: (_key: string, fallback: boolean) => host.globalValue ?? fallback,
      inspect: () => ({globalValue:host.globalValue}),
    }),
    openTextDocument: host.open,
    createFileSystemWatcher: host.watch,
  },
  window: {showTextDocument:host.show, showErrorMessage:host.error},
  Uri: {file: (file: string) => ({toString: () => 'file://' + file})},
}));

vi.mock('../../src/powershell/wsl', () => ({discoverWslProfiles:host.run, inspectWslRow:host.inspect}));

afterEach(() => {
  vi.clearAllMocks();
  host.globalValue = undefined;
});

it('authorizes only current verified WSL rows and rechecks an existing file before acting', async () => {
  const row: ProfileRow = {
    id:'row', edition:'PowerShell 7', scope:'Current User', host:'All Hosts',
    path:'/home/test/.config/powershell/profile.ps1', state:'existing', readOnly:true, actions:[],
  };
  const inventory = (value: ProfileRow): PowerShellInventory => ({editions:[], rows:[value], wsl:true});
  const posts: PowerShellInventory[] = [];
  const controller = new PowerShellController(message => posts.push(message.inventory), undefined, undefined, {
    wsl2WorkspaceHost:true,
  });
  const probe = vi.fn();
  const act = (action: 'open' | 'copy' | 'delete', generation = posts.at(-1)?.rows[0]?.generation) =>
    controller.handle({type:'powerShellAction', action, generation, id:row.id});

  host.run.mockImplementation(async (generation, canProbe, publish) => {
    publish(inventory(row), 10);
    if (!canProbe()) return;
    probe();
    publish(inventory({...row, actions:['open', 'copy'], generation}), 10);
  });
  host.inspect.mockResolvedValue(row);
  controller.setActive(true);
  try {
    await controller.refresh();
    await act('open');
    expect(probe).not.toHaveBeenCalled();
    expect(host.open).not.toHaveBeenCalled();

    host.globalValue = true;
    await controller.refresh();
    const generation = posts.at(-1)!.rows[0]!.generation!;
    await act('delete');
    await act('copy', generation - 1);
    expect(host.inspect).not.toHaveBeenCalled();
    await act('copy');
    expect(host.copy).toHaveBeenCalledWith(row.path);
    await act('open');
    expect(host.show).toHaveBeenCalledTimes(1);
    expect(host.watch).not.toHaveBeenCalled();

    host.inspect.mockResolvedValueOnce({...row, state:'missing'});
    await act('open');
    expect(host.open).toHaveBeenCalledTimes(1);
    expect(host.error).toHaveBeenCalledWith(expect.stringContaining('profile is unavailable'));

    host.globalValue = false;
    controller.preferencesChanged();
    await act('copy', generation);
    expect(host.copy).toHaveBeenCalledTimes(1);
    expect(posts.at(-1)?.rows[0]?.actions).toEqual([]);
  } finally {
    controller.dispose();
  }
});
