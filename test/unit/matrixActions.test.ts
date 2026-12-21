import { describe, expect, it } from 'vitest';
import { MatrixActions } from '../../src/core/matrixActions';
import { installInEveryProfileTargets, removeFromEveryProfileTargets } from '../../src/core/inventoryQueries';
import { buildViewModel, NO_FILTERS } from '../../src/webview/render';
import type { ExtensionRecord, Inventory, Profile } from '../../src/core/types';

const profile = (id: string, name: string, extra: Partial<Profile> = {}): Profile => ({
  id,
  name,
  isDefault: id === 'default',
  inheritsDefaultExtensions: false,
  ...extra,
});

const ext = (id: string, installedIn: string[], extra: Partial<ExtensionRecord> = {}): ExtensionRecord => ({
  id,
  displayName: id,
  installedIn,
  applyToAllProfiles: false,
  orphaned: false,
  versions: [],
  ...extra,
});

const inventory = (profiles: Profile[], extensions: ExtensionRecord[], warnings: Inventory['warnings'] = []): Inventory => ({
  profiles,
  extensions,
  warnings,
});

/** Records every call the service makes through its ports, in order. */
function harness(opts: { confirm?: boolean; failOn?: string; current?: Inventory | (() => Inventory) } = {}) {
  const log: string[] = [];
  const actions = new MatrixActions({
    readInventory: async () => {
      if (!opts.current) throw new Error('Unexpected inventory read');
      return typeof opts.current === 'function' ? opts.current() : opts.current;
    },
    mutations: {
      install: async (extId, profileName) => {
        log.push(`install ${extId} ${profileName ?? '<default>'}`);
        if (opts.failOn !== undefined && opts.failOn === profileName) throw new Error(`boom in ${profileName}`);
      },
      uninstall: async (extId, profileName) => {
        log.push(`uninstall ${extId} ${profileName ?? '<default>'}`);
        if (opts.failOn !== undefined && opts.failOn === profileName) throw new Error(`boom in ${profileName}`);
      },
    },
    cleanup: {
      deleteFolders: async (folders) => {
        log.push(`delete ${folders.map((f) => f.folderName).join(',')}`);
        return folders.map((f) => ({ folderName: f.folderName, ok: true }));
      },
    },
    ui: {
      confirm: async (message, action) => {
        log.push(`confirm[${action}] ${message}`);
        return opts.confirm ?? true;
      },
      inform: (message) => {
        log.push(`inform ${message}`);
      },
      showCleanupResult: (results) => {
        log.push(`result ${results.map((r) => r.folderName).join(',')}`);
      },
    },
    refresh: async () => {
      log.push('refresh');
    },
  });
  return { actions, log };
}

describe('MatrixActions.toggleCell', () => {
  it('installs into a named profile by name, then refreshes', async () => {
    const inv = inventory([profile('default', 'Default'), profile('w1', 'Work')], [ext('pub.a', ['default'])]);
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'w1', true);
    expect(log).toEqual(['install pub.a Work', 'refresh']);
  });

  it('rejects a queued uninstall after the extension became applied to all profiles', async () => {
    const inv = inventory([profile('default', 'Default'), profile('w1', 'Work')], [
      ext('pub.a', ['default', 'w1'], { applyToAllProfiles: true }),
    ]);
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'w1', false);
    expect(log).toEqual(['refresh']);
  });

  it('rejects an install that has already been satisfied', async () => {
    const inv = inventory([profile('w1', 'Work')], [ext('pub.a', ['w1'])]);
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'w1', true);
    expect(log).toEqual(['refresh']);
  });

  it('re-syncs without acting on a stale uninstall click the inventory no longer shows', async () => {
    const inv = inventory([profile('default', 'Default'), profile('w1', 'Work')], [ext('pub.a', ['default'])]);
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'w1', false);
    expect(log).toEqual(['refresh']);
  });

  it('re-syncs without acting on an unknown extension, a profile that inherits Default, or no inventory', async () => {
    const inv = inventory(
      [profile('default', 'Default'), profile('i1', 'Shared', { inheritsDefaultExtensions: true })],
      [ext('pub.a', ['default', 'i1'])],
    );
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.gone', 'default', true);
    await actions.toggleCell(inv, 'pub.a', 'i1', false);
    await actions.toggleCell(undefined, 'pub.a', 'default', false);
    expect(log).toEqual(['refresh', 'refresh', 'refresh']);
  });

  it('re-syncs without acting on a profile a parse warning disabled', async () => {
    const inv = inventory(
      [profile('default', 'Default'), profile('w1', 'Work')],
      [ext('pub.a', [])],
      [{ file: 'extensions.json (Work)', message: 'bad json', affectedProfileIds: ['w1'] }],
    );
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'w1', true);
    expect(log).toEqual(['refresh']);
  });

  it.each([undefined, 'duplicateName', 'profileRegistry'] as const)('honors %s warnings across display and all change paths', async (kind) => {
    const work = profile('w1', 'Work');
    const inv = inventory([work], [ext('pub.a', ['w1']), ext('pub.b', [])], [
      { file: 'bad', message: 'bad', affectedProfileIds: ['w1'], kind },
    ]);
    const { actions, log } = harness({ current: inv });
    for (const row of buildViewModel(inv, NO_FILTERS).rows) {
      expect(row.cells[0]?.readOnlyReason).toBe(kind ?? 'unreadable');
      expect(installInEveryProfileTargets(inv, row.id)).toEqual([]);
      expect(removeFromEveryProfileTargets(inv, row.id)).toEqual([]);
      await actions.toggleCell(inv, row.id, 'w1', row.id === 'pub.b');
    }
    expect(log).toEqual(['refresh', 'refresh']);
  });

  it.each([undefined, null, 'false'])('rejects a malformed toggle direction %j', async (direction) => {
    const inv = inventory([profile('default', 'Default'), profile('w1', 'Work'), profile('h1', 'Home')], [
      ext('pub.a', ['default', 'w1']),
    ]);
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'w1', direction as unknown as boolean);
    await actions.toggleCell(inv, 'pub.a', 'h1', direction as unknown as boolean);
    expect(log).toEqual(['refresh', 'refresh']);
  });

  it('rejects an install satisfied on disk before a watcher update', async () => {
    const profiles = [profile('default', 'Default'), profile('w1', 'Work')];
    const inv = inventory(profiles, [ext('pub.a', ['default'])]);
    const current = inventory(profiles, [ext('pub.a', ['default', 'w1'])]);
    const { actions, log } = harness({ current });
    await actions.toggleCell(inv, 'pub.a', 'w1', true);
    expect(log).toEqual(['refresh']);
  });

  it.each(['applied', 'cascade', 'renamed'])('rechecks a last-profile uninstall after confirmation (%s)', async (drift) => {
    const inv = inventory([profile('default', 'Default')], [ext('pub.a', ['default'])]);
    const after = inventory(
      drift === 'cascade'
        ? [...inv.profiles, profile('i1', 'Shared', { inheritsDefaultExtensions: true })]
        : [profile('default', drift === 'renamed' ? 'Changed' : 'Default')],
      [ext('pub.a', ['default'], { applyToAllProfiles: drift === 'applied' })],
    );
    const reads = [inv, after];
    const { actions, log } = harness({ current: () => reads.shift()! });
    await actions.toggleCell(inv, 'pub.a', 'default', false);
    expect(log).toEqual([expect.stringContaining('confirm[Uninstall]'), 'refresh']);
  });

  it('asks before uninstalling from the last direct profile, warning about profiles that inherit Default', async () => {
    const inv = inventory(
      [
        profile('default', 'Default'),
        profile('w1', 'Work'),
        profile('i1', 'Shared', { inheritsDefaultExtensions: true }),
      ],
      // installedIn counts the inheriting profile too; only 'default' is a direct install.
      [ext('pub.a', ['default', 'i1'], { displayName: 'Alpha' })],
    );
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'default', false);
    expect(log).toEqual([
      'confirm[Uninstall] "Alpha" is installed only in the "Default" profile. Uninstall it from your last profile?' +
        " Profiles that inherit the Default profile's extensions (Shared) will also lose it.",
      'uninstall pub.a <default>',
      'refresh',
    ]);
  });

  it('leaves the Agents window out of the warning about profiles that inherit Default', async () => {
    const inv = inventory(
      [
        profile('default', 'Default'),
        profile('i1', 'Shared', { inheritsDefaultExtensions: true }),
        profile('builtin/agents', 'Agents', { inheritsDefaultExtensions: true }),
      ],
      [ext('pub.a', ['default', 'i1', 'builtin/agents'], { displayName: 'Alpha' })],
    );
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'default', false);
    expect(log[0]).toBe(
      'confirm[Uninstall] "Alpha" is installed only in the "Default" profile. Uninstall it from your last profile?' +
        " Profiles that inherit the Default profile's extensions (Shared) will also lose it.",
    );
  });

  it('omits the warning when the Agents window is the only profile inheriting Default', async () => {
    const inv = inventory(
      [profile('default', 'Default'), profile('builtin/agents', 'Agents', { inheritsDefaultExtensions: true })],
      [ext('pub.a', ['default', 'builtin/agents'], { displayName: 'Alpha' })],
    );
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'default', false);
    expect(log[0]).toBe(
      'confirm[Uninstall] "Alpha" is installed only in the "Default" profile. Uninstall it from your last profile?',
    );
  });

  it('re-syncs without uninstalling when the last-profile prompt is dismissed', async () => {
    const inv = inventory([profile('default', 'Default'), profile('w1', 'Work')], [ext('pub.a', ['w1'], { displayName: 'Alpha' })]);
    const { actions, log } = harness({ current: inv, confirm: false });
    await actions.toggleCell(inv, 'pub.a', 'w1', false);
    expect(log).toEqual([
      'confirm[Uninstall] "Alpha" is installed only in the "Work" profile. Uninstall it from your last profile?',
      'refresh',
    ]);
  });

  it('asks before uninstalling from Default when profiles that inherit it would lose it, even if another profile keeps it', async () => {
    const inv = inventory(
      [
        profile('default', 'Default'),
        profile('w1', 'Work'),
        profile('i1', 'Shared', { inheritsDefaultExtensions: true }),
      ],
      [ext('pub.a', ['default', 'w1', 'i1'], { displayName: 'Alpha' })],
    );
    const { actions, log } = harness({ current: inv, confirm: false });
    await actions.toggleCell(inv, 'pub.a', 'default', false);
    expect(log).toEqual([
      'confirm[Uninstall] Uninstall "Alpha" from the "Default" profile?' +
        " Profiles that inherit the Default profile's extensions (Shared) will also lose it.",
      'refresh',
    ]);
  });

  it('uninstalls without asking while another profile still has a direct install', async () => {
    const inv = inventory([profile('default', 'Default'), profile('w1', 'Work')], [ext('pub.a', ['default', 'w1'])]);
    const { actions, log } = harness({ current: inv });
    await actions.toggleCell(inv, 'pub.a', 'w1', false);
    expect(log).toEqual(['uninstall pub.a Work', 'refresh']);
  });
});

describe('MatrixActions.everyProfile', () => {
  const profiles = () => [
    profile('default', 'Default'),
    profile('w1', 'Work'),
    profile('h1', 'Home'),
    profile('i1', 'Shared', { inheritsDefaultExtensions: true }),
  ];

  it('confirms then installs into each missing profile in order', async () => {
    const inv = inventory(profiles(), [ext('pub.a', ['w1'], { displayName: 'Alpha' })]);
    const { actions, log } = harness({ current: inv });
    await actions.everyProfile(inv, 'pub.a', 'install');
    expect(log).toEqual([
      'confirm[Install] Install "Alpha" into 2 profile(s)?\n\nDefault\nHome',
      'install pub.a <default>',
      'install pub.a Home',
      'refresh',
    ]);
  });

  it('removes from every direct profile, warning about profiles that inherit Default', async () => {
    const inv = inventory(profiles(), [ext('pub.a', ['default', 'w1', 'i1'], { displayName: 'Alpha' })]);
    const { actions, log } = harness({ current: inv });
    await actions.everyProfile(inv, 'pub.a', 'remove');
    expect(log).toEqual([
      'confirm[Remove] Remove "Alpha" from 2 profile(s)?\n\nDefault\nWork\n\n' +
        "Profiles that inherit the Default profile's extensions (Shared) will also lose it.",
      'uninstall pub.a <default>',
      'uninstall pub.a Work',
      'refresh',
    ]);
  });

  it('leaves Default alone if another confirmed removal became ineligible during the prompt', async () => {
    const inv = inventory(profiles(), [ext('pub.a', ['default', 'i1', 'w1'])]);
    const current = inventory(inv.profiles, inv.extensions, [
      { file: 'Work', message: 'unreadable', affectedProfileIds: ['w1'] },
    ]);
    const { actions, log } = harness({ current });
    await actions.everyProfile(inv, 'pub.a', 'remove');
    expect(log).toEqual([expect.stringContaining('confirm[Remove]'), expect.stringContaining('inform'), 'refresh']);
  });

  it('stops if the next target changes before the watcher reports it', async () => {
    const inv = inventory(profiles(), [ext('pub.a', [])]);
    const changed = inventory(profiles().map((p) => p.id === 'w1' ? { ...p, name: 'Moved' } : p), [
      ext('pub.a', ['default']),
    ]);
    const reads = [inv, changed];
    const { actions, log } = harness({ current: () => reads.shift()! });
    await actions.everyProfile(inv, 'pub.a', 'install');
    expect(log).toEqual([
      expect.stringContaining('confirm[Install]'),
      'install pub.a <default>',
      expect.stringContaining('inform'),
      'refresh',
    ]);
  });

  it('stops at the first failure and lets the error reach the caller', async () => {
    const inv = inventory(profiles(), [ext('pub.a', [])]);
    const { actions, log } = harness({ current: inv, failOn: 'Work' });
    await expect(actions.everyProfile(inv, 'pub.a', 'install')).rejects.toThrow('boom in Work');
    expect(log.filter((l) => l.startsWith('install'))).toEqual(['install pub.a <default>', 'install pub.a Work']);
  });

  it('says so and re-syncs when there is nothing to do', async () => {
    const inv = inventory(profiles(), [ext('pub.a', ['default', 'w1', 'i1'])], [
      { file: 'Home', message: 'bad', affectedProfileIds: ['h1'] },
    ]);
    const { actions, log } = harness({ current: inv });
    await actions.everyProfile(inv, 'pub.a', 'install');
    await actions.everyProfile(inventory(profiles(), [ext('pub.b', [])]), 'pub.b', 'remove');
    expect(log).toEqual([
      'inform No eligible profiles need an install.',
      'refresh',
      'inform No eligible profiles have a direct install.',
      'refresh',
    ]);
  });

  it('re-syncs without acting when the prompt is dismissed or the extension is unknown', async () => {
    const inv = inventory(profiles(), [ext('pub.a', [])]);
    const { actions, log } = harness({ current: inv, confirm: false });
    await actions.everyProfile(inv, 'pub.a', 'install');
    await actions.everyProfile(inv, 'pub.gone', 'remove');
    expect(log).toEqual(['confirm[Install] Install "pub.a" into 3 profile(s)?\n\nDefault\nWork\nHome', 'refresh', 'refresh']);
  });
});

describe('MatrixActions.cleanup', () => {
  const version = (folderName: string) => ({ version: '1.0.0', folderName, fsPath: `/ext/${folderName}` });
  const inv = () =>
    inventory(
      [profile('default', 'Default')],
      [
        ext('pub.old', [], { orphaned: true, versions: [version('pub.old-1.0.0')] }),
        ext('pub.live', ['default'], { versions: [version('pub.live-1.0.0')] }),
      ],
    );

  it('moves only the requested orphan folders to the trash, ignoring non-orphan names', async () => {
    const { actions, log } = harness();
    await actions.cleanup(inv(), ['pub.old-1.0.0', 'pub.live-1.0.0']);
    expect(log).toEqual([
      'confirm[Move to Trash] Move 1 extension folder(s) to the Recycle Bin/Trash?\n\npub.old-1.0.0',
      'delete pub.old-1.0.0',
      'result pub.old-1.0.0',
      'refresh',
    ]);
  });

  it('never asks to move zero folders when no requested name is an orphan', async () => {
    const { actions, log } = harness();
    await actions.cleanup(inv(), ['pub.live-1.0.0', 'pub.unknown-2.0.0']);
    expect(log).toEqual(['inform None of the selected folders belong to an orphaned extension any more.', 'refresh']);
  });

  it('re-syncs without deleting when the prompt is dismissed', async () => {
    const { actions, log } = harness({ confirm: false });
    await actions.cleanup(inv(), ['pub.old-1.0.0']);
    expect(log).toEqual([
      'confirm[Move to Trash] Move 1 extension folder(s) to the Recycle Bin/Trash?\n\npub.old-1.0.0',
      'refresh',
    ]);
  });
});
