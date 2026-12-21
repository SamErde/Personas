import { afterEach, expect, it, vi } from 'vitest';
import * as path from 'node:path';
import { GitConfigService, type GitConfigResult, type GitConfigSnapshot, type GitRepository } from '../../src/git/configService';
import { GitConfigurationView, type GitNode } from '../../src/panel/gitConfigurationView';

vi.mock('node:fs/promises', () => ({ access: async () => undefined, realpath: async (folder: string) => folder }));

/** The parts of VS Code the view touches. The tests drive its events and read what the view set. */
const mock = vi.hoisted(() => ({
  remoteName: undefined as string | undefined,
  activeFile: undefined as string | undefined,
  activeScheme: 'file',
  /** Whether the editor area has a tab open, with or without a text editor in it. */
  tabOpen: false,
  otherTabOpen: false,
  workspaceFolders: [] as string[],
  tree: { visible: true, message: undefined as string | undefined, description: undefined as string | undefined },
  treeChanged: vi.fn(),
  visibility: (() => undefined) as () => void,
  editorChanged: (() => undefined) as () => void,
  tabsChanged: (() => undefined) as () => void,
  groupsChanged: (() => undefined) as () => void,
  watchers: [] as { base: string; pattern: string; disposed: boolean; fire(file: string): void }[],
}));
vi.mock('vscode', () => {
  const uri = (fsPath: string, scheme = 'file') => ({ scheme, fsPath });
  class EventEmitter {
    event = () => ({ dispose: () => undefined });
    fire = mock.treeChanged;
    dispose(): void {}
  }
  class TreeItem {
    description?: string;
    contextValue?: string;
    constructor(public label: string, public collapsibleState = 0) {}
  }
  return {
    EventEmitter,
    TreeItem,
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ThemeIcon: class { constructor(public id: string) {} },
    Uri: { file: uri },
    RelativePattern: class { constructor(public baseUri: { fsPath: string }, public pattern: string) {} },
    env: { get remoteName() { return mock.remoteName; } },
    window: {
      get activeTextEditor() {
        return mock.activeFile === undefined ? undefined : { document: { uri: uri(mock.activeFile, mock.activeScheme) } };
      },
      tabGroups: {
        get activeTabGroup() { return { tabs: mock.tabOpen ? [{}] : [] }; },
        get all() { return [{ tabs: mock.tabOpen ? [{}] : [] }, { tabs: mock.otherTabOpen ? [{}] : [] }]; },
        onDidChangeTabs: (callback: (event: {closed: unknown[]}) => void) => {
          mock.tabsChanged = () => callback({closed: [{}]});
          return { dispose: () => undefined };
        },
        onDidChangeTabGroups: (callback: () => void) => {
          mock.groupsChanged = callback;
          return { dispose: () => undefined };
        },
      },
      onDidChangeActiveTextEditor: (callback: (editor: { document: { uri: { scheme: string; fsPath: string } } } | undefined) => void) => {
        mock.editorChanged = () => callback(mock.activeFile === undefined
          ? undefined : { document: { uri: uri(mock.activeFile, mock.activeScheme) } });
        return { dispose: () => undefined };
      },
      createTreeView: () => ({
        get visible() { return mock.tree.visible; },
        set message(value: string | undefined) { mock.tree.message = value; },
        set description(value: string | undefined) { mock.tree.description = value; },
        onDidChangeVisibility: (callback: () => void) => {
          mock.visibility = callback;
          return { dispose: () => undefined };
        },
        dispose: () => undefined,
      }),
    },
    workspace: {
      get workspaceFolders() { return mock.workspaceFolders.map((folder) => ({ uri: uri(folder) })); },
      onDidChangeWorkspaceFolders: () => ({ dispose: () => undefined }),
      createFileSystemWatcher: (pattern: { baseUri: { fsPath: string }; pattern: string }) => {
        let changed: (changedUri: unknown) => void = () => undefined;
        const on = (callback: (changedUri: unknown) => void) => {
          changed = callback;
          return { dispose: () => undefined };
        };
        const watcher = {
          base: pattern.baseUri.fsPath,
          pattern: pattern.pattern,
          disposed: false,
          fire: (file: string) => changed(uri(file)),
          onDidCreate: on,
          onDidChange: on,
          onDidDelete: on,
          dispose() { this.disposed = true; },
        };
        mock.watchers.push(watcher);
        return watcher;
      },
    },
  };
});

const views: GitConfigurationView[] = [];
afterEach(() => {
  views.splice(0).forEach((view) => view.dispose());
  mock.remoteName = undefined;
  mock.activeFile = undefined;
  mock.activeScheme = 'file';
  mock.tabOpen = false;
  mock.otherTabOpen = false;
  vi.unstubAllEnvs();
  mock.workspaceFolders = [];
  mock.tree = { visible: true, message: undefined, description: undefined };
  mock.watchers.length = 0;
  vi.useRealTimers();
});

const at = (...parts: string[]) => path.resolve('/', ...parts);
const work: GitRepository = {
  name: 'work', root: at('code', 'work'), gitDir: at('code', 'work', '.git'), configPath: at('code', 'work', '.git', 'config'),
};
const globalFile = at('home', '.gitconfig');

function snapshot(repository: GitRepository | null = work): GitConfigSnapshot {
  return {
    kind: 'ok',
    ...(repository ? { repository } : {}),
    identity: [
      { key: 'user.name', value: 'Base', scope: 'global', file: globalFile },
      { key: 'user.email' },
    ],
    files: [
      {
        scope: 'global',
        path: globalFile,
        includes: [
          { condition: 'gitdir:~/work/', writtenPath: 'work.inc', path: at('home', 'work.inc'), status: 'applied', includes: [] },
          { condition: 'gitdir:~/oss/', writtenPath: 'oss.inc', path: at('home', 'oss.inc'), status: 'notApplied', includes: [] },
          { writtenPath: 'empty.inc', path: at('home', 'empty.inc'), status: 'empty', includes: [] },
          { condition: 'onbranch:main', writtenPath: '~/gone.inc', path: at('home', 'gone.inc'), status: 'missing', includes: [] },
        ],
      },
      ...(repository ? [{ scope: 'local', path: repository.configPath, includes: [] }] : []),
    ],
    entries: [{ key: 'user.name', value: 'Base', scope: 'global', origin: `file:${globalFile}`, file: globalFile }],
  };
}

/** A change to `file` as VS Code reports it: to every live watcher of the folder it is in. */
function change(file: string): void {
  for (const watcher of mock.watchers) {
    if (!watcher.disposed && watcher.base === path.dirname(file)) watcher.fire(file);
  }
}

function setup(result: GitConfigResult = snapshot()) {
  // The developer's own Git locations must not decide which folders are watched.
  vi.stubEnv('GIT_CONFIG_GLOBAL', '');
  vi.stubEnv('XDG_CONFIG_HOME', '');
  const service = {
    result,
    current: (result.kind === 'ok' ? result.repository : undefined) as GitRepository | undefined,
    inspect: vi.fn(async (_folders: readonly string[]) => service.result),
    resolveRepository: vi.fn(async (_folders: readonly string[]) => service.current),
  };
  const view = new GitConfigurationView(service, { home: at('home') });
  views.push(view);
  return { service, view };
}

function deferNextInspection(service: ReturnType<typeof setup>['service']): (result: GitConfigResult) => void {
  let resume: (result: GitConfigResult) => void = () => undefined;
  service.inspect.mockImplementationOnce(() => new Promise<GitConfigResult>((resolve) => { resume = resolve; }));
  return (result) => resume(result);
}

async function expectInspectedFolders(view: GitConfigurationView, service: ReturnType<typeof setup>['service'], folders: string[]): Promise<void> {
  await view.refresh();
  expect(service.inspect).toHaveBeenLastCalledWith(folders);
}

/** The rows as the user reads them: label, description, and whether the row has an open button. */
function rows(view: GitConfigurationView, parent?: GitNode): unknown[] {
  return view.getChildren(parent).map((node) => {
    const item = view.getTreeItem(node);
    const children = rows(view, node);
    return [item.label, item.description, item.contextValue === 'personas.gitConfigFile', ...(children.length ? [children] : [])];
  });
}

it('shows the effective identity with its source, then the config files with their includes and statuses', async () => {
  const { view } = setup();
  await view.refresh();

  expect(mock.tree.description).toBe('work');
  expect(mock.tree.message).toBeUndefined();
  expect(rows(view)).toEqual([
    ['user.name', 'Base · global, ~/.gitconfig', false],
    ['user.email', 'not set', false],
    ['Global', '~/.gitconfig', true, [
      ['work.inc', 'gitdir:~/work/ · Applied', true],
      ['oss.inc', 'gitdir:~/oss/ · Not applied here', true],
      ['empty.inc', 'Empty', true],
      // Nothing to open: Personas does not create Git config files.
      ['~/gone.inc', 'onbranch:main · Missing', false],
    ]],
    ['Local', path.join(work.gitDir, 'config'), true],
  ]);
});

it('warns on the affected identity rows and names what Git uses for each role', async () => {
  const configured = snapshot();
  configured.identity[0]!.overrides = [{ role: 'author', kind: 'config', source: 'author.name' }];
  configured.identity[1]!.overrides = [
    { role: 'author', kind: 'config', source: 'author.email' },
    { role: 'committer', kind: 'environment', source: 'GIT_COMMITTER_EMAIL' },
  ];
  const { view } = setup(configured);
  await view.refresh();

  expect(rows(view).slice(0, 2)).toEqual([
    ['user.name', 'Base · Identity override · global, ~/.gitconfig', false],
    ['user.email', 'not set · Identity override', false],
  ]);
  const name = view.getTreeItem(view.getChildren()[0]!);
  expect(name.iconPath).toMatchObject({ id: 'warning' });
  expect(name.tooltip).toContain('Author uses author.name');
  expect(name.tooltip).not.toContain('Environment variables come from VS Code');
  expect(name.tooltip).toContain(globalFile);
  const email = view.getTreeItem(view.getChildren()[1]!);
  expect(email.tooltip).toContain('Author uses author.email');
  expect(email.tooltip).toContain('Committer uses GIT_COMMITTER_EMAIL');
  expect(email.tooltip).toContain('Environment variables come from VS Code');
});

it.each([
  { emailEmpty: undefined, roles: 'committer', authorDetail: 'Author uses author.email' },
  { emailEmpty: true, roles: 'author and committer', authorDetail: 'Author uses author.email, which Git formats as an empty email' },
] as const)('explains the role-specific settings that leave no email for $roles', async ({ emailEmpty, roles, authorDetail }) => {
  const configured = snapshot();
  configured.identity[1]!.overrides = [{ role: 'author', kind: 'config', source: 'author.email', emailEmpty }];
  configured.identity[1]!.emailFallbackSuppression = { roles: ['committer'], keys: ['author.email'] };
  const { view } = setup(configured);
  await view.refresh();

  const email = view.getTreeItem(view.getChildren()[1]!);
  expect(email.iconPath).toMatchObject({ id: 'warning' });
  expect(email.description).toBe(`not set · No email for ${roles}`);
  expect(email.tooltip).toContain(authorDetail);
  expect(email.tooltip).toContain('Committer email fallback suppressed by author.email');
});

it('takes the repository of the active editor\'s file, else of the first workspace folder', async () => {
  mock.activeFile = at('code', 'work', 'src', 'index.ts');
  mock.workspaceFolders = [at('code', 'other'), at('code', 'third')];
  const { service, view } = setup();
  const withFile = [at('code', 'work', 'src'), at('code', 'other')];
  const workspaceOnly = [at('code', 'other')];
  await expectInspectedFolders(view, service, withFile);

  // An editor that shows no file, such as the effective configuration document, changes nothing.
  mock.activeFile = '/Effective Git Configuration (read-only)';
  mock.activeScheme = 'personas-readonly';
  await expectInspectedFolders(view, service, withFile);

  // Nor does the moment between two documents, when a tab is open and no text editor is active.
  mock.activeFile = undefined;
  mock.tabOpen = true;
  await expectInspectedFolders(view, service, withFile);

  // An empty editor area gives up the old repository.
  mock.tabOpen = false;
  await expectInspectedFolders(view, service, workspaceOnly);

  // Reopen the file, then close its active split while another split retains a tab.
  mock.activeFile = at('code', 'work', 'src', 'index.ts');
  mock.activeScheme = 'file';
  mock.tabOpen = true;
  await expectInspectedFolders(view, service, withFile);
  mock.activeFile = undefined;
  mock.tabOpen = false;
  mock.otherTabOpen = true;
  await expectInspectedFolders(view, service, workspaceOnly);
});

it('with no repository, says only system and global configuration is shown and states no include status', async () => {
  const none = snapshot(null);
  none.files[0]!.includes = [{ condition: 'gitdir:~/work/', writtenPath: 'work.inc', path: at('home', 'work.inc'), includes: [] }];
  const { view } = setup(none);
  await view.refresh();

  expect(mock.tree.description).toBeUndefined();
  expect(mock.tree.message).toBe('No repository is open. Showing system and global configuration only.');
  expect(rows(view).at(-1)).toEqual(['Global', '~/.gitconfig', true, [['work.inc', 'gitdir:~/work/', true]]]);
});

it('says so when Git is missing, and when the window is remote', async () => {
  const missing = setup({ kind: 'gitMissing' });
  await missing.view.refresh();
  expect(mock.tree.message).toBe('Git was not found. Install Git or set the git.path setting, then refresh.');
  expect(rows(missing.view)).toEqual([]);
  expect(mock.watchers).toHaveLength(0);

  mock.remoteName = 'wsl';
  const remote = setup();
  await remote.view.refresh();
  expect(mock.tree.message).toBe('Git Configuration supports local desktop windows only.');
  expect(rows(remote.view)).toEqual([]);
  expect(remote.service.inspect).not.toHaveBeenCalled();
});

it('refreshes when a listed config file or the repository\'s HEAD changes, but only while the view is visible', async () => {
  const { service, view } = setup();
  await view.refresh();
  vi.useFakeTimers();
  // Folders are watched whole and changes matched by path, so a file name is never read as a glob.
  const live = mock.watchers.filter((watcher) => !watcher.disposed);
  // The standard global locations are watched too, so a config file created later is seen.
  expect(live.map((watcher) => [watcher.base, watcher.pattern])).toEqual([
    [at('home'), '*'],
    [work.gitDir, '*'],
    [at('home', '.config', 'git'), '*'],
  ]);

  for (const file of [at('home', 'work.inc'), at('home', 'gone.inc'), path.join(work.gitDir, 'HEAD')]) {
    service.inspect.mockClear();
    change(file);
    await vi.advanceTimersByTimeAsync(350);
    expect(service.inspect).toHaveBeenCalledTimes(1);
  }

  // A global config file that did not exist when the view last read.
  service.inspect.mockClear();
  change(at('home', '.config', 'git', 'config'));
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).toHaveBeenCalledTimes(1);

  // A file in a watched folder that the view does not list changes nothing.
  service.inspect.mockClear();
  change(at('home', 'notes.txt'));
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).not.toHaveBeenCalled();

  // An editor move right after a file change does not swallow the read the change asked for.
  service.inspect.mockClear();
  change(globalFile);
  mock.editorChanged();
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).toHaveBeenCalledTimes(1);

  // Hidden: nothing is watched, and a late event does not reach Git.
  service.inspect.mockClear();
  const armed = mock.watchers.filter((watcher) => !watcher.disposed);
  mock.tree.visible = false;
  mock.visibility();
  expect(armed.every((watcher) => watcher.disposed)).toBe(true);
  armed[0]!.fire(globalFile);
  mock.editorChanged();
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).not.toHaveBeenCalled();

  // Shown again: the view catches up.
  mock.tree.visible = true;
  mock.visibility();
  await vi.advanceTimersByTimeAsync(0);
  expect(service.inspect).toHaveBeenCalledTimes(1);
});

it('matches a config file whose name has glob characters', async () => {
  const bracketed = snapshot();
  bracketed.files[0]!.includes = [{ writtenPath: 'active[1].inc', path: at('home', 'active[1].inc'), status: 'applied', includes: [] }];
  const { service, view } = setup(bracketed);
  await view.refresh();
  vi.useFakeTimers();
  service.inspect.mockClear();

  change(at('home', 'active[1].inc'));
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).toHaveBeenCalledTimes(1);
});

it('keeps watching after a failed read, so correcting the file is seen', async () => {
  const { service, view } = setup();
  await view.refresh();
  service.result = { kind: 'error', message: 'bad config line 3' };
  await view.refresh();
  expect(mock.tree.message).toBe('Git configuration could not be read: bad config line 3');
  vi.useFakeTimers();
  service.inspect.mockClear();

  service.result = snapshot();
  change(globalFile);
  await vi.advanceTimersByTimeAsync(350);

  expect(service.inspect).toHaveBeenCalledTimes(1);
  expect(mock.tree.message).toBeUndefined();
});

it.each([
  ['nonzero exit', 'Git configuration could not be read: bad config'],
  ['exception', 'Git configuration could not be read: timed out'],
  ['ENOENT', 'Git was not found. Install Git or set the git.path setting, then refresh.'],
])('follows a repository switch and repairs the tree and document after a listing failure (%s)', async (failure, message) => {
  vi.useFakeTimers();
  vi.stubEnv('GIT_CONFIG_GLOBAL', '');
  vi.stubEnv('XDG_CONFIG_HOME', '');
  const alpha = at('code', 'Alpha');
  const beta = at('code', 'Beta');
  const betaDir = at('metadata', 'worktrees', 'Beta');
  const betaConfig = at('metadata', 'config');
  const home = at('home');
  let broken = true;
  const service = new GitConfigService({
    gitPath: async () => 'git',
    env: { HOME: home },
    run: async (_git, args, options) => {
      const root = options?.cwd;
      if (!root) throw new Error('expected a Git working directory');
      const gitDir = root === beta ? betaDir : path.join(root, '.git');
      const config = root === beta ? betaConfig : path.join(gitDir, 'config');
      if (args[0] === 'rev-parse') return { code: 0, stdout: `${gitDir}\n${root}\n${config}\n`, stderr: '' };
      if (args.join(' ') !== 'config --list --show-origin --show-scope -z') throw new Error('unexpected Git command');
      if (root === beta && broken) {
        if (failure === 'ENOENT') throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        if (failure === 'exception') throw new Error('timed out');
        return { code: 1, stdout: 'local\0file:partial\0user.name\nPrivate\0', stderr: 'bad config\n' };
      }
      const stdout = `local\0file:${config}\0user.name\n${path.basename(root)}\0`;
      return { code: 0, stdout, stderr: '' };
    },
  });
  const inspect = vi.spyOn(service, 'inspect');
  mock.activeFile = path.join(alpha, 'a.ts');
  const documents: string[] = [];
  const view = new GitConfigurationView(service, { home, onRefreshed: () => documents.push(view.effectiveText()) });
  views.push(view);
  await vi.advanceTimersByTimeAsync(0);
  expect(mock.tree.description).toBe('Alpha');

  mock.activeFile = path.join(beta, 'b.ts');
  mock.editorChanged();
  await vi.advanceTimersByTimeAsync(350);
  expect(mock.tree.message).toBe(message);
  expect(mock.tree.description).toBeUndefined();
  expect(rows(view)).toEqual([]);
  expect(documents.at(-1)).toBe(`# ${message}\n`);
  inspect.mockClear();
  change(path.join(alpha, '.git', 'config'));
  change(path.join(betaDir, 'unrelated'));
  change(path.join(betaDir, 'config'));
  await vi.advanceTimersByTimeAsync(350);
  expect.soft(inspect).not.toHaveBeenCalled();

  inspect.mockClear();
  mock.treeChanged.mockClear();
  broken = false;
  change(betaConfig);
  await vi.advanceTimersByTimeAsync(350);
  expect(inspect).toHaveBeenCalledExactlyOnceWith([beta]);
  expect(mock.treeChanged).toHaveBeenCalledTimes(1);
  expect(mock.tree.message).toBeUndefined();
  expect(mock.tree.description).toBe('Beta');
  expect(rows(view)[0]).toEqual(['user.name', `Beta · local, ${betaConfig}`, false]);
  expect(documents.at(-1)).toContain(`# Repository: ${beta}`);
  expect(documents.at(-1)).toContain('user.name\n    Beta');
});

it('watches known paths on an initial failure and releases them on hide and disposal', async () => {
  vi.useFakeTimers();
  const { service, view } = setup({ kind: 'error', message: 'bad config', repository: work });
  await vi.advanceTimersByTimeAsync(0);
  for (const file of [path.join(work.gitDir, 'HEAD'), path.join(work.gitDir, 'config.worktree'), globalFile]) {
    service.inspect.mockClear();
    change(file);
    await vi.advanceTimersByTimeAsync(350);
    expect(service.inspect).toHaveBeenCalledTimes(1);
  }
  mock.tree.visible = false;
  mock.visibility();
  expect(mock.watchers.every(watcher => watcher.disposed)).toBe(true);
  mock.tree.visible = true;
  mock.visibility();
  await vi.advanceTimersByTimeAsync(0);
  expect(mock.watchers.some(watcher => !watcher.disposed && watcher.base === work.gitDir)).toBe(true);
  view.dispose();
  expect(mock.watchers.every(watcher => watcher.disposed)).toBe(true);
});

it('keeps previously listed includes across repeated failures in the same repository', async () => {
  const { service, view } = setup();
  await view.refresh();
  service.result = { kind: 'error', message: 'bad include', repository: work };
  await view.refresh();
  await view.refresh();
  vi.useFakeTimers();
  service.inspect.mockClear();
  change(at('home', 'work.inc'));
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).toHaveBeenCalledTimes(1);
});

it('keeps a change that arrives while a read is under way', async () => {
  const { service, view } = setup();
  await view.refresh();
  vi.useFakeTimers();
  service.inspect.mockClear();
  const finish = deferNextInspection(service);

  const reading = view.refresh();
  await vi.advanceTimersByTimeAsync(0);
  change(globalFile);
  finish(snapshot());
  await reading;
  await vi.advanceTimersByTimeAsync(350);

  // The read under way, then one more for the change it could not have seen.
  expect(service.inspect).toHaveBeenCalledTimes(2);
});

it('keeps the foreground command file while an earlier read and editor transition complete', async () => {
  const { service, view } = setup(snapshot(null));
  await view.refresh();
  service.inspect.mockClear();
  const finish = deferNextInspection(service);

  const earlier = view.refresh(true);
  await vi.waitFor(() => expect(service.inspect).toHaveBeenCalledTimes(1));
  const fixture = at('code', 'work', 'git-fixture', 'note.txt');
  mock.activeFile = fixture;
  mock.tabOpen = true;
  mock.editorChanged();
  mock.activeFile = '/Effective Git Configuration (read-only)';
  mock.activeScheme = 'personas-readonly';
  mock.editorChanged();
  const foreground = view.refresh();
  mock.activeFile = undefined;
  mock.tabOpen = false;
  finish(snapshot(null));
  await Promise.all([earlier, foreground]);

  expect(service.inspect).toHaveBeenLastCalledWith([path.dirname(fixture)]);
});

it('refreshes when the active editor moves to another repository, not when it moves within one', async () => {
  mock.activeFile = at('code', 'work', 'a.ts');
  const { service, view } = setup();
  await view.refresh();
  vi.useFakeTimers();
  service.inspect.mockClear();

  mock.activeFile = at('code', 'work', 'src', 'b.ts');
  mock.editorChanged();
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).not.toHaveBeenCalled();

  mock.activeFile = at('code', 'oss', 'c.ts');
  service.current = {
    name: 'oss', root: at('code', 'oss'), gitDir: at('code', 'oss', '.git'), configPath: at('code', 'oss', '.git', 'config'),
  };
  mock.editorChanged();
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).toHaveBeenCalledTimes(1);
});

it.each([
  ['closing a non-text tab', () => mock.tabsChanged()],
  ['focusing an empty split', () => mock.groupsChanged()],
])('refreshes after %s without another active-editor event', async (_label, changed) => {
  mock.activeFile = at('code', 'work', 'a.ts');
  mock.tabOpen = true;
  const { service, view } = setup();
  await view.refresh();
  vi.useFakeTimers();
  service.inspect.mockClear();

  // The non-text tab still has a tab but no active text editor.
  mock.activeFile = undefined;
  mock.editorChanged();
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).not.toHaveBeenCalled();
  mock.tabOpen = false;
  mock.otherTabOpen = true;
  service.current = undefined;
  service.result = snapshot(null);
  changed();
  await vi.advanceTimersByTimeAsync(350);
  expect(service.inspect).toHaveBeenCalledTimes(1);
  expect(service.inspect).toHaveBeenLastCalledWith([]);
});

it('reads again when the active editor moves into a repository Git cannot read, so the error shows', async () => {
  const { service, view } = setup(snapshot(null));
  await view.refresh();
  vi.useFakeTimers();
  service.inspect.mockClear();

  mock.activeFile = at('code', 'broken', 'a.ts');
  service.resolveRepository.mockRejectedValueOnce(new Error('bad config line 3'));
  service.result = { kind: 'error', message: 'bad config line 3' };
  mock.editorChanged();
  await vi.advanceTimersByTimeAsync(350);

  expect(service.inspect).toHaveBeenCalledTimes(1);
  expect(mock.tree.message).toBe('Git configuration could not be read: bad config line 3');
});

it('renders the effective configuration of what it last read', async () => {
  const { view } = setup();
  await view.refresh();
  expect(view.effectiveText()).toContain(`# Repository: ${work.root}`);
  expect(view.effectiveText()).toContain('user.name\n    Base');
});
