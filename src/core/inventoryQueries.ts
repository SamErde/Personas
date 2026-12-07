// Read-only questions about a composed Inventory, shared by the host and the webviews. The
// webview bundles import this module, so it must not import anything that needs Node.
import type { Inventory, ParseWarning, Profile, WorkspaceExtensionStatus } from './types';

/** Profiles a warning disabled: unreadable data, or a name the code CLI cannot tell apart. */
export function disabledProfileIds(inventory: Inventory): Set<string> {
  return new Set(inventory.warnings.flatMap((w) => w.affectedProfileIds));
}

/** Profile ids where the extension is directly installed (excludes profiles that only inherit it). */
export function directInstallProfileIds(inventory: Inventory, extId: string): string[] {
  const ext = inventory.extensions.find((e) => e.id === extId);
  if (!ext) return [];
  const nonInheriting = new Set(
    inventory.profiles.filter((p) => !p.inheritsDefaultExtensions).map((p) => p.id),
  );
  return ext.installedIn.filter((pid) => nonInheriting.has(pid));
}

/**
 * Profiles "Remove from every profile" should target: every profile the extension is directly
 * installed in (see directInstallProfileIds), minus any disabled by a parse warning.
 * Extensions applied to all profiles are never targeted: composeInventory propagates their id
 * into every profile's installedIn, so directInstallProfileIds cannot distinguish real
 * per-profile installs from that propagation — per-profile `--uninstall-extension` calls would
 * act on installs that don't exist per-profile. VS Code's native flag is the correct affordance.
 */
export function removeFromEveryProfileTargets(inventory: Inventory, extId: string): Profile[] {
  const ext = inventory.extensions.find((e) => e.id === extId);
  if (!ext || ext.applyToAllProfiles) return [];
  const disabledIds = disabledProfileIds(inventory);
  const direct = new Set(directInstallProfileIds(inventory, extId).filter((pid) => !disabledIds.has(pid)));
  return inventory.profiles.filter((p) => direct.has(p.id));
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
