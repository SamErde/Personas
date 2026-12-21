import type { CleanupService } from './cleanup';
import {
  directInstallProfileIds,
  installInEveryProfileTargets,
  isAgentsWindowProfile,
  removeFromEveryProfileTargets,
} from './inventoryQueries';
import type { MutationService } from './mutations';
import type { Inventory, Profile } from './types';

type CleanupResults = Awaited<ReturnType<CleanupService['deleteFolders']>>;

/** The prompts and webview pushes the Extension Matrix rules need, kept free of the vscode API. */
export interface MatrixActionsUi {
  /** Shows a modal warning; resolves true only when the user picks `action`. */
  confirm(message: string, action: string): Promise<boolean>;
  /** Non-modal notice; never waits for the user, so it cannot hold up queued work. */
  inform(message: string): void;
  showCleanupResult(results: CleanupResults): void;
}

export interface MatrixActionsDeps {
  mutations: Pick<MutationService, 'install' | 'uninstall'>;
  cleanup: Pick<CleanupService, 'deleteFolders'>;
  ui: MatrixActionsUi;
  /** Read current membership independently of watcher updates and presentation refreshes. */
  readInventory(): Promise<Inventory>;
  refresh(): Promise<void>;
}

/**
 * The Extension Matrix's change rules: which clicks may change a profile, when to ask first, and
 * how a bulk run stops. The host checks membership again before each CLI call. Errors from
 * the CLI propagate to the caller, which reports them and re-syncs.
 */
export class MatrixActions {
  constructor(private readonly deps: MatrixActionsDeps) {}

  async toggleCell(inv: Inventory | undefined, extId: string, profileId: string, install: boolean): Promise<void> {
    // Messages cross a runtime boundary. A missing or falsy field must never mean uninstall.
    if (!inv || typeof install !== 'boolean') return this.deps.refresh();
    const flow = install ? EVERY_PROFILE.install : EVERY_PROFILE.remove;
    const profile = flow.targets(inv, extId).find((p) => p.id === profileId);
    if (!profile) return this.deps.refresh();

    const current = await this.deps.readInventory();
    if (!stillTarget(flow.targets(current, extId), profile)) return this.deps.refresh();
    if (!install) {
      const question = uninstallQuestion(current, extId, profile);
      if (question) {
        if (!await this.deps.ui.confirm(question, 'Uninstall')) return this.deps.refresh();
        // A modal can outlive the profile, its eligibility, or the effects the user agreed to.
        const after = await this.deps.readInventory();
        if (!stillTarget(flow.targets(after, extId), profile) || uninstallQuestion(after, extId, profile) !== question) {
          return this.deps.refresh();
        }
      }
    }

    await this.mutate(install, extId, profile);
    await this.deps.refresh();
  }

  /** "Install in every profile" / "Remove from every profile": one confirmation, then one CLI call per profile. */
  async everyProfile(inv: Inventory | undefined, extId: string, op: 'install' | 'remove'): Promise<void> {
    const ext = inv?.extensions.find((x) => x.id === extId);
    if (!inv || !ext) return this.deps.refresh();

    const flow = EVERY_PROFILE[op];
    const targets = flow.targets(inv, extId);
    if (targets.length === 0) {
      this.deps.ui.inform(flow.nothingToDo);
      return this.deps.refresh();
    }
    // Removal warns like the last-profile path in toggleCell whenever Default is a target.
    const cascade = op === 'remove' ? cascadeWarning(inv, targets.some((p) => p.isDefault)) : '';
    const confirmed = await this.deps.ui.confirm(
      `${flow.verb} "${ext.displayName}" ${flow.preposition} ${targets.length} profile(s)?\n\n${targets.map((p) => p.name).join('\n')}${cascade ? `\n\n${cascade}` : ''}`,
      flow.verb,
    );
    if (!confirmed) return this.deps.refresh();

    // A prompt or earlier CLI call can outlast a membership change. Stop before issuing
    // another call if the current inventory already rules out any remaining confirmed target.
    for (const [index, p] of targets.entries()) {
      const current = await this.deps.readInventory();
      const eligible = flow.targets(current, extId);
      const remaining = targets.slice(index);
      const removingDefault = op === 'remove' && remaining.some((target) => target.isDefault);
      if (remaining.some((target) => !stillTarget(eligible, target)) ||
          (removingDefault && cascadeWarning(current, true) !== cascade)) {
        this.deps.ui.inform('Profile membership changed. Stopped the remaining changes.');
        break;
      }
      await this.mutate(op === 'install', extId, p);
    }
    await this.deps.refresh();
  }

  async cleanup(inv: Inventory | undefined, folderNames: string[]): Promise<void> {
    if (!inv || folderNames.length === 0) return this.deps.refresh();
    // Confirm only host-known orphans. Cleanup resolves their paths again after the prompt.
    const requested = new Set(folderNames);
    const targets = inv.extensions
      .filter((e) => e.orphaned)
      .flatMap((e) =>
        e.versions
          .filter((v) => requested.has(v.folderName))
          .map((v) => ({ extensionId: e.id, folderName: v.folderName })),
      );
    if (targets.length === 0) {
      this.deps.ui.inform('None of the selected folders belong to an orphaned extension any more.');
      return this.deps.refresh();
    }
    const confirmed = await this.deps.ui.confirm(
      `Move ${targets.length} extension folder(s) to the Recycle Bin/Trash?\n\n${targets.map((t) => t.folderName).join('\n')}`,
      'Move to Trash',
    );
    if (!confirmed) return this.deps.refresh();
    this.deps.ui.showCleanupResult(await this.deps.cleanup.deleteFolders(targets));
    await this.deps.refresh();
  }

  /** The `code` CLI targets the Default profile by omitting `--profile`. */
  private mutate(install: boolean, extId: string, profile: Profile): Promise<void> {
    const profileName = profile.isDefault ? undefined : profile.name;
    return install
      ? this.deps.mutations.install(extId, profileName)
      : this.deps.mutations.uninstall(extId, profileName);
  }
}

function stillTarget(targets: Profile[], expected: Profile): boolean {
  return targets.some((p) => p.id === expected.id && p.name === expected.name && p.isDefault === expected.isDefault);
}

/** Only direct installs count toward the last-profile check. Removing from Default can also
 * affect inheriting profiles even if another direct install remains. */
function uninstallQuestion(inv: Inventory, extId: string, profile: Profile): string | undefined {
  const direct = directInstallProfileIds(inv, extId);
  const lastProfile = direct.length === 1 && direct[0] === profile.id;
  const cascade = cascadeWarning(inv, profile.isDefault);
  if (!lastProfile && !cascade) return undefined;
  const displayName = inv.extensions.find((e) => e.id === extId)?.displayName ?? extId;
  const question = lastProfile
    ? `"${displayName}" is installed only in the "${profile.name}" profile. Uninstall it from your last profile?`
    : `Uninstall "${displayName}" from the "${profile.name}" profile?`;
  return cascade ? `${question} ${cascade}` : question;
}

const EVERY_PROFILE = {
  install: {
    targets: installInEveryProfileTargets,
    verb: 'Install',
    preposition: 'into',
    nothingToDo: 'No eligible profiles need an install.',
  },
  remove: {
    targets: removeFromEveryProfileTargets,
    verb: 'Remove',
    preposition: 'from',
    nothingToDo: 'No eligible profiles have a direct install.',
  },
} as const;

/**
 * Sentence added to uninstall confirmations when the Default profile is affected and other
 * profiles inherit its extensions — they lose the extension too. Empty when not applicable.
 * The Agents window profile is left out: whether an extension runs there depends on VS Code
 * state Personas can't reliably check, so its column tooltip states the effect instead.
 */
function cascadeWarning(inv: Inventory, defaultIsAffected: boolean): string {
  const inheriting = defaultIsAffected
    ? inv.profiles.filter((p) => p.inheritsDefaultExtensions && !isAgentsWindowProfile(p))
    : [];
  return inheriting.length > 0
    ? `Profiles that inherit the Default profile's extensions (${inheriting.map((p) => p.name).join(', ')}) will also lose it.`
    : '';
}
