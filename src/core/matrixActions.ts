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
      const impact = uninstallImpact(current, extId, profile);
      if (impact.lastProfile || impact.inheriting.length > 0) {
        const question = uninstallQuestion(profile, impact);
        if (!await this.deps.ui.confirm(question, 'Uninstall')) return this.deps.refresh();
        // A modal can outlive the profile, its eligibility, or the effects the user agreed to.
        const after = await this.deps.readInventory();
        if (!stillTarget(flow.targets(after, extId), profile)) return this.deps.refresh();
        const latest = uninstallImpact(after, extId, profile);
        if (latest.lastProfile !== impact.lastProfile || latest.displayName !== impact.displayName ||
            !sameInheritors(latest.inheriting, impact.inheriting)) {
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
    const inheriting = op === 'remove' && targets.some((p) => p.isDefault) ? affectedInheritors(inv) : [];
    const cascade = cascadeWarning(inheriting);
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
          (removingDefault && !sameInheritors(affectedInheritors(current), inheriting))) {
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

type Inheritor = Pick<Profile, 'id' | 'name'>;

interface UninstallImpact {
  lastProfile: boolean;
  displayName: string;
  inheriting: Inheritor[];
}

/** Only direct installs count toward the last-profile check. Removing from Default can also
 * affect inheriting profiles even if another direct install remains. */
function uninstallImpact(inv: Inventory, extId: string, profile: Profile): UninstallImpact {
  const direct = directInstallProfileIds(inv, extId);
  return {
    lastProfile: direct.length === 1 && direct[0] === profile.id,
    displayName: inv.extensions.find((e) => e.id === extId)?.displayName ?? extId,
    inheriting: profile.isDefault ? affectedInheritors(inv) : [],
  };
}

function uninstallQuestion(profile: Profile, { lastProfile, displayName, inheriting }: UninstallImpact): string {
  const cascade = cascadeWarning(inheriting);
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

/** The Agents window profile is left out: whether an extension runs there depends on VS Code
 * state Personas can't reliably check, so its column tooltip states the effect instead. */
function affectedInheritors(inv: Inventory): Inheritor[] {
  return inv.profiles
    .filter((p) => p.inheritsDefaultExtensions && !isAgentsWindowProfile(p))
    .map(({ id, name }) => ({ id, name }));
}

// Distinct profiles (or even distinct lists of names) can render the same warning.
function sameInheritors(current: Inheritor[], expected: Inheritor[]): boolean {
  return current.length === expected.length &&
    current.every((p, i) => {
      const confirmed = expected.at(i);
      return confirmed !== undefined && p.id === confirmed.id && p.name === confirmed.name;
    });
}

function cascadeWarning(inheriting: Inheritor[]): string {
  return inheriting.length > 0
    ? `Profiles that inherit the Default profile's extensions (${inheriting.map((p) => p.name).join(', ')}) will also lose it.`
    : '';
}
