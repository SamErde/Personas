// The Extension Matrix panel keeps the matrix's view state for the session, so closing and
// reopening the panel brings the view back. VS Code is replaced by a fake panel that records what
// the host posts and lets the test speak for the webview.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HostToMatrix, MatrixToHost } from '../../src/protocol';
import type { Inventory } from '../../src/core/types';
import type { Services } from '../../src/servicesFactory';
import { MutationService } from '../../src/core/mutations';
import { MatrixPanel } from '../../src/panel/matrixPanel';
import { NO_FILTERS } from '../../src/webview/render';
import { inv, withInherited } from './matrixDom';

interface FakePanel {
  posted: HostToMatrix[];
  receive(message: MatrixToHost): void;
  dropNextSettlement?: boolean;
  visible: boolean;
  reveal(): void;
  close(): void;
}

const mock = vi.hoisted(() => ({
  panels: [] as FakePanel[],
  commands: [] as [string, ...unknown[]][],
  information: [] as string[],
  errors: [] as string[],
  warnings: [] as string[],
  confirm: false,
}));

vi.mock('vscode', () => ({
  ViewColumn: { One: 1 },
  Uri: {
    file: (fsPath: string) => ({ fsPath, toString: () => fsPath }),
    joinPath: (base: { fsPath: string }, ...parts: string[]) => ({ fsPath: [base.fsPath, ...parts].join('/') }),
  },
  workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }) },
  commands: {
    executeCommand: async (command: string, ...args: unknown[]) => {
      mock.commands.push([command, ...args]);
    },
  },
  window: {
    showWarningMessage: async (message: string, _options: unknown, action: string) => {
      mock.warnings.push(message);
      return mock.confirm ? action : undefined;
    },
    showErrorMessage: async (message: string) => {
      mock.errors.push(message);
    },
    showInformationMessage: async (message: string) => {
      mock.information.push(message);
    },
    createWebviewPanel: () => {
      let onMessage: (message: MatrixToHost) => void = () => undefined;
      let onDispose: () => void = () => undefined;
      let onViewState: () => void = () => undefined;
      const fake: FakePanel = {
        visible: true,
        reveal: () => { fake.visible = true; onViewState(); },
        posted: [],
        receive: (message) => onMessage(message),
        close: () => onDispose(),
      };
      mock.panels.push(fake);
      return {
        reveal: () => undefined,
        get visible() { return fake.visible; },
        onDidChangeViewState: (listener: () => void) => (onViewState = listener),
        onDidDispose: (listener: () => void) => (onDispose = listener),
        webview: {
          html: '',
          cspSource: 'vscode-resource:',
          asWebviewUri: (uri: { fsPath: string }) => uri.fsPath,
          postMessage: async (message: HostToMatrix) => {
            if (!fake.visible) return false;
            if (message.type === 'changeSettled' && fake.dropNextSettlement) {
              fake.dropNextSettlement = false;
              return false;
            }
            fake.posted.push(message);
            return true;
          },
          onDidReceiveMessage: (listener: (message: MatrixToHost) => void) => (onMessage = listener),
        },
      };
    },
  },
}));

const context = { extensionUri: { fsPath: '/personas' } } as never;
function inventoryStub(read: () => Inventory | Promise<Inventory>) {
  return {
    getInventory: async () => read(),
    getInventorySnapshot: async () => ({ inventory: await read(), storage: '{}' }),
  };
}

const services = {
  paths: { extensionsDir: '/extensions' },
  inventory: inventoryStub(() => inv),
  workspace: { getWorkspaceInventory: async () => undefined },
  mutations: {},
  cleanup: {},
  experimentalApplyToAllProfiles: {
    availability: async () => ({ enabled: true, commandAvailable: true, eligibleExtensionIds: [] }),
  },
} as unknown as Services;

/** Lets the panel's message queue run what the fake webview sent. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  mock.panels.at(-1)?.close();
  mock.panels.length = 0;
  mock.commands.length = 0;
  mock.information.length = 0;
  mock.errors.length = 0;
  mock.warnings.length = 0;
  mock.confirm = false;
});

/**
 * Opens a panel, lets the test act on it as its webview, closes it, then opens a new panel and
 * has its webview signal ready. Returns what the host posted to the new panel.
 */
async function reopenAfter(firstServices: Services, actOnFirst: (first: FakePanel) => Promise<void> | void): Promise<HostToMatrix[]> {
  MatrixPanel.show(context, firstServices);
  const first = mock.panels[0]!;
  await actOnFirst(first);
  first.close();

  MatrixPanel.show(context, services);
  const second = mock.panels[1]!;
  second.receive({ type: 'ready' });
  await settle();
  return second.posted;
}

describe('view state across closing and reopening the panel', () => {
  it('is sent to the reopened panel before its first inventory', async () => {
    const state = {
      filters: { ...NO_FILTERS, view: 'appliedToAllProfiles' as const, text: 'Be', categories: ['Linters'], publishers: ['contoso'], sources: ['vsix'] },
      groupBy: 'publisher' as const,
    };

    const posted = await reopenAfter(services, async (first) => {
      first.receive({ type: 'viewState', state });
      await settle();
    });

    expect(posted.map((m) => m.type)).toEqual(['viewState', 'inventory']);
    expect(posted[0]).toEqual({ type: 'viewState', state });
  });

  it('is kept at once, even while the closing panel is still reading the inventory', async () => {
    let finishRead: () => void = () => undefined;
    const slowRead = new Promise<void>((resolve) => (finishRead = resolve));
    const slow = { ...services, inventory: inventoryStub(async () => (await slowRead, inv)) } as unknown as Services;
    const state = { filters: { ...NO_FILTERS, view: 'appliedToAllProfiles' as const }, groupBy: 'name' as const };

    const posted = await reopenAfter(slow, (first) => {
      first.receive({ type: 'refresh' }); // still running when the person changes the view and closes
      first.receive({ type: 'viewState', state });
    });
    finishRead();

    expect(posted[0]).toEqual({ type: 'viewState', state });
  });
});

describe('experimental apply-to-all-profiles fallback', () => {
  it('opens the native Extensions search when a fresh host check rejects stale eligibility', async () => {
    const fallbackServices = {
      ...services,
      experimentalApplyToAllProfiles: {
        availability: async () => ({
          enabled: true,
          commandAvailable: false,
          eligibleExtensionIds: [],
        }),
        apply: async () => ({
          kind: 'fallback' as const,
          reason: 'This VS Code version does not expose the experimental command.',
        }),
      },
    } as unknown as Services;
    MatrixPanel.show(context, fallbackServices);
    const panel = mock.panels[0]!;

    panel.receive({ type: 'applyToAllProfiles', extId: 'pub.b', requestId: 'apply' });
    await settle();

    expect(panel.posted.at(-1)).toEqual({ type: 'changeSettled', requestId: 'apply' });
    expect(mock.commands).toEqual([['workbench.extensions.search', '@id:pub.b']]);
    expect(mock.information).toContain(
      'This VS Code version does not expose the experimental command. Opened the supported VS Code flow instead.',
    );
  });
});

describe('change completion', () => {
  const install = { type: 'toggleCell', extId: 'pub.b', profileId: 'default', install: true } as const;
  const settled = (panel: FakePanel) => panel.posted.flatMap((m) => m.type === 'changeSettled' ? [m.requestId] : []);

  async function open(overrides: object = {}): Promise<FakePanel> {
    MatrixPanel.show(context, { ...services, ...overrides } as Services);
    const panel = mock.panels.at(-1)!;
    panel.receive({ type: 'ready' });
    await settle();
    panel.posted.length = 0;
    return panel;
  }

  it('keeps queued requests independent of watcher refreshes and retries undelivered completions', async () => {
    let finishFirst!: () => void;
    let finishSecond!: () => void;
    const first = new Promise<void>((resolve) => (finishFirst = resolve));
    const next = new Promise<void>((resolve) => (finishSecond = resolve));
    const mutate = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(next);
    const panel = await open({
      mutations: { install: mutate },
      inventory: inventoryStub(() => withInherited),
    });
    panel.receive({ ...install, requestId: 'first' });
    panel.receive({ ...install, extId: 'pub.g', profileId: 'aaa', requestId: 'second' });
    await settle();
    await MatrixPanel.current!.refresh();
    expect(panel.posted.map((m) => m.type)).toEqual(['inventory']);
    expect(mutate).toHaveBeenCalledTimes(1);

    panel.dropNextSettlement = true;
    finishFirst();
    await settle();
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(settled(panel)).toEqual([]);
    await MatrixPanel.current!.refresh();
    expect(settled(panel)).toEqual(['first']);
    finishSecond();
    await settle();
    expect(settled(panel)).toEqual(['first', 'second']);
    expect(panel.posted.slice(-2).map((m) => m.type)).toEqual(['inventory', 'changeSettled']);
  });

  it('replays current membership before releasing a change missed while hidden', async () => {
    let current = inv;
    const panel = await open({
      inventory: inventoryStub(() => current),
      mutations: { install: async () => {
        current = { ...inv, extensions: inv.extensions.map((e) => ({ ...e, installedIn: ['default', 'aaa', 'bbb'] })) };
      } },
    });
    panel.receive({ ...install, requestId: 'hidden' });
    panel.visible = false;
    await settle();
    expect(panel.posted).toEqual([]);
    panel.reveal();
    await settle();
    expect(panel.posted).toEqual([
      expect.objectContaining({ type: 'inventory', inventory: current }),
      { type: 'changeSettled', requestId: 'hidden' },
    ]);
  });

  it('checks the last-profile warning after a previous panel finishes its queued uninstall', async () => {
    let finish!: () => void;
    const blocked = new Promise<void>((resolve) => (finish = resolve));
    // No inheriting profiles. Removing Default needs no warning until Work is the only install.
    const profiles = inv.profiles.filter((p) => !p.inheritsDefaultExtensions);
    const inventory = (installedIn: string[]) => ({
      ...inv, profiles, extensions: inv.extensions.map((e) => e.id === 'pub.b' ? { ...e, installedIn } : e),
    });
    let current = inventory(['default', 'aaa']);
    const run = vi.fn(async () => {
      await blocked;
      current = inventory(['aaa']);
      return { code: 0, stdout: '', stderr: '' };
    });
    const shared = {
      mutations: new MutationService({ cliPath: 'fake', extraArgs: [], run }),
      inventory: inventoryStub(() => current),
    };
    const first = await open(shared);
    first.receive({ ...install, install: false, requestId: 'default' });
    await settle();
    expect(run).toHaveBeenCalledTimes(1);
    first.close();
    const next = await open(shared);
    next.receive({ ...install, profileId: 'aaa', install: false, requestId: 'work' });
    await settle();
    finish();
    await settle();
    expect(run).toHaveBeenCalledTimes(1);
    expect(mock.warnings).toEqual([expect.stringContaining('last profile')]);
    expect(settled(next)).toEqual(['work']);
  });

  it('shares the displayed snapshot with the workspace but rechecks registry warnings before a change', async () => {
    const blocked: Inventory = {
      ...inv,
      warnings: [{ kind: 'profileRegistry', file: 'storage.json', message: 'missing', affectedProfileIds: ['default'] }],
    };
    const initial = { inventory: inv, storage: '{}' };
    const updated = { inventory: blocked, storage: new Error('missing') };
    const getInventorySnapshot = vi.fn().mockResolvedValueOnce(initial).mockResolvedValue(updated);
    const getInventory = vi.fn().mockResolvedValue(blocked);
    const getWorkspaceInventory = vi.fn().mockResolvedValue(undefined);
    const mutate = vi.fn();
    const panel = await open({
      inventory: { getInventorySnapshot, getInventory },
      workspace: { getWorkspaceInventory },
      mutations: { install: mutate },
    });
    expect(getWorkspaceInventory.mock.calls[0]![0]).toBe(initial);
    panel.receive({ ...install, requestId: 'registry' });
    await settle();
    expect(getInventory).toHaveBeenCalledTimes(1);
    expect(mutate).not.toHaveBeenCalled();
    expect(getWorkspaceInventory.mock.calls[1]![0]).toBe(updated);
    expect(settled(panel)).toEqual(['registry']);
    expect(mock.errors).toEqual([]);
  });

  it.each(['toggle', 'confirmed uninstall', 'bulk removal'])(
    'discards a held %s validation if a watcher has published an applied-to-all row',
    async (operation) => {
      const installedIn = operation === 'confirmed uninstall' ? ['aaa'] : ['default', 'aaa', 'bbb'];
      const before = { ...inv, extensions: inv.extensions.map((e) => e.id === 'pub.b' ? { ...e, installedIn } : e) };
      const applied = {
        ...inv,
        extensions: inv.extensions.map((e) => ({ ...e, applyToAllProfiles: true, installedIn: ['default', 'aaa', 'bbb'] })),
      };
      let current = before;
      let finish!: () => void;
      const held = new Promise<void>((resolve) => (finish = resolve));
      const getInventory = vi.fn(async () => {
        const captured = current;
        await held;
        return captured;
      });
      if (operation === 'confirmed uninstall') getInventory.mockResolvedValueOnce(before); // pre-prompt check
      mock.confirm = true;
      const uninstall = vi.fn();
      const panel = await open({
        inventory: { ...inventoryStub(() => current), getInventory },
        mutations: { uninstall },
      });
      panel.receive(operation === 'bulk removal'
        ? { type: 'removeFromEveryProfile', extId: 'pub.b', requestId: 'held' }
        : { ...install, profileId: 'aaa', install: false, requestId: 'held' });
      await settle();
      expect(getInventory).toHaveBeenCalledTimes(operation === 'confirmed uninstall' ? 2 : 1);
      expect(mock.warnings).toHaveLength(operation === 'toggle' ? 0 : 1);

      current = applied;
      await MatrixPanel.current!.refresh();
      expect(panel.posted).toEqual([expect.objectContaining({ type: 'inventory', inventory: applied })]);
      finish();
      await settle();
      expect(uninstall).not.toHaveBeenCalled();
      expect(settled(panel)).toEqual(['held']);
      expect(mock.errors).toEqual([]);
    },
  );

  it('invalidates a pending uninstall if a watcher receives newer membership after panel disposal', async () => {
    const before = { ...inv, extensions: inv.extensions.map((e) => ({ ...e, installedIn: ['default', 'aaa', 'bbb'] })) };
    const applied = { ...before, extensions: before.extensions.map((e) => ({ ...e, applyToAllProfiles: true })) };
    let finishValidation!: () => void;
    let finishWatcher!: () => void;
    const validation = new Promise<Inventory>((resolve) => (finishValidation = () => resolve(before)));
    const watcher = new Promise<void>((resolve) => (finishWatcher = resolve));
    const getInventory = vi.fn().mockReturnValueOnce(validation).mockResolvedValue(applied);
    const getInventorySnapshot = vi.fn().mockResolvedValueOnce({ inventory: before, storage: '{}' })
      .mockImplementationOnce(async () => (await watcher, { inventory: applied, storage: '{}' }));
    const uninstall = vi.fn();
    const panel = await open({ inventory: { getInventory, getInventorySnapshot }, mutations: { uninstall } });
    panel.receive({ ...install, profileId: 'aaa', install: false, requestId: 'disposed' });
    await settle();
    const refresh = MatrixPanel.current!.refresh();
    await settle();
    expect(getInventory).toHaveBeenCalledTimes(1);
    expect(getInventorySnapshot).toHaveBeenCalledTimes(2);
    panel.close();
    finishWatcher();
    await refresh;
    finishValidation();
    await settle();
    expect(uninstall).not.toHaveBeenCalled();
    expect(panel.posted).toEqual([]);
  });

  it('uses newer watcher membership even while availability delays publication', async () => {
    const before = {
      ...inv, extensions: inv.extensions.map((e) => ({ ...e, installedIn: ['default', 'aaa', 'bbb'] })),
    };
    const applied = { ...before, extensions: before.extensions.map((e) => ({ ...e, applyToAllProfiles: true })) };
    const availability = { enabled: true, commandAvailable: true, eligibleExtensionIds: [] };
    let finishValidation!: () => void;
    let finishAvailability!: () => void;
    const validation = new Promise<Inventory>((resolve) => (finishValidation = () => resolve(before)));
    const blocked = new Promise<typeof availability>((resolve) => (finishAvailability = () => resolve(availability)));
    const checkAvailability = vi.fn().mockResolvedValueOnce(availability).mockReturnValue(blocked);
    const getInventory = vi.fn().mockReturnValueOnce(validation).mockResolvedValue(applied);
    const run = vi.fn(async () => ({ code: 0, stdout: '', stderr: '' }));
    let current = before;
    const panel = await open({
      inventory: { ...inventoryStub(() => current), getInventory },
      experimentalApplyToAllProfiles: { availability: checkAvailability },
      mutations: new MutationService({ cliPath: 'fake', extraArgs: [], run }),
    });
    panel.receive({ ...install, profileId: 'aaa', install: false, requestId: 'delayed' });
    await settle();
    expect(getInventory).toHaveBeenCalledTimes(1);
    current = applied;
    const refresh = MatrixPanel.current!.refresh();
    await settle();
    expect(checkAvailability).toHaveBeenLastCalledWith(applied);
    expect(panel.posted).toEqual([]);
    finishValidation();
    await settle();
    try {
      expect(run).not.toHaveBeenCalled();
    } finally {
      finishAvailability();
      await refresh;
      await settle();
    }
    expect(run).not.toHaveBeenCalled();
    expect(settled(panel)).toEqual(['delayed']);
    expect(mock.errors).toEqual([]);
  });

  it('does not launch the CLI if a watcher publishes between validation and dispatch', async () => {
    const before = {
      ...inv, extensions: inv.extensions.map((e) => ({ ...e, installedIn: ['default', 'aaa', 'bbb'] })),
    };
    const applied = { ...before, extensions: before.extensions.map((e) => ({ ...e, applyToAllProfiles: true })) };
    const availability = { enabled: true, commandAvailable: true, eligibleExtensionIds: [] };
    let finishValidation!: () => void;
    let finishAvailability!: () => void;
    const validation = new Promise<Inventory>((resolve) => (finishValidation = () => resolve(before)));
    const publication = new Promise<typeof availability>((resolve) => (finishAvailability = () => resolve(availability)));
    const run = vi.fn(async () => ({ code: 0, stdout: '', stderr: '' }));
    const mutations = new MutationService({ cliPath: 'fake', extraArgs: [], run });
    const uninstall = vi.spyOn(mutations, 'uninstall');
    let current = before;
    const panel = await open({
      inventory: { ...inventoryStub(() => current), getInventory: () => validation },
      experimentalApplyToAllProfiles: { availability: () => current === before ? availability : publication },
      mutations,
    });
    current = applied;
    const refresh = MatrixPanel.current!.refresh();
    await settle(); // snapshot received, publication waiting for availability
    panel.receive({ ...install, profileId: 'aaa', install: false, requestId: 'dispatch' });
    await settle();
    // Resolve availability one microtask later, so the refresh publishes after the
    // mutation has entered the service's promise queue but before its runner would start.
    finishValidation();
    queueMicrotask(finishAvailability);
    await refresh;
    await settle();
    expect(panel.posted[0]).toMatchObject({ type: 'inventory', inventory: applied });
    expect(uninstall).toHaveBeenCalledTimes(1);
    expect(mock.errors).toEqual([expect.stringContaining('refresh')]);
    expect(run).not.toHaveBeenCalled();
    expect(settled(panel)).toEqual(['dispatch']);
  });

  it('counts receipt and publication of one unrelated refresh only once during a retry', async () => {
    const availability = { enabled: true, commandAvailable: true, eligibleExtensionIds: [] };
    let finishAvailability!: () => void;
    const blocked = new Promise<typeof availability>((resolve) => (finishAvailability = () => resolve(availability)));
    const checkAvailability = vi.fn().mockResolvedValueOnce(availability).mockReturnValue(blocked);
    let refresh!: Promise<void>;
    const getInventory = vi.fn()
      .mockImplementationOnce(async () => {
        refresh = MatrixPanel.current!.refresh();
        await settle(); // receipt overlaps the first check
        return inv;
      })
      .mockImplementationOnce(async () => {
        finishAvailability();
        await refresh; // publication of the same inventory overlaps the retry
        return inv;
      });
    const run = vi.fn(async () => ({ code: 0, stdout: '', stderr: '' }));
    const panel = await open({
      inventory: { ...inventoryStub(() => inv), getInventory },
      experimentalApplyToAllProfiles: { availability: checkAvailability },
      mutations: new MutationService({ cliPath: 'fake', extraArgs: [], run }),
    });
    panel.receive({ ...install, requestId: 'stable' });
    await settle();
    await settle();
    expect(getInventory).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenCalledTimes(1);
    expect(settled(panel)).toEqual(['stable']);
    expect(mock.errors).toEqual([]);
  });

  it('stops after a second conflicting refresh and releases the queue', async () => {
    const getInventory = vi.fn(async () => {
      await MatrixPanel.current!.refresh();
      return inv;
    });
    const mutate = vi.fn();
    const panel = await open({
      inventory: { ...inventoryStub(() => inv), getInventory },
      mutations: { install: mutate },
    });
    panel.receive({ ...install, requestId: 'unstable' });
    await settle();
    expect(mutate).not.toHaveBeenCalled();
    expect(getInventory).toHaveBeenCalledTimes(2);
    expect(settled(panel)).toEqual(['unstable']);
    expect(mock.errors).toEqual([expect.stringContaining('refresh')]);

    getInventory.mockResolvedValueOnce(inv);
    panel.receive({ ...install, requestId: 'retry' });
    await settle();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(settled(panel)).toEqual(['unstable', 'retry']);
  });

  it('rechecks a queued uninstall after an experimental apply changes membership', async () => {
    let current = inv;
    const uninstall = vi.fn();
    const panel = await open({
      inventory: inventoryStub(() => current),
      mutations: { uninstall },
      experimentalApplyToAllProfiles: {
        availability: services.experimentalApplyToAllProfiles.availability,
        apply: async () => {
          current = {
            ...inv,
            extensions: inv.extensions.map((e) => ({ ...e, applyToAllProfiles: true, installedIn: ['default', 'aaa', 'bbb'] })),
          };
          return { kind: 'applied', displayName: 'Beta' };
        },
      },
    });
    panel.receive({ type: 'applyToAllProfiles', extId: 'pub.b', requestId: 'apply' });
    panel.receive({ ...install, profileId: 'aaa', install: false, requestId: 'stale' });
    await settle();
    expect(settled(panel)).toEqual(['apply', 'stale']);
    expect(uninstall).not.toHaveBeenCalled();
    expect(mock.errors).toEqual([]);
  });

  it('settles cancelled modal requests and stale changes without a mutation', async () => {
    const mutate = vi.fn();
    const panel = await open({ mutations: { install: mutate, uninstall: mutate } });
    panel.receive({ ...install, profileId: 'aaa', install: false, requestId: 'cancel' });
    panel.receive({ type: 'installInEveryProfile', extId: 'pub.b', requestId: 'bulk' });
    panel.receive({ ...install, extId: 'pub.a', install: false, requestId: 'applied' });
    await settle();
    expect(settled(panel)).toEqual(['cancel', 'bulk', 'applied']);
    expect(mutate).not.toHaveBeenCalled();
    expect(mock.errors).toEqual([]);
  });

  it('settles on CLI failure even if recovery fails and continues the queue', async () => {
    const getWorkspaceInventory = vi.fn().mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('failed recovery')).mockResolvedValue(undefined);
    const mutate = vi.fn().mockRejectedValueOnce(new Error('failed install')).mockResolvedValue(undefined);
    const panel = await open({ mutations: { install: mutate }, workspace: { getWorkspaceInventory } });
    panel.receive({ ...install, requestId: 'failed' });
    panel.receive({ ...install, requestId: 'retry' });
    await settle();
    expect(mock.errors).toEqual(['Personas: failed install']);
    expect(settled(panel)).toEqual(['failed', 'retry']);
    expect(mutate).toHaveBeenCalledTimes(2);
    expect(panel.posted.map((m) => m.type)).toEqual(['changeSettled', 'inventory', 'changeSettled']);
  });
});
