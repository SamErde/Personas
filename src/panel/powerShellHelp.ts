import * as vscode from 'vscode';
import { openPowerShellSettings, openRemotePowerShellSettings } from './settingsActions';

export const powerShellProfilesDocsUrl =
  'https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_profiles';

const openSettings = 'Open PowerShell Settings';
const learnMore = 'Profiles on Microsoft Learn';

/** The help text. Modal dialogs show plain text, so each question sits on its own line above its answer. */
export const powerShellHelpDetail = [
  'How are paths found?',
  'Personas finds installations without starting PowerShell, then asks each detected edition for its canonical profile paths in the background. Profiles stay disabled during the probe.',
  '',
  'What does runtime discovery allow?',
  'Allow Runtime Discovery is on by default. Turn it off to use only passive discovery and the Windows registry fallback. ' +
    'If an automatic attempt fails, “Run … to resolve” retries the named executable once. Results are kept for this session.',
  '',
  'Can I create a missing profile?',
  'Yes, once its location is known and writable.',
].join('\n');

const desktopHelp = {
  detail: powerShellHelpDetail,
  settings: openPowerShellSettings,
};

const wslHelp = {
  detail: [
    'Personas discovers profiles for the connected WSL 2 user.',
    'Set "personas.powerShellProfiles.allowRuntimeDiscovery": true in Remote [WSL] settings (Preferences: Open Remote Settings (JSON)) to verify paths. The probe starts native PowerShell with profiles disabled.',
    'After verification, you can open an existing regular profile or copy its path. Use Refresh PowerShell Profiles to reread the inventory.',
  ].join('\n\n'),
  settings: openRemotePowerShellSettings,
};

const unsupportedHelp = {
  detail: 'PowerShell Profiles require a local desktop window or Personas running in the connected WSL 2 workspace extension host.',
  settings: undefined,
};

/** Show help and the settings shortcut for the extension's current environment. */
export async function showPowerShellHelp(wsl2WorkspaceHost = false): Promise<void> {
  const {detail, settings} = wsl2WorkspaceHost ? wslHelp : vscode.env.remoteName ? unsupportedHelp : desktopHelp;
  const choice = await vscode.window.showInformationMessage(
    'PowerShell Profiles help',
    { modal: true, detail },
    ...(settings ? [openSettings] : []),
    learnMore,
  );
  if (choice === openSettings) {
    await settings?.();
  } else if (choice === learnMore) {
    await vscode.env.openExternal(vscode.Uri.parse(powerShellProfilesDocsUrl));
  }
}
