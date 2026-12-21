// @vitest-environment jsdom
// Drives the real Extension Matrix webview (main.ts) through host messages and checks where
// keyboard focus lands after each table rebuild.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

function requestIds(): string[] {
  return posted.flatMap((m) => 'requestId' in m ? [m.requestId] : []);
}

afterEach(() => {
  for (const requestId of requestIds()) send({ type: 'changeSettled', requestId });
});

describe('focus through a toggle', () => {
  it('blocks a duplicate click across a watcher refresh during install', () => {
    checkbox('Beta', 'Default').focus();
    checkbox('Beta', 'Default').click();
    sendInventory(inv);
    const pending = checkbox('Beta', 'Default');
    pending.click();
    expect(posted.filter((m) => m.type === 'toggleCell')).toHaveLength(1);
    expect(document.activeElement).toBe(pending);
    expect(pending.getAttribute('aria-disabled')).toBe('true');
  });

  it('stays on the toggled cell while the change is pending and after it completes', () => {
    const box = checkbox('Beta', 'Default');
    box.focus();
    box.click();

    const requestId = requestIds()[0]!;
    expect(posted).toContainEqual({ type: 'toggleCell', extId: 'pub.b', profileId: 'default', install: true, requestId });
    const pending = checkbox('Beta', 'Default');
    expect(pending).not.toBe(box); // the table was rebuilt
    expect(document.activeElement).toBe(pending);
    expect(pending.getAttribute('aria-disabled')).toBe('true');

    sendInventory({
      ...inv,
      extensions: inv.extensions.map((e) => (e.id === 'pub.b' ? { ...e, installedIn: ['default', 'aaa'] } : e)),
    });
    expect(document.activeElement).toBe(checkbox('Beta', 'Default'));
    expect(checkbox('Beta', 'Default').getAttribute('aria-disabled')).toBe('true');
    send({ type: 'changeSettled', requestId });
    const done = checkbox('Beta', 'Default');
    expect(document.activeElement).toBe(done);
    expect(done.checked).toBe(true);
    expect(done.hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('independent pending requests', () => {
  it('keeps a queued change on the same row locked through refresh and another completion', () => {
    checkbox('Beta', 'Default').click();
    checkbox('Beta', 'Work').focus();
    checkbox('Beta', 'Work').click();
    const [first, second] = requestIds();
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(first).not.toBe(second);

    sendInventory(inv);
    send({ type: 'changeSettled', requestId: first! });
    expect(checkbox('Beta', 'Default').hasAttribute('aria-disabled')).toBe(false);
    expect(checkbox('Beta', 'Work').getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(checkbox('Beta', 'Work'));
    checkbox('Beta', 'Default').click(); // reuse this control before a replay of its first completion
    send({ type: 'changeSettled', requestId: first! });
    send({ type: 'changeSettled', requestId: second! });
    expect(checkbox('Beta', 'Default').getAttribute('aria-disabled')).toBe('true');
    expect(checkbox('Beta', 'Work').hasAttribute('aria-disabled')).toBe(false);
  });

  it.each(['install-in-every-profile', 'remove-from-every-profile'])('locks the row during %s, leaving other rows independent', (action) => {
    sendInventory(withInherited);
    checkbox('Gamma', 'Work').click();
    nameOf('Beta').focus();
    const button = () => card().querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
    button().focus();
    button().click();
    const [other, bulk] = requestIds();
    sendInventory(withInherited);
    send({ type: 'changeSettled', requestId: other! });
    expect(document.activeElement).toBe(card());
    expect(button().disabled).toBe(true);
    expect(checkbox('Gamma', 'Work').hasAttribute('aria-disabled')).toBe(false);
    expect(checkbox('Beta', 'Work').getAttribute('aria-disabled')).toBe('true');
    checkbox('Beta', 'Default').click();
    button().click();
    expect(requestIds()).toHaveLength(2);
    send({ type: 'orphans', orphans: [] });
    send({ type: 'cleanupResult', results: [{ folderName: 'pub.old-1.0.0', ok: false, error: 'skipped' }] });
    sendInventory(withInherited);
    expect(checkbox('Beta', 'Work').getAttribute('aria-disabled')).toBe('true');
    send({ type: 'changeSettled', requestId: bulk! });
    expect(checkbox('Beta', 'Work').hasAttribute('aria-disabled')).toBe(false);
    const warning = document.querySelector<HTMLElement>('.content .warning')!;
    expect(warning.textContent).toContain('pub.old-1.0.0 (skipped)');
    warning.querySelector('button')!.click();
    nameOf('Beta').focus();
    expect(button().disabled).toBe(false);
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
    checkbox('Beta', 'Default').click();
    const input = filterInput();
    input.focus();
    input.value = 'Be';
    input.dispatchEvent(new Event('input'));
    expect(document.activeElement).toBe(input);

    sendInventory(withInherited);
    send({ type: 'changeSettled', requestId: requestIds()[0]! });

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
    checkbox('Beta', 'Default').click(); // card actions turn disabled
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
    expect(posted).toContainEqual({ type: 'applyToAllProfiles', extId: 'pub.b', requestId: expect.any(String) });
    sendInventory(inv);
    expect(checkbox('Beta', 'Work').getAttribute('aria-disabled')).toBe('true');
    expect(checkbox('Beta', 'Default').getAttribute('aria-disabled')).toBe('true');
    send({ type: 'changeSettled', requestId: requestIds()[0]! });
    expect(checkbox('Beta', 'Default').hasAttribute('aria-disabled')).toBe(false);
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
