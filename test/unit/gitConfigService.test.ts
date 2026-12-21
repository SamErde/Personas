import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createCliRunner } from '../../src/core/cliRunner';
import type { Platform } from '../../src/core/paths';
import {
  GitConfigService,
  gitConfigWatchFiles,
  withoutRepositoryOverrides,
  type GitConfigInclude,
  type GitConfigSnapshot,
} from '../../src/git/configService';
import { findGitExecutable } from '../../src/git/executable';

/**
 * Runs real Git against a throwaway repository whose system and global config are isolated, so
 * these tests can disagree with the code about how Git behaves.
 */
const roots: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

const slash = (file: string) => file.split('\\').join('/');

const platform = process.platform as Platform;

async function sandbox(globalConfig: (dirs: { home: string; repo: string }) => string, extraEnv: NodeJS.ProcessEnv = {}) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-git-'));
  roots.push(temporary);
  const root = await fs.realpath(temporary);
  const home = path.join(root, 'home');
  const repo = path.join(root, 'repo');
  await fs.mkdir(home);
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  // Even the fixture's commit objects and template hooks must stay independent of the caller's Git.
  const inherited = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !/^(GIT_|EMAIL$|XDG_CONFIG_HOME$)/i.test(name)));
  const env: NodeJS.ProcessEnv = {
    ...inherited,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'),
    HOME: home,
    ...extraEnv,
  };
  execFileSync('git', ['init', '-q', '-b', 'main', repo], { env });
  await fs.writeFile(path.join(home, '.gitconfig'), globalConfig({ home, repo }));
  const service = new GitConfigService({
    run: createCliRunner({ platform, timeoutMs: 20_000 }),
    gitPath: () => findGitExecutable([], { platform, env }),
    env,
  });
  return { root, home, repo, service, env };
}

async function inspect(service: GitConfigService, ...folders: string[]): Promise<GitConfigSnapshot> {
  const result = await service.inspect(folders);
  if (result.kind !== 'ok') throw new Error(`expected a snapshot, got ${JSON.stringify(result)}`);
  return result;
}

function gitIdent(repo: string, env: NodeJS.ProcessEnv, role: 'AUTHOR' | 'COMMITTER'): string {
  const result = spawnSync('git', ['var', `GIT_${role}_IDENT`], { cwd: repo, env, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) return result.stderr.trim();
  return result.stdout.replace(/ [+-]?\d+ [+-]\d{4}\r?\n$/, '');
}

const base = '[user]\n\tname = Base\n\temail = base@example.com\n';

it('reports the effective identity with the file each value comes from', async () => {
  const { home, repo, service } = await sandbox(
    ({ repo }) => `${base}[includeIf "gitdir:${slash(repo)}/"]\n\tpath = work.inc\n`,
  );
  await fs.writeFile(path.join(home, 'work.inc'), '[user]\n\temail = work@example.com\n');

  const snapshot = await inspect(service, path.join(repo, 'src'));

  expect(snapshot.repository).toMatchObject({
    name: 'repo', root: repo, gitDir: path.join(repo, '.git'), configPath: path.join(repo, '.git', 'config'),
  });
  expect(snapshot.identity).toEqual([
    { key: 'user.name', value: 'Base', scope: 'global', file: path.join(home, '.gitconfig') },
    { key: 'user.email', value: 'work@example.com', scope: 'global', file: path.join(home, 'work.inc') },
  ]);
});

it('resolves the config at the repository root and from a nested directory through a symlink', async () => {
  const { root, repo, service } = await sandbox(() => base);
  expect((await service.resolveRepository([repo]))?.configPath).toBe(path.join(repo, '.git', 'config'));
  const link = path.join(root, 'link');
  await fs.symlink(repo, link, 'junction');
  const nested = path.join(link, 'src', 'sub');
  await fs.mkdir(nested);
  const repository = await service.resolveRepository([nested]);
  expect(repository!.configPath).toBe(path.join(repository!.root, '.git', 'config'));
});

it.skipIf(platform === 'win32')('keeps a newline inside the subdirectory prefix Git reports', async () => {
  const { repo, service } = await sandbox(() => base);
  const folder = path.join(repo, 'a\nb', 'src');
  await fs.mkdir(folder, { recursive: true });
  expect((await service.resolveRepository([folder]))?.configPath).toBe(path.join(repo, '.git', 'config'));
});

it.each(['empty config', 'failed listing'])('watches the shared config in a linked worktree after an initial %s', async (scenario) => {
  const { root, home, repo, env } = await sandbox(() => base);
  const linked = path.join(root, 'linked');
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'seed');
  git(repo, 'worktree', 'add', '-q', '--detach', linked);
  const gitDir = path.resolve(git(linked, 'rev-parse', '--absolute-git-dir'));
  const shared = path.join(repo, '.git', 'config');
  if (scenario === 'empty config') await fs.writeFile(shared, '');

  const run = createCliRunner({ platform, timeoutMs: 20_000 });
  let failListing = scenario === 'failed listing';
  const service = new GitConfigService({
    env,
    gitPath: () => findGitExecutable([], { platform, env }),
    run: async (executable, args, options) => {
      if (failListing && args[0] === 'config' && args[1] === '--list') {
        return { code: 1, stdout: '', stderr: 'listing failed' };
      }
      return run(executable, args, options);
    },
  });
  const result = await service.inspect([linked]);
  expect(result).toMatchObject(failListing ? { kind: 'error', message: 'listing failed' } : { kind: 'ok' });
  expect(result.repository?.root).toBe(linked);
  const watches = gitConfigWatchFiles(home, result, env);
  expect(watches).toContain(shared);
  expect(watches).toContain(path.join(gitDir, 'HEAD'));
  expect(watches).toContain(path.join(gitDir, 'config.worktree'));
  expect(watches).not.toContain(path.join(gitDir, 'config'));

  failListing = false;
  git(linked, 'config', '--local', 'user.name', 'Changed');
  expect((await inspect(service, linked)).identity[0]).toMatchObject({ value: 'Changed', file: shared });
});

it('reports the environment variables Git uses for each role and keeps the configured identity', async () => {
  const { repo, service } = await sandbox(() => base, {
    GIT_AUTHOR_NAME: 'Author Name',
    GIT_AUTHOR_EMAIL: 'author@example.com',
    GIT_COMMITTER_NAME: 'Committer Name',
    GIT_COMMITTER_EMAIL: '',
    EMAIL: 'unused@example.com',
  });

  expect((await inspect(service, repo)).identity).toMatchObject([
    { key: 'user.name', value: 'Base', overrides: [
      { role: 'author', source: 'GIT_AUTHOR_NAME' },
      { role: 'committer', source: 'GIT_COMMITTER_NAME' },
    ] },
    { key: 'user.email', value: 'base@example.com', overrides: [
      { role: 'author', source: 'GIT_AUTHOR_EMAIL' },
      { role: 'committer', source: 'GIT_COMMITTER_EMAIL', emailEmpty: true },
    ] },
  ]);
  expect((await inspect(service)).identity.every((value) => value.overrides === undefined)).toBe(true);
});

it('reports role-specific config when a higher-priority environment variable is absent', async () => {
  const { repo, service } = await sandbox(() =>
    `${base}[author]\n\tname = Config Author\n\temail = author@example.com\n[committer]\n\temail = committer@example.com\n`, {
    GIT_AUTHOR_NAME: 'Environment Author',
  });

  expect((await inspect(service, repo)).identity).toMatchObject([
    { key: 'user.name', overrides: [{ role: 'author', source: 'GIT_AUTHOR_NAME' }] },
    { key: 'user.email', overrides: [
      { role: 'author', source: 'author.email' },
      { role: 'committer', source: 'committer.email' },
    ] },
  ]);
});

it('keeps the configured user identity when the last role-specific values are empty', async () => {
  const { repo, service } = await sandbox(() =>
    `${base}[author]\n\tname = Previous\n\temail = previous@example.com\n\tname =\n\temail =\n`);

  const { identity } = await inspect(service, repo);
  expect(identity.map(({ overrides }) => overrides)).toEqual([undefined, undefined]);
  expect(identity[1]).not.toHaveProperty('emailFallbackSuppression');
});

const roleEmailSettings = [
  { variant: 'empty', setting: '', formatted: '' },
  { variant: 'nonempty', setting: 'configured@example.com', formatted: 'configured@example.com' },
  { variant: 'whitespace-only', setting: '" "', formatted: '' },
];

it.each(([
  ['author', 'committer'],
  ['committer', 'author'],
] as const).flatMap(([configuredRole, otherRole]) =>
  roleEmailSettings.map((example) => ({ configuredRole, otherRole, ...example })),
))('reports Git email and fallback behavior for a $variant $configuredRole email setting', async ({
  configuredRole, otherRole, setting, formatted,
}) => {
  const { repo, service, env } = await sandbox(() => `[user]\n\tname = Base\n[${configuredRole}]\n\temail = ${setting}\n`, {
    EMAIL: 'fallback@example.com',
  });

  for (const role of ['AUTHOR', 'COMMITTER'] as const) {
    expect(gitIdent(repo, env, role)).toBe(`Base <${role.toLowerCase() === configuredRole ? formatted : ''}>`);
  }
  const source = `${configuredRole}.email`;
  const override = { role: configuredRole, kind: 'config', source, emailEmpty: formatted === '' ? true : undefined };
  expect((await inspect(service, repo)).identity[1]).toEqual({
    key: 'user.email',
    overrides: setting ? [override] : undefined,
    emailFallbackSuppression: { roles: setting ? [otherRole] : ['author', 'committer'], keys: [source] },
  });
});

it('uses the repository configuration even when GIT_CONFIG points git config at a different file', async () => {
  const { root, repo, service, env } = await sandbox(() => base);
  const alternate = path.join(root, 'alternate.gitconfig');
  await fs.writeFile(alternate, '[author]\n\tname = Only In Alternate File\n');
  env['GIT_CONFIG'] = alternate;

  const { identity } = await inspect(service, repo);
  expect(identity[0]).toMatchObject({ key: 'user.name', value: 'Base' });
  expect(identity[0]?.overrides).toBeUndefined();
});

it('reports EMAIL for the role that falls back to it', async () => {
  vi.stubEnv('GIT_CONFIG_PARAMETERS', "'user.email=inherited@example.com'");
  const { repo, service } = await sandbox(() => '[user]\n\tname = Base\n', {
    GIT_AUTHOR_EMAIL: 'author@example.com',
    EMAIL: 'fallback@example.com',
  });

  expect((await inspect(service, repo)).identity[1]).toEqual({
    key: 'user.email',
    overrides: [
      { role: 'author', kind: 'environment', source: 'GIT_AUTHOR_EMAIL' },
      { role: 'committer', kind: 'environment', source: 'EMAIL' },
    ],
  });
});

it('reports the formatted empty email when Git selects a whitespace-only EMAIL fallback', async () => {
  const { repo, service, env } = await sandbox(() => '[user]\n\tname = Base\n', { EMAIL: ' ' });

  expect(gitIdent(repo, env, 'AUTHOR')).toBe('Base <>');
  expect(gitIdent(repo, env, 'COMMITTER')).toBe('Base <>');
  expect((await inspect(service, repo)).identity[1]?.overrides).toEqual([
    { role: 'author', kind: 'environment', source: 'EMAIL', emailEmpty: true },
    { role: 'committer', kind: 'environment', source: 'EMAIL', emailEmpty: true },
  ]);
});

it('uses one Git environment snapshot per inspection', async () => {
  const { repo, env } = await sandbox(() => '[user]\n\tname = Base\n');
  const run = createCliRunner({ platform, timeoutMs: 20_000 });
  const service = new GitConfigService({
    run: async (executable, args, options) => {
      const result = await run(executable, args, options);
      if (args[0] === 'config') env['EMAIL'] = 'new@example.com';
      return result;
    },
    gitPath: () => findGitExecutable([], { platform, env }),
    env,
  });

  expect((await inspect(service, repo)).identity[1]?.overrides).toBeUndefined();
  expect((await inspect(service, repo)).identity[1]?.overrides).toEqual([
    { role: 'author', kind: 'environment', source: 'EMAIL' },
    { role: 'committer', kind: 'environment', source: 'EMAIL' },
  ]);
});

it('recognizes mixed-case identity variables and probes the first EMAIL key on Windows', async () => {
  const { repo, service, env } = await sandbox(() => '[user]\n\tname = Base\n', {
    email: '',
    Email: 'fallback@example.com',
    Git_Author_Name: 'Environment Author',
  });

  const withoutVariants = { ...env, email: undefined, Email: undefined, Git_Author_Name: undefined };
  expect(gitIdent(repo, env, 'AUTHOR')).toBe(platform === 'win32'
    ? 'Environment Author <fallback@example.com>'
    : gitIdent(repo, withoutVariants, 'AUTHOR'));
  expect(gitIdent(repo, env, 'COMMITTER')).toBe(platform === 'win32'
    ? 'Base <fallback@example.com>'
    : gitIdent(repo, withoutVariants, 'COMMITTER'));

  const { identity } = await inspect(service, repo);
  expect(identity.map(({ overrides }) => overrides)).toEqual(platform === 'win32' ? [
    [{ role: 'author', kind: 'environment', source: 'GIT_AUTHOR_NAME' }],
    [
      { role: 'author', kind: 'environment', source: 'EMAIL' },
      { role: 'committer', kind: 'environment', source: 'EMAIL' },
    ],
  ] : [undefined, undefined]);
});

it('does not use later case variants when the first Windows keys have no value', async () => {
  const { repo, service, env } = await sandbox(() => '[user]\n\tname = Base\n', {
    git_author_name: 'Unused Author',
    Git_Author_Name: undefined,
    email: 'unused@example.com',
    Email: '',
  });

  const withoutVariants = { ...env, email: undefined, Email: undefined, git_author_name: undefined };
  expect(gitIdent(repo, env, 'AUTHOR')).toBe(gitIdent(repo, withoutVariants, 'AUTHOR'));
  expect(gitIdent(repo, env, 'COMMITTER')).toBe(gitIdent(repo, withoutVariants, 'COMMITTER'));

  const { identity } = await inspect(service, repo);
  expect(identity.map(({ overrides }) => overrides)).toEqual([undefined, undefined]);
});

it.each([
  ['a configured email', base],
  ['an explicitly empty email', '[user]\n\tname = Base\n\temail =\n'],
  ['user.useConfigOnly', '[user]\n\tname = Base\n\tuseConfigOnly = true\n'],
])('does not report the EMAIL fallback with %s', async (_reason, config) => {
  const { repo, service } = await sandbox(() => config, { EMAIL: 'unused@example.com' });

  expect((await inspect(service, repo)).identity[1]?.overrides).toBeUndefined();
});

it('lists the config files by scope and nests each include under its parent with its status', async () => {
  const { home, repo, service } = await sandbox(({ repo }) =>
    [
      base,
      '[include]\n\tpath = empty.inc\n',
      `[includeIf "gitdir:${slash(repo)}/"]\n\tpath = work.inc\n`,
      '[includeIf "gitdir:/nowhere/"]\n\tpath = elsewhere.inc\n',
      '[includeIf "onbranch:main"]\n\tpath = ~/missing.inc\n',
    ].join(''),
  );
  await fs.writeFile(path.join(home, 'empty.inc'), '');
  await fs.writeFile(path.join(home, 'work.inc'), '[user]\n\temail = work@example.com\n[include]\n\tpath = nested/deep.inc\n');
  await fs.mkdir(path.join(home, 'nested'));
  await fs.writeFile(path.join(home, 'nested', 'deep.inc'), '[core]\n\teditor = code\n');
  await fs.writeFile(path.join(home, 'elsewhere.inc'), '[user]\n\tname = Elsewhere\n');

  const snapshot = await inspect(service, repo);

  expect(snapshot.files.map((file) => [file.scope, file.path])).toEqual([
    ['global', path.join(home, '.gitconfig')],
    ['local', path.join(repo, '.git', 'config')],
  ]);
  const summary = (include: GitConfigInclude): unknown => ({
    written: include.writtenPath,
    path: include.path,
    condition: include.condition,
    status: include.status,
    includes: include.includes.map(summary),
  });
  expect(snapshot.files[0]!.includes.map(summary)).toEqual([
    { written: 'empty.inc', path: path.join(home, 'empty.inc'), condition: undefined, status: 'empty', includes: [] },
    {
      written: 'work.inc',
      path: path.join(home, 'work.inc'),
      condition: `gitdir:${slash(repo)}/`,
      status: 'applied',
      includes: [
        {
          written: 'nested/deep.inc',
          path: path.join(home, 'nested', 'deep.inc'),
          condition: undefined,
          status: 'applied',
          includes: [],
        },
      ],
    },
    {
      written: 'elsewhere.inc',
      path: path.join(home, 'elsewhere.inc'),
      condition: 'gitdir:/nowhere/',
      status: 'notApplied',
      includes: [],
    },
    {
      written: '~/missing.inc',
      path: path.join(home, 'missing.inc'),
      condition: 'onbranch:main',
      status: 'missing',
      includes: [],
    },
  ]);
});

it('keeps every value in the order Git reads it, with scope and source file', async () => {
  const { home, repo, service } = await sandbox(() => base);
  await fs.appendFile(path.join(repo, '.git', 'config'), '[user]\n\tname = Local\n[alias]\n\tnote = "!f() {\\n echo hi\\n}; f"\n');

  const snapshot = await inspect(service, repo);

  const names = snapshot.entries.filter((entry) => entry.key === 'user.name');
  expect(names).toEqual([
    { key: 'user.name', value: 'Base', scope: 'global', origin: expect.any(String), file: path.join(home, '.gitconfig') },
    { key: 'user.name', value: 'Local', scope: 'local', origin: expect.any(String), file: path.join(repo, '.git', 'config') },
  ]);
  expect(snapshot.identity[0]).toMatchObject({ value: 'Local', scope: 'local' });
  // A value that spans lines stays one value.
  expect(snapshot.entries.find((entry) => entry.key === 'alias.note')?.value).toBe('!f() {\n echo hi\n}; f');
});

it('outside a repository, shows system and global config only and makes no claim about includeIf rules', async () => {
  const { root, home, service } = await sandbox(() =>
    `${base}[include]\n\tpath = always.inc\n[includeIf "gitdir:/nowhere/"]\n\tpath = elsewhere.inc\n`,
  );
  await fs.writeFile(path.join(home, 'always.inc'), '[core]\n\teditor = code\n');
  await fs.writeFile(path.join(home, 'elsewhere.inc'), '[user]\n\tname = Elsewhere\n');

  for (const folders of [[root], []]) {
    const snapshot = await inspect(service, ...folders);
    expect(snapshot.repository).toBeUndefined();
    expect(snapshot.files.map((file) => file.scope)).toEqual(['global']);
    expect(snapshot.entries.every((entry) => entry.scope === 'global')).toBe(true);
    expect(snapshot.files[0]!.includes.map((include) => [include.writtenPath, include.status])).toEqual([
      ['always.inc', 'applied'],
      ['elsewhere.inc', undefined],
    ]);
  }
});

it('with no current repository, ignores a repository the home folder happens to be', async () => {
  const { home, service, env } = await sandbox(() => `${base}[includeIf "onbranch:main"]\n\tpath = branch.inc\n`);
  await fs.writeFile(path.join(home, 'branch.inc'), '[user]\n\tname = Branch\n');
  execFileSync('git', ['init', '-q', '-b', 'main', home], { env });

  const snapshot = await inspect(service);

  expect(snapshot.identity[0]).toMatchObject({ value: 'Base', file: path.join(home, '.gitconfig') });
  expect(snapshot.entries.every((entry) => entry.scope === 'global')).toBe(true);
  expect(snapshot.files[0]!.includes.map((include) => [include.writtenPath, include.status])).toEqual([['branch.inc', undefined]]);
});

it('with no current repository, leaves out values the environment or command line injects', async () => {
  const { service } = await sandbox(() => base, {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'user.name',
    GIT_CONFIG_VALUE_0: 'Injected',
  });

  const snapshot = await inspect(service);

  expect(snapshot.identity[0]).toMatchObject({ value: 'Base', scope: 'global' });
  expect(snapshot.entries.map((entry) => entry.scope)).toEqual(['global', 'global']);
});

it('reports a repository Git cannot read as an error, not as no repository', async () => {
  const { repo, service } = await sandbox(() => base);
  await fs.appendFile(path.join(repo, '.git', 'config'), '[broken\n');

  const result = await service.inspect([repo]);

  expect(result.kind).toBe('error');
  expect(result).toMatchObject({ message: expect.stringContaining('bad config') });
});

it('does not take the .git folder itself for a work tree', async () => {
  const { repo, service } = await sandbox(() => base);
  expect((await inspect(service, path.join(repo, '.git'))).repository).toBeUndefined();
});

it('tells a key with no value from a key set to nothing', async () => {
  const { repo, service } = await sandbox(() => `${base}[core]\n\timplicit\n\texplicit =\n`);

  const snapshot = await inspect(service, repo);

  const value = (key: string) => snapshot.entries.find((entry) => entry.key === key)!.value;
  expect(value('core.implicit')).toBeUndefined();
  expect(value('core.explicit')).toBe('');
});

// Git for Windows refuses such a path outright ("could not expand include path"), so there is nothing to show there.
it.skipIf(platform === 'win32')('lets Git expand an include under a named user\'s home', async () => {
  const user = os.userInfo().username;
  // The key the expansion asks for is set here: its value must not be taken for the expanded path.
  const { home, service, repo } = await sandbox(
    () => `${base}[include]\n\tpath = ~${user}/personas-test-no-such-file.inc\n[personas "unset"]\n\tpath = /somewhere/else\n`,
  );

  const [include] = (await inspect(service, repo)).files[0]!.includes;

  // Not a file called "~user" beside the including file, which is what a plain join would give.
  expect(path.basename(include!.path)).toBe('personas-test-no-such-file.inc');
  expect(include!.path.startsWith(home)).toBe(false);
  expect(include!.path).not.toContain('~');
  expect(include!.status).toBe('missing');
});

it('still lists the local config as a file of its own when the global config includes it', async () => {
  const { home, repo, service } = await sandbox(({ repo }) =>
    [
      base,
      `[includeIf "gitdir:/nowhere/"]\n\tpath = ${slash(path.join(repo, '.git', 'config'))}\n`,
      `[include]\n\tpath = ${slash(path.join(repo, '.git', 'config'))}\n`,
    ].join(''),
  );

  const snapshot = await inspect(service, repo);

  const local = path.join(repo, '.git', 'config');
  expect(snapshot.files.map((file) => [file.scope, file.path])).toEqual([
    ['global', path.join(home, '.gitconfig')],
    ['local', local],
  ]);
  // The rule that did not match is not credited with the read Git makes for the local scope.
  expect(snapshot.files[0]!.includes.map((include) => include.status)).toEqual(['notApplied', 'applied']);
});

it('judges each include line on its own when several name the same file', async () => {
  const { home, repo, service } = await sandbox(({ repo }) =>
    [
      base,
      '[include]\n\tpath = shared.inc\n',
      '[includeIf "gitdir:/nowhere/"]\n\tpath = shared.inc\n',
      `[includeIf "gitdir:${slash(repo)}/"]\n\tpath = shared.inc\n`,
    ].join(''),
  );
  await fs.writeFile(path.join(home, 'shared.inc'), '[core]\n\teditor = code\n[include]\n\tpath = nested.inc\n');
  await fs.writeFile(path.join(home, 'nested.inc'), '[core]\n\tpager = less\n');

  const snapshot = await inspect(service, repo);

  const nested = [['nested.inc', 'applied', []]];
  const shape = (include: GitConfigInclude): unknown => [include.writtenPath, include.status, include.includes.map(shape)];
  expect(snapshot.files[0]!.includes.map(shape)).toEqual([
    ['shared.inc', 'applied', nested],
    ['shared.inc', 'notApplied', []],
    ['shared.inc', 'applied', nested],
  ]);
});

it('reads the repository of the folder it is given, whatever repository the environment names', async () => {
  // A repository outside the sandbox, which the caller's environment names in every way Git allows.
  const outside = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'personas-git-outside-')));
  roots.push(outside);
  execFileSync('git', ['init', '-q', '-b', 'main', outside], { env: withoutRepositoryOverrides(process.env) });
  const outsideConfig = path.join(outside, '.git', 'config');
  const before = await fs.readFile(outsideConfig);
  vi.stubEnv('GIT_DIR', path.join(outside, '.git'));
  vi.stubEnv('GIT_WORK_TREE', outside);
  vi.stubEnv('GIT_COMMON_DIR', path.join(outside, '.git'));

  const { root, repo, env } = await sandbox(() => base);
  const other = path.join(root, 'other');
  execFileSync('git', ['init', '-q', '-b', 'main', other], { env });
  execFileSync('git', ['-C', other, 'config', '--local', 'user.name', 'Other'], { env });
  // Windows reads a variable name in any case, so the names must be matched that way there.
  const [gitDir, workTree] = platform === 'win32' ? ['Git_Dir', 'Git_Work_Tree'] : ['GIT_DIR', 'GIT_WORK_TREE'];
  const inherited = { ...env, [gitDir!]: path.join(other, '.git'), [workTree!]: other };
  const service = new GitConfigService({
    run: createCliRunner({ platform, timeoutMs: 20_000 }),
    gitPath: () => findGitExecutable([], { platform, env: inherited }),
    env: inherited,
  });

  const snapshot = await inspect(service, repo);
  expect(snapshot.repository?.root).toBe(repo);
  // The identity is the inspected repository's too, not the one the environment names.
  expect(snapshot.identity[0]).toMatchObject({ value: 'Base', scope: 'global' });
  // None of the fixture's own writes reached the repository the caller's environment names.
  expect((await fs.readFile(outsideConfig)).equals(before)).toBe(true);
});

it('drops repository overrides whatever their case on Windows, and only exact names elsewhere', () => {
  const env = { Git_Dir: 'a', GIT_WORK_TREE: 'b', GIT_CONFIG_GLOBAL: 'c', HOME: 'd' };
  expect(withoutRepositoryOverrides(env, 'win32')).toEqual({ GIT_CONFIG_GLOBAL: 'c', HOME: 'd' });
  expect(withoutRepositoryOverrides(env, 'linux')).toEqual({ Git_Dir: 'a', GIT_CONFIG_GLOBAL: 'c', HOME: 'd' });
});

it('takes the first folder that is inside a repository as the current repository', async () => {
  const { root, repo, service } = await sandbox(() => base);
  expect((await inspect(service, root, path.join(repo, 'src'))).repository?.root).toBe(repo);
  // A folder that no longer exists is passed over, not mistaken for Git being missing.
  expect((await inspect(service, path.join(root, 'deleted'), repo)).repository?.root).toBe(repo);
});

it('says so when Git cannot be found', async () => {
  const { repo } = await sandbox(() => base);
  const service = new GitConfigService({
    run: createCliRunner({ platform, timeoutMs: 20_000 }),
    gitPath: () => findGitExecutable([path.join(repo, 'no-such-git')], { platform, env: { PATH: '' } }),
  });
  expect(await service.inspect([repo])).toEqual({ kind: 'gitMissing' });
});
