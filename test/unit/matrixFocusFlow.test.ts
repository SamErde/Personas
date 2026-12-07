// @vitest-environment jsdom
// Drives the real Extension Matrix webview (main.ts) through host messages and checks where
// keyboard focus lands after each table rebuild.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Inventory } from '../../src/core/types';
import type { MatrixToHost } from '../../src/protocol';
import { checkbox, inv, loadMatrixWebview, nameOf, sendToMatrix as send, withInherited } from './matrixDom';

const posted: MatrixToHost[] = [];

function sendInventory(inventory: Inventory): void {
  send({ type: 'inventory', inventory, icons: {} });
}

const card = () => document.querySelector<HTMLElement>('.ext-card')!;
const filterInput = () => document.querySelector<HTMLInputElement>('.toolbar input[type="search"]')!;

function press(target: Element, key: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** Opens an extension's hover card from the keyboard and Tabs into it, returning the focused action. */
function focusCardAction(extension: string): HTMLElement {
  nameOf(extension).focus();
  press(nameOf(extension), 'Tab'); // a forward Tab from the name moves into the open card
  const action = document.activeElement as HTMLElement;
  expect(card().contains(action)).toBe(true);
  return action;
}

/** The inventory with the Gamma row, after Beta is gone. */
const withoutBeta: Inventory = { ...withInherited, extensions: withInherited.extensions.filter((e) => e.id !== 'pub.b') };

beforeAll(() => loadMatrixWebview(posted));

beforeEach(() => {
  (document.activeElement as HTMLElement | null)?.blur();
  filterInput().value = '';
  filterInput().dispatchEvent(new Event('input'));
  sendInventory(inv);
  posted.length = 0;
});

describe('focus through a toggle', () => {
  it('stays on the toggled cell while the change is pending and after it completes', () => {
    const box = checkbox('Beta', 'Default');
    box.focus();
    box.click();

    expect(posted).toContainEqual({ type: 'toggleCell', extId: 'pub.b', profileId: 'default', install: true });
    const pending = checkbox('Beta', 'Default');
    expect(pending).not.toBe(box); // the table was rebuilt
    expect(document.activeElement).toBe(pending);
    expect(pending.getAttribute('aria-disabled')).toBe('true');

    send({ type: 'pending', extId: 'pub.b', profileId: 'default' });
    expect(document.activeElement).toBe(checkbox('Beta', 'Default'));

    sendInventory({
      ...inv,
      extensions: inv.extensions.map((e) => (e.id === 'pub.b' ? { ...e, installedIn: ['default', 'aaa'] } : e)),
    });
    const done = checkbox('Beta', 'Default');
    expect(document.activeElement).toBe(done);
    expect(done.checked).toBe(true);
    expect(done.hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('focus through an unrelated refresh', () => {
  it('stays on the focused checkbox', () => {
    checkbox('Beta', 'Work').focus();

    sendInventory(withInherited);

    expect(document.activeElement).toBe(checkbox('Beta', 'Work'));
  });

  it('stays on a focused name without reopening a card the user closed', () => {
    nameOf('Beta').focus();
    expect(card().hidden).toBe(false); // keyboard focus opens the card
    press(nameOf('Beta'), 'Escape');
    expect(card().hidden).toBe(true);
    expect(document.activeElement).toBe(nameOf('Beta'));

    sendInventory(withInherited);

    expect(document.activeElement).toBe(nameOf('Beta'));
    expect(card().hidden).toBe(true);
  });
});

describe('focus when the focused row is removed', () => {
  it('moves to the same control in the nearest remaining row', () => {
    sendInventory(withInherited);
    checkbox('Beta', 'Work').focus();

    sendInventory(withoutBeta);

    expect(document.activeElement).toBe(checkbox('Gamma', 'Work'));
  });

  it("moves from the removed row's hover card to the nearest remaining row", () => {
    sendInventory(withInherited);
    focusCardAction('Beta');

    sendInventory(withoutBeta);

    expect(card().hidden).toBe(true);
    expect(document.activeElement).toBe(nameOf('Gamma'));
  });

  it('leaves focus in the hover card when its row survives the refresh', () => {
    const action = focusCardAction('Beta').dataset['action'];

    sendInventory(withInherited);

    expect(card().hidden).toBe(false);
    expect((document.activeElement as HTMLElement).dataset['action']).toBe(action);
  });
});

describe('focus outside the matrix', () => {
  it('is never taken by a rebuild', () => {
    const input = filterInput();
    input.focus();
    input.value = 'Be';
    input.dispatchEvent(new Event('input'));
    expect(document.activeElement).toBe(input);

    sendInventory(withInherited);
    send({ type: 'pending', extId: 'pub.b', profileId: 'default' });

    expect(document.activeElement).toBe(input);
  });
});

describe('Escape in the hover card', () => {
  it('closes the card and returns focus to the extension name that opened it', () => {
    press(focusCardAction('Beta'), 'Escape');

    expect(card().hidden).toBe(true);
    expect(document.activeElement).toBe(nameOf('Beta'));
  });
});

describe('focus when the webview does not own focus', () => {
  it('is not pulled back by a refresh after the user moved to another VS Code view', () => {
    checkbox('Beta', 'Work').focus();
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false); // the editor has focus now
    try {
      sendInventory(withInherited);

      expect(document.activeElement).not.toBe(checkbox('Beta', 'Work'));
    } finally {
      hasFocus.mockRestore();
    }
  });

  it('is not pulled back into the hover card by a refresh', () => {
    focusCardAction('Beta');
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    try {
      sendInventory(withInherited);

      expect(card().contains(document.activeElement)).toBe(false);
    } finally {
      hasFocus.mockRestore();
    }
  });
});

describe('the extension name as a button', () => {
  it('opens its hover card with Enter or Space after Escape closed it', () => {
    press(focusCardAction('Beta'), 'Escape');
    expect(card().hidden).toBe(true);

    press(nameOf('Beta'), 'Enter');
    expect(card().hidden).toBe(false);

    press(focusCardAction('Beta'), 'Escape');
    press(nameOf('Beta'), ' ');
    expect(card().hidden).toBe(false);
  });

  it('opens its hover card when clicked, as a screen reader activates a button', () => {
    press(focusCardAction('Beta'), 'Escape');

    nameOf('Beta').click();

    expect(card().hidden).toBe(false);
  });
});

describe('focus on a hidden hover card', () => {
  it('moves to the nearest remaining row when the card container held focus and its row is removed', () => {
    sendInventory(withInherited);
    focusCardAction('Beta');
    card().querySelector<HTMLElement>('[data-action="install-in-every-profile"]')!.focus();
    send({ type: 'pending', extId: 'pub.b', profileId: 'default' }); // card actions turn disabled
    expect(document.activeElement).toBe(card()); // syncOpenCard's fallback to the container

    sendInventory(withoutBeta);

    expect(card().hidden).toBe(true);
    expect(document.activeElement).toBe(nameOf('Gamma'));
  });
});

describe('experimental apply-to-all-profiles action', () => {
  it('appears only for a host-approved row and keeps the native guide beside it', () => {
    send({
      type: 'inventory',
      inventory: inv,
      icons: {},
      experimentalApplyToAllProfiles: {
        enabled: true,
        commandAvailable: true,
        eligibleExtensionIds: ['pub.b'],
      },
    });
    nameOf('Beta').focus();

    const labels = [...card().querySelectorAll<HTMLButtonElement>('.row-action')].map((button) => button.textContent);
    expect(labels).toContain('Apply to all profiles (Experimental)…');
    expect(labels).toContain('Use VS Code instead…');

    card().querySelector<HTMLButtonElement>('[data-action="apply-all-experimental"]')!.click();
    expect(posted).toContainEqual({ type: 'applyToAllProfiles', extId: 'pub.b' });
  });

  it('always retains the native guide when no experimental action is eligible', () => {
    nameOf('Beta').focus();
    expect(card().querySelector('[data-action="apply-all-experimental"]')).toBeNull();
    expect(card().querySelector('[data-action="apply-all-guide"]')?.textContent).toBe('Apply to all profiles…');
  });
});

describe('Remove from every profile availability', () => {
  const removeButton = () => card().querySelector<HTMLButtonElement>('[data-action="remove-from-every-profile"]');
  const installButton = () => card().querySelector<HTMLButtonElement>('[data-action="install-in-every-profile"]');

  it('does not offer Remove for an orphan with no direct owners, while keeping Install', () => {
    sendInventory({
      ...inv,
      extensions: [
        ...inv.extensions,
        { id: 'pub.orphan', displayName: 'Orphan', versions: [
          { version: '1.0.0', folderName: 'pub.orphan-1.0.0', fsPath: '/x/pub.orphan-1.0.0' },
        ], applyToAllProfiles: false, installedIn: [], orphaned: true },
      ],
    });
    nameOf('Orphan').focus();

    expect(removeButton()).toBeNull();
    expect(installButton()?.disabled).toBe(false);
  });

  it('offers Remove when a direct install is actionable', () => {
    nameOf('Beta').focus();

    expect(removeButton()?.disabled).toBe(false);
  });

  it('does not offer Remove when the only direct owner is disabled by a warning', () => {
    sendInventory({
      ...inv,
      warnings: [{ file: 'profiles/aaa/extensions.json', message: 'bad', affectedProfileIds: ['aaa'] }],
    });
    nameOf('Beta').focus();

    expect(removeButton()).toBeNull();
    expect(installButton()).not.toBeNull();
  });

  it('still offers Remove when another direct owner remains actionable', () => {
    sendInventory({
      ...inv,
      extensions: inv.extensions.map((e) => e.id === 'pub.b' ? { ...e, installedIn: ['default', 'aaa'] } : e),
      warnings: [{ file: 'profiles/aaa/extensions.json', message: 'bad', affectedProfileIds: ['aaa'] }],
    });
    nameOf('Beta').focus();

    expect(removeButton()?.disabled).toBe(false);
  });

  it('retains focus in the card when a refresh removes a focused Remove action', () => {
    nameOf('Beta').focus();
    removeButton()!.focus();

    sendInventory({
      ...inv,
      extensions: inv.extensions.map((e) => e.id === 'pub.b' ? { ...e, installedIn: [], orphaned: true } : e),
    });

    expect(removeButton()).toBeNull();
    expect(installButton()).not.toBeNull();
    expect(document.activeElement).toBe(card());
  });
});
