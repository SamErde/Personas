// Read-only questions about a composed Inventory, shared by the host and the webviews. The
// webview bundles import this module, so it must not import anything that needs Node.
import type { ExtensionRecord, Inventory, ParseWarning, Profile, WorkspaceExtensionStatus } from './types';

/** Profile ids where the extension is directly installed (excludes profiles that only inherit it). */
export function directInstallProfileIds(inventory: Inventory, extId: string): string[] {
  const ext = inventory.extensions.find((e) => e.id === extId);
  if (!ext) return [];
  const nonInheriting = new Set(
    inventory.profiles.filter((p) => !p.inheritsDefaultExtensions).map((p) => p.id),
  );
  return ext.installedIn.filter((pid) => nonInheriting.has(pid));
}

/** Each set holds the profiles that one kind of warning names. */
export interface ProfileWarnings {
  /** These profiles' installed extensions are unknown because a list could not be read. A
   *  profile that uses Default's extensions is in this set whenever Default is. */
  unreadable: Set<string>;
  /** The code CLI cannot target these profiles because their name is shared or shadows Default. */
  duplicateName: Set<string>;
  /** VS Code's profile registry could not be read, so changes to these profiles are disabled. */
  profileRegistry: Set<string>;
}

export function profileWarnings(inventory: Inventory): ProfileWarnings {
  const named = (kind: ParseWarning['kind']) =>
    new Set(inventory.warnings.filter((w) => w.kind === kind).flatMap((w) => w.affectedProfileIds));
  const unreadable = named(undefined);
  if (unreadable.has('default')) {
    for (const profile of inventory.profiles) if (profile.inheritsDefaultExtensions) unreadable.add(profile.id);
  }
  return { unreadable, duplicateName: named('duplicateName'), profileRegistry: named('profileRegistry') };
}

/** What is known about an extension's install in one profile. Unknown means the profile's list,
 * or the Default list it uses, could not be read. */
export type InstallState = 'installed' | 'notInstalled' | 'unknown';

/** Why a cell cannot install or uninstall. */
export type ReadOnlyReason =
  /** The row exists only in the current workspace, so no profile action applies. */
  | 'workspaceOnly'
  /** The profile uses the Default profile's extensions instead of its own. */
  | 'inheritsDefault'
  /** The profile's extension list could not be read. */
  | 'unreadable'
  /** The code CLI cannot tell this profile apart by name. */
  | 'duplicateName'
  /** VS Code's profile registry could not be read, so no change is safe to target. */
  | 'profileRegistry'
  /** VS Code applies the extension to every profile; only VS Code can change that. */
  | 'appliedToAllProfiles';

export interface ProfileCell {
  profileId: string;
  install: InstallState;
  /** The reason is absent when the cell is a writable checkbox. */
  readOnlyReason?: ReadOnlyReason;
}

/** Works out what is known about one cell's install, separately from whether the cell can act.
 * Checks run from the reason that holds for the whole row to the reasons tied to one profile. */
export function profileCell(profile: Profile, extension: ExtensionRecord | undefined, warned: ProfileWarnings): ProfileCell {
  const cell = (install: InstallState, readOnlyReason?: ReadOnlyReason): ProfileCell => ({
    profileId: profile.id,
    install,
    ...(readOnlyReason ? { readOnlyReason } : {}),
  });
  if (!extension) return cell('notInstalled', 'workspaceOnly');
  // VS Code applies these extensions to every profile, whichever manifest carried the flag.
  if (extension.applyToAllProfiles) return cell('installed', 'appliedToAllProfiles');
  const install: InstallState = warned.unreadable.has(profile.id)
    ? 'unknown'
    : extension.installedIn.includes(profile.id)
      ? 'installed'
      : 'notInstalled';
  return cell(install, profileReadOnlyReason(profile, warned));
}

function profileReadOnlyReason(profile: Profile, warned: ProfileWarnings): ReadOnlyReason | undefined {
  if (profile.inheritsDefaultExtensions) return 'inheritsDefault';
  if (warned.unreadable.has(profile.id)) return 'unreadable';
  if (warned.profileRegistry.has(profile.id)) return 'profileRegistry';
  if (warned.duplicateName.has(profile.id)) return 'duplicateName';
  return undefined;
}

// Propagated membership (inherited or applied to all) must never authorize a profile CLI call.
function changeTargets(inventory: Inventory, extId: string, install: boolean): Profile[] {
  const extension = inventory.extensions.find((e) => e.id === extId);
  const warned = profileWarnings(inventory);
  return inventory.profiles.filter((profile) => {
    const cell = profileCell(profile, extension, warned);
    return !cell.readOnlyReason && cell.install === (install ? 'notInstalled' : 'installed');
  });
}

export function installInEveryProfileTargets(inventory: Inventory, extId: string): Profile[] {
  return changeTargets(inventory, extId, true);
}

export function removeFromEveryProfileTargets(inventory: Inventory, extId: string): Profile[] {
  return changeTargets(inventory, extId, false);
}

export function orphanCount(inventory: Inventory): number {
  return inventory.extensions.filter((e) => e.orphaned).length;
}

/** Whether the workspace column offers the hand-off to VS Code's own "Enable (Workspace)" /
 * "Disable (Workspace)" actions (ADR-0003): for Enabled (which includes Workspace-local) and
 * Not enabled; never for Not installed in profile or Unknown. */
export function offersWorkspaceEnablementGuide(status: WorkspaceExtensionStatus): boolean {
  return status.state === 'enabled' || status.state === 'notEnabled';
}

/** Registry `location` of VS Code's built-in profile for its separate Agents window. The only
 * on-disk marker: the registry stores no id or internal flag (docs/spikes/findings.md). */
const AGENTS_WINDOW_PROFILE_LOCATION = 'builtin/agents';

/** VS Code's Agents window profile, by exact registry location; a user profile merely named
 * "Agents" is an ordinary profile. */
export function isAgentsWindowProfile(profile: Profile): boolean {
  return !profile.isDefault && profile.id === AGENTS_WINDOW_PROFILE_LOCATION;
}

/** A profile's plain name, as read aloud and in accessible names: the Agents window profile is
 * named for the window it serves. */
export function profileName(profile: Profile): string {
  return isAgentsWindowProfile(profile) ? 'Agents window' : profile.name;
}

/** How a profile is named in the matrix and Home: its plain name, with a leading ⤷ marking one
 * that uses Default's extensions. */
export function profileLabel(profile: Profile): { label: string; tooltip?: string } {
  if (isAgentsWindowProfile(profile)) {
    return {
      label: `⤷ ${profileName(profile)}`,
      tooltip:
        "VS Code's built-in profile for its separate Agents window. It uses the Default profile's extensions, " +
        'so this column always matches Default. Extensions removed from Default are removed here too.',
    };
  }
  if (profile.inheritsDefaultExtensions) {
    return { label: `⤷ ${profile.name}`, tooltip: "Uses the Default profile's extensions." };
  }
  return { label: profile.name };
}

/** The inventory as shown when the `personas.showAgentsWindowProfile` setting is off. */
export function withoutAgentsWindowProfile(inventory: Inventory): Inventory {
  return { ...inventory, profiles: inventory.profiles.filter((p) => !isAgentsWindowProfile(p)) };
}
