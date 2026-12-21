import * as vscode from 'vscode';
import { buildOrphanInfos } from '../core/cleanup';
import { MatrixActions } from '../core/matrixActions';
import { asError } from '../core/errors';
import { offersWorkspaceEnablementGuide } from '../core/inventoryQueries';
import type { Inventory, WorkspaceInventory } from '../core/types';
import type { HostToMatrix, MatrixToHost, MatrixViewState } from '../protocol';
import type { Services } from '../servicesFactory';
import { statFolder } from './fsStat';
import { shownInventory } from './profileVisibility';
import { createNonce, matrixContentSecurityPolicy, renderContentSecurityPolicyMeta } from './webviewSecurity';

export class MatrixPanel {
  static current: MatrixPanel | undefined;

  /**
   * The matrix's view state, kept in memory for the extension host's session. Hiding the panel
   * keeps its webview (retainContextWhenHidden), but closing it destroys the webview's state, so
   * the host holds the view and sends it to the next panel. It is not saved across restarts.
   */
  private static sessionViewState: MatrixViewState | undefined;
  // The CLI service outlives a panel. Keep validation, confirmation and execution together
  // even if the user closes the panel and starts another change from a new one.
  private static changeQueue: Promise<void> = Promise.resolve();
  private static inventoryRevision = 0;
  private static publishedRevision = 0;

  static show(context: vscode.ExtensionContext, services: Services): void {
    MatrixPanel.open(context, services, undefined);
  }

  /**
   * Opens the panel in the terminal "can't manage profiles here" state instead of the matrix.
   * Per the design spec's error-handling class 1, the panel must never be a blank screen even
   * when the environment is unsupported — the webview renders `reason` once it signals ready.
   */
  static showUnsupported(context: vscode.ExtensionContext, reason: string): void {
    MatrixPanel.open(context, undefined, reason);
  }

  private static open(context: vscode.ExtensionContext, services: Services | undefined, reason: string | undefined): void {
    if (MatrixPanel.current) {
      MatrixPanel.current.panel.reveal();
      return;
    }
    const localResourceRoots = [vscode.Uri.joinPath(context.extensionUri, 'dist')];
    // Icons are served straight from the extensions folder; unsupported mode shows none.
    if (services) localResourceRoots.push(vscode.Uri.file(services.paths.extensionsDir));
    const panel = vscode.window.createWebviewPanel('personas.matrix', 'Extension Matrix', vscode.ViewColumn.One, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots,
    });
    MatrixPanel.current = new MatrixPanel(panel, context, services, reason);
  }

  private lastInventory: Inventory | undefined;
  private lastWorkspace: WorkspaceInventory | undefined;
  private refreshQueue: Promise<void> = Promise.resolve();
  private messageQueue: Promise<void> = Promise.resolve();
  private readonly actions: MatrixActions | undefined;
  private readonly undelivered = new Set<string>();

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    context: vscode.ExtensionContext,
    private readonly services: Services | undefined,
    /** Set only by `showUnsupported`. When defined, the panel is permanently in the terminal
     *  can't-manage state and every mutating message is guarded out in `onMessage`. */
    private readonly unsupportedReason: string | undefined,
  ) {
    // The change queue permits one validation at a time. Watcher refreshes run independently
    // and can publish newer membership while the older scan is still reading package metadata.
    let checkedRevision = -1;
    let publicationLimit = -1;
    const isCurrent = () =>
      checkedRevision === MatrixPanel.inventoryRevision && MatrixPanel.publishedRevision <= publicationLimit;
    const requireCurrent = () => {
      if (!isCurrent()) {
        throw new Error('The matrix refreshed during validation. Review the current profiles and try again.');
      }
    };
    this.actions = services && new MatrixActions({
      mutations: {
        install: (id, profile) => services.mutations.install(id, profile, requireCurrent),
        uninstall: (id, profile) => services.mutations.uninstall(id, profile, requireCurrent),
      },
      cleanup: services.cleanup,
      ui: {
        confirm: async (message, action) =>
          (await vscode.window.showWarningMessage(message, { modal: true }, action)) === action,
        // Not awaited, for the same reason as the error notification in guard().
        inform: (message) => void vscode.window.showInformationMessage(message),
        showCleanupResult: (results) => this.post({ type: 'cleanupResult', results }),
      },
      readInventory: async () => {
        checkedRevision = MatrixPanel.inventoryRevision;
        publicationLimit = MatrixPanel.publishedRevision;
        const inventory = await services.inventory.getInventory();
        if (isCurrent()) return inventory;
        // Retry once. This scan starts after the latest snapshot arrived, so publishing that
        // same snapshot cannot exhaust the retry. Another receipt still invalidates it.
        checkedRevision = MatrixPanel.inventoryRevision;
        publicationLimit = checkedRevision;
        const retry = await services.inventory.getInventory();
        requireCurrent();
        return retry;
      },
      refresh: () => this.refresh(),
    });
    panel.webview.html = this.html(context);
    panel.onDidDispose(() => (MatrixPanel.current = undefined));
    panel.onDidChangeViewState(() => {
      if (panel.visible && this.undelivered.size) {
        // The inventory preceding the completion may also have been missed while hidden.
        void this.refresh().catch(() => {
          this.retrySettlements();
        });
      }
    });
    panel.webview.onDidReceiveMessage((m: MatrixToHost) => {
      // View state is presentation only, so it is kept at once instead of waiting behind a slow
      // refresh: a panel reopened in the meantime must find the latest view.
      if (m.type === 'viewState') {
        MatrixPanel.sessionViewState = m.state;
        return;
      }
      const changesState = m.type === 'toggleCell' || m.type === 'applyToAllProfiles' ||
        m.type === 'installInEveryProfile' || m.type === 'removeFromEveryProfile' || m.type === 'cleanup';
      void this.enqueue(async () => {
        try {
          await this.onMessage(m);
        } finally {
          // Includes cancellation, stale requests and errors even if recovery refresh fails.
          if ('requestId' in m && MatrixPanel.current === this) await this.settle(m.requestId);
        }
      }, changesState);
    });
  }

  /**
   * Handles panel work one item at a time, so a confirm-then-change flow can't interleave with
   * another one acting on the same (by then stale) `lastInventory`. Every item runs through
   * guard(), so a failure never stalls the queue.
   */
  private enqueue(work: () => Promise<void>, changesState = false): Promise<void> {
    const ready = changesState ? Promise.all([this.messageQueue, MatrixPanel.changeQueue]) : this.messageQueue;
    const task = ready.then(work);
    this.messageQueue = task.catch(() => undefined);
    if (changesState) MatrixPanel.changeQueue = this.messageQueue;
    return task;
  }

  refresh(): Promise<void> {
    // A change from a closed panel may finish while its replacement is showing stale data.
    if (MatrixPanel.current !== this) return MatrixPanel.current?.refresh() ?? Promise.resolve();
    // A mutation refresh can race a watcher refresh. Serialize complete snapshots so inventory and
    // workspace composition from different runs can never be mixed, and keep the queue usable when
    // an individual refresh rejects.
    const task = this.refreshQueue.then(() => this.performRefresh());
    this.refreshQueue = task.catch(() => undefined);
    return task;
  }

  private async performRefresh(): Promise<void> {
    if (!this.services) return; // unsupported mode — nothing to read; see onMessage's guard.
    const snapshot = await this.services.inventory.getInventorySnapshot();
    // Membership is already known here. Invalidate older reads before awaiting workspace
    // and command discovery, even if the panel closed while its change was still running.
    const revision = ++MatrixPanel.inventoryRevision;
    if (MatrixPanel.current !== this) return;
    const { inventory } = snapshot;
    const workspace = await this.services.workspace.getWorkspaceInventory(snapshot);
    const experimentalApplyToAllProfiles =
      await this.services.experimentalApplyToAllProfiles.availability(inventory);
    if (MatrixPanel.current !== this) return; // disposed while reading
    const icons: Record<string, string> = {};
    for (const ext of inventory.extensions) {
      if (ext.iconFsPath) {
        icons[ext.id] = this.panel.webview.asWebviewUri(vscode.Uri.file(ext.iconFsPath)).toString();
      }
    }
    MatrixPanel.publishedRevision = revision;
    this.lastInventory = inventory;
    this.lastWorkspace = workspace;
    this.post({
      type: 'inventory',
      inventory: shownInventory(inventory),
      ...(workspace ? { workspace } : {}),
      icons,
      experimentalApplyToAllProfiles,
    });
    this.retrySettlements();
  }

  /**
   * Ensures inventory is fresh, then opens the cleanup (orphan-review) view — the same effect as
   * the webview's own "Review…" button, but invoked externally through the
   * `personas.reviewOrphans` command (extension.ts), which Home runs. No-op in the unsupported
   * terminal state, since there is nothing to review there.
   */
  async openCleanup(): Promise<void> {
    const services = this.services;
    if (!services) return;
    await this.enqueue(() =>
      this.guard(async () => {
        await this.refresh();
        await this.postOrphans(services);
      }),
    );
  }

  private async postOrphans(services: Services): Promise<void> {
    const inv = this.lastInventory ?? (await services.inventory.getInventory());
    const orphans = await buildOrphanInfos(inv, statFolder);
    this.post({ type: 'orphans', orphans });
  }

  private post(message: HostToMatrix): void {
    if (MatrixPanel.current === this) void this.panel.webview.postMessage(message);
  }

  private async settle(requestId: string): Promise<void> {
    this.undelivered.add(requestId);
    const message: HostToMatrix = { type: 'changeSettled', requestId };
    try {
      if (await this.panel.webview.postMessage(message)) this.undelivered.delete(requestId);
    } catch {
      // A retained panel can be unavailable. Retry on refresh or reveal while it lives.
    }
  }

  private retrySettlements(): void {
    for (const id of this.undelivered) void this.settle(id);
  }

  private async onMessage(m: MatrixToHost): Promise<void> {
    const services = this.services;
    const actions = this.actions;
    if (!services || !actions) {
      // Terminal state (see showUnsupported): there are no services to act on, so every
      // message type is guarded out except 'ready', which (re-)announces the can't-manage
      // state instead of refreshing — this covers a fresh webview load and the narrow startup
      // race before the toolbar detaches (the webview's 'unsupported' handler removes it).
      if (m.type === 'ready') this.post({ type: 'unsupported', reason: this.unsupportedReason ?? '' });
      return;
    }
    switch (m.type) {
      case 'ready':
        // A reopened panel starts from the session's last view, before its first inventory.
        if (MatrixPanel.sessionViewState) this.post({ type: 'viewState', state: MatrixPanel.sessionViewState });
        await this.guard(() => this.refresh());
        return;
      case 'viewState':
        return; // kept on arrival, outside the queue (see the constructor)
      case 'refresh':
        await this.guard(() => this.refresh());
        return;
      case 'toggleCell':
        await this.guard(() => actions.toggleCell(this.lastInventory, m.extId, m.profileId, m.install));
        return;
      case 'applyToAllProfiles':
        await this.guard(() => this.applyToAllProfiles(m.extId));
        return;
      case 'showApplyToAllProfilesGuide':
        await this.guard(() => this.showApplyToAllProfilesGuide(m.extId));
        return;
      case 'showWorkspaceEnablementGuide':
        await this.guard(() => this.showWorkspaceEnablementGuide(m.extId));
        return;
      case 'installInEveryProfile':
        await this.guard(() => actions.everyProfile(this.lastInventory, m.extId, 'install'));
        return;
      case 'removeFromEveryProfile':
        await this.guard(() => actions.everyProfile(this.lastInventory, m.extId, 'remove'));
        return;
      case 'openExtensionPage':
        await this.guard(() => this.openExtensionPage(m.extId));
        return;
      case 'requestOrphans':
        await this.guard(() => this.postOrphans(services));
        return;
      case 'cleanup':
        await this.guard(() => actions.cleanup(this.lastInventory, m.folderNames));
        return;
    }
  }

  /** Runs an action; on failure shows the error and re-syncs the UI from disk. */
  private async guard(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (e) {
      const detail = asError(e).message;
      // Not awaited: a non-modal notification settles only when dismissed, and waiting on it would
      // hold up every message queued behind this one.
      void vscode.window.showErrorMessage(`Personas: ${detail}`, 'Copy Details').then((pick) => {
        if (pick === 'Copy Details') void vscode.env.clipboard.writeText(detail);
      });
      await this.refresh();
    }
  }

  private async applyToAllProfiles(extId: string): Promise<void> {
    const service = this.services?.experimentalApplyToAllProfiles;
    if (!service) return;
    const result = await service.apply(extId, async (displayName) => {
      const action = 'Apply (Experimental)';
      const message =
        `Apply "${displayName}" to all profiles using an experimental VS Code command?\n\n` +
        'The command is undocumented and may change or stop working in a future VS Code release.';
      return (await vscode.window.showWarningMessage(message, { modal: true }, action)) === action;
    });

    if (result.kind === 'fallback') {
      await this.showApplyToAllProfilesGuide(extId);
      void vscode.window.showInformationMessage(`${result.reason} Opened the supported VS Code flow instead.`);
    } else if (result.kind === 'alreadyApplied') {
      void vscode.window.showInformationMessage(`"${result.displayName}" is already applied to all profiles.`);
    } else if (result.kind === 'applied') {
      void vscode.window.showInformationMessage(`Applied "${result.displayName}" to all profiles.`);
    }
    await this.refresh();
  }

  /** Guided fallback: focus the extension in VS Code's supported Extensions view. */
  private async showApplyToAllProfilesGuide(extId: string): Promise<void> {
    await vscode.commands.executeCommand('workbench.extensions.search', `@id:${extId}`);
    void vscode.window.showInformationMessage(
      'Right-click the extension in the Extensions view and choose "Apply Extension to all Profiles".',
    );
  }

  /**
   * Guided hand-off (ADR-0003): no official CLI persists workspace enablement (`code
   * --disable-extension` lasts one launch), so focus the extension in the Extensions view, where
   * VS Code's own "Enable (Workspace)" / "Disable (Workspace)" actions live.
   */
  private async showWorkspaceEnablementGuide(extId: string): Promise<void> {
    // Same defense-in-depth as openExtensionPage: only act on an id the last workspace
    // inventory offered the hand-off for — an unknown/stale id re-syncs instead.
    const status = this.lastWorkspace?.extensions.find((x) => x.id === extId);
    if (!status || !offersWorkspaceEnablementGuide(status)) {
      await this.refresh();
      return;
    }
    await vscode.commands.executeCommand('workbench.extensions.search', `@id:${extId}`);
    void vscode.window.showInformationMessage(
      'Use "Disable (Workspace)" or "Enable (Workspace)" on the extension in the Extensions view, then restart extensions when VS Code prompts.',
    );
  }

  /**
   * Opens VS Code's own extension page for `extId` — used by the hover card's name link.
   * Honest network note: VS Code's `extension.open` implementation queries its gallery service
   * as part of opening the page. Personas itself makes no network calls — the navigation is
   * user-initiated, and any Marketplace contact is VS Code's own, governed by VS Code's settings.
   */
  private async openExtensionPage(extId: string): Promise<void> {
    // Same defense-in-depth as MatrixActions: only act on ids present in the
    // last inventory the webview could have rendered — an unknown/stale id re-syncs instead.
    const ext = this.lastInventory?.extensions.find((x) => x.id === extId);
    if (!ext) {
      await this.refresh();
      return;
    }
    await vscode.commands.executeCommand('extension.open', extId);
  }

  private html(context: vscode.ExtensionContext): string {
    const w = this.panel.webview;
    const script = w.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview.js'));
    const style = w.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview.css'));
    const nonce = createNonce();
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
${renderContentSecurityPolicyMeta(matrixContentSecurityPolicy(w.cspSource, nonce))}
<link rel="stylesheet" href="${style}">
<title>Extension Matrix</title>
</head>
<body>
<div id="app">Loading…</div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}
