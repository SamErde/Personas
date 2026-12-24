import { describe, expect, it } from 'vitest';
import {
  areFsPathsEqual,
  findCli,
  fsPathKey,
  isFsPathContained,
  resolvePaths,
} from '../../src/core/paths';

describe('resolvePaths', () => {
  it('derives user data layout from globalStorage path (win32)', () => {
    const p = resolvePaths({
      globalStorageFsPath: 'C:\\Users\\sam\\AppData\\Roaming\\Code\\User\\globalStorage\\samerde.personas',
      extensionFsPath: 'C:\\Users\\sam\\.vscode\\extensions\\samerde.personas-0.1.0',
      platform: 'win32',
    });
    expect(p.userDir).toBe('C:\\Users\\sam\\AppData\\Roaming\\Code\\User');
    expect(p.storageJson).toBe('C:\\Users\\sam\\AppData\\Roaming\\Code\\User\\globalStorage\\storage.json');
    expect(p.profilesDir).toBe('C:\\Users\\sam\\AppData\\Roaming\\Code\\User\\profiles');
    expect(p.userDataDir).toBe('C:\\Users\\sam\\AppData\\Roaming\\Code');
    expect(p.extensionsDir).toBe('C:\\Users\\sam\\.vscode\\extensions');
    expect(p.globalExtensionsJson).toBe('C:\\Users\\sam\\.vscode\\extensions\\extensions.json');
    expect(p.obsoleteFile).toBe('C:\\Users\\sam\\.vscode\\extensions\\.obsolete');
  });

  it('derives layout on posix paths', () => {
    const p = resolvePaths({
      globalStorageFsPath: '/home/sam/.config/Code/User/globalStorage/samerde.personas',
      extensionFsPath: '/home/sam/.vscode/extensions/samerde.personas-0.1.0',
      platform: 'linux',
    });
    expect(p.userDir).toBe('/home/sam/.config/Code/User');
    expect(p.extensionsDir).toBe('/home/sam/.vscode/extensions');
  });

  it('derives the Linux portable layout from the running extension context', () => {
    const p = resolvePaths({
      globalStorageFsPath: '/opt/code/data/user-data/User/globalStorage/samerde.personas',
      extensionFsPath: '/opt/code/data/extensions/samerde.personas-1.5.0',
      platform: 'linux',
    });
    expect(p.userDataDir).toBe('/opt/code/data/user-data');
    expect(p.storageJson).toBe('/opt/code/data/user-data/User/globalStorage/storage.json');
    expect(p.extensionsDir).toBe('/opt/code/data/extensions');
  });

  it('derives the macOS sibling portable layout from the running extension context', () => {
    const p = resolvePaths({
      globalStorageFsPath: '/Applications/code-portable-data/user-data/User/globalStorage/samerde.personas',
      extensionFsPath: '/Applications/code-portable-data/extensions/samerde.personas-1.5.0',
      platform: 'darwin',
    });
    expect(p.userDataDir).toBe('/Applications/code-portable-data/user-data');
    expect(p.storageJson).toBe('/Applications/code-portable-data/user-data/User/globalStorage/storage.json');
    expect(p.extensionsDir).toBe('/Applications/code-portable-data/extensions');
  });
});

describe('findCli', () => {
  it('finds code.cmd two levels above appRoot on windows', () => {
    const appRoot = 'C:\\apps\\VSCode\\resources\\app';
    const expected = 'C:\\apps\\VSCode\\bin\\code.cmd';
    expect(findCli(appRoot, 'win32', (p) => p === expected)).toBe(expected);
  });

  it('finds code.cmd three levels above appRoot when nested under a commit-hash folder (real Windows installs and the @vscode/test-electron archive both use this layout)', () => {
    const appRoot = 'C:\\apps\\VSCode\\4fe60c8b1c\\resources\\app';
    const expected = 'C:\\apps\\VSCode\\bin\\code.cmd';
    expect(findCli(appRoot, 'win32', (p) => p === expected)).toBe(expected);
  });

  it('finds insiders CLI name', () => {
    const appRoot = 'C:\\apps\\Insiders\\resources\\app';
    const expected = 'C:\\apps\\Insiders\\bin\\code-insiders.cmd';
    expect(findCli(appRoot, 'win32', (p) => p === expected)).toBe(expected);
  });

  it('finds macOS CLI inside app bundle', () => {
    const appRoot = '/Applications/Visual Studio Code.app/Contents/Resources/app';
    const expected = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code';
    expect(findCli(appRoot, 'darwin', (p) => p === expected)).toBe(expected);
  });

  it('finds linux CLI two levels above appRoot', () => {
    const appRoot = '/usr/share/code/resources/app';
    const expected = '/usr/share/code/bin/code';
    expect(findCli(appRoot, 'linux', (p) => p === expected)).toBe(expected);
  });

  it('returns undefined when nothing exists', () => {
    expect(findCli('/nowhere/resources/app', 'linux', () => false)).toBeUndefined();
  });
});

describe('fsPath comparison', () => {
  it('treats a filesystem root as containing everything beneath it', () => {
    expect(isFsPathContained('/', '/etc/hosts')).toBe(true);
    expect(isFsPathContained('C:\\', 'c:\\Windows')).toBe(true);
  });

  it('does not treat a sibling sharing a name prefix as contained', () => {
    expect(isFsPathContained('/repo/app', '/repo/app-two')).toBe(false);
  });

  it('honours an explicit platform over the path shape', () => {
    expect(areFsPathsEqual('/Users/Me/App', '/users/me/app')).toBe(false);
    expect(areFsPathsEqual('/Users/Me/App', '/users/me/app', 'darwin')).toBe(true);
  });

  it('keys Windows paths with forward slashes and lower case', () => {
    expect(fsPathKey('C:\\Code\\.\\App\\')).toBe('c:/code/app');
    expect(fsPathKey('\\\\Server\\Share\\Dir')).toBe('//server/share/dir');
  });

  it('folds case in macOS keys, whose default volumes are case-insensitive', () => {
    expect(fsPathKey('/Users/Me/Code/App/', 'darwin')).toBe('/users/me/code/app');
  });

  it('preserves case in Linux keys and keeps a backslash as a file-name character', () => {
    expect(fsPathKey('/home/Me/a\\b/', 'linux')).toBe('/home/Me/a\\b');
  });

  it('keys a filesystem root as the root', () => {
    expect(fsPathKey('/', 'linux')).toBe('/');
    expect(fsPathKey('D:\\', 'win32')).toBe('d:/');
  });

  it('removes dot segments from POSIX keys', () => {
    expect(fsPathKey('/repo/./a/../b', 'linux')).toBe('/repo/b');
  });
});
