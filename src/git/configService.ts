import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CliRunner } from '../core/cliRunner';
import { fsPathKey, type Platform } from '../core/paths';

/** One value as Git lists it: `git config --list --show-origin --show-scope`. */
export type GitConfigEntry = {
  key: string;
  /** Undefined when the key is written with no value at all (`[section] key`), which Git reads as true. */
  value: string | undefined;
  /** Git's own scope name: system, global, local, worktree or command. */
  scope: string;
  /** The origin as Git prints it, for example `file:.git/config` or `command line:`. */
  origin: string;
  /** The absolute path of the origin, when the origin is a file. */
  file?: string;
};

/**
 * Whether an included file takes part in the effective configuration. Inferred from Git's own
 * output: Personas does not evaluate `includeIf` conditions itself.
 */
export type GitIncludeStatus = 'applied' | 'notApplied' | 'empty' | 'missing';

export type GitConfigInclude = {
  /** The `includeIf` condition as written, for example `gitdir:~/work/`. Absent for a plain `include`. */
  condition?: string;
  /** The target as written in the including file. */
  writtenPath: string;
  /** The target resolved against the including file's folder, with `~` expanded. */
  path: string;
  /** Absent when no claim can be made: an `includeIf` rule with no current repository. */
  status?: GitIncludeStatus;
  includes: GitConfigInclude[];
};

export type GitConfigFile = { scope: string; path: string; includes: GitConfigInclude[] };

const identityRoles = ['author', 'committer'] as const;
type GitIdentityRole = typeof identityRoles[number];
interface GitIdentityOverride {
  role: GitIdentityRole;
  kind: 'environment' | 'config';
  source: string;
  emailEmpty?: true;
}

type GitIdentitySource = GitIdentityOverride | { role: GitIdentityRole; kind: 'emptyEmail' };

interface GitEmailFallbackSuppression {
  roles: GitIdentityRole[];
  keys: string[];
}

export interface GitIdentityValue {
  key: 'user.name' | 'user.email';
  value?: string;
  scope?: string;
  file?: string;
  overrides?: GitIdentityOverride[];
  emailFallbackSuppression?: GitEmailFallbackSuppression;
}

export type GitRepository = {
  name: string;
  root: string;
  gitDir: string;
  /** The repository config shared by all worktrees, which can be outside this worktree's Git directory. */
  configPath: string;
};

export type GitConfigSnapshot = {
  kind: 'ok';
  /** Absent when the inspected folder is not inside a repository. */
  repository?: GitRepository;
  identity: GitIdentityValue[];
  /** The files that hold values, by scope, each with its includes nested under it. */
  files: GitConfigFile[];
  /** Every value in the order Git reads it. */
  entries: GitConfigEntry[];
};

/** A failed read can still identify the repository whose configuration needs repair. */
export type GitConfigResult = GitConfigSnapshot
  | { kind: 'gitMissing'; repository?: GitRepository }
  | { kind: 'error'; message: string; repository?: GitRepository };

export type GitConfigServiceOptions = {
  run: CliRunner;
  /** The absolute path of the Git executable, or undefined when there is none. See `findGitExecutable`. */
  gitPath: () => Promise<string | undefined>;
  /** Environment for Git; the host's own when omitted. */
  env?: NodeJS.ProcessEnv;
};

/** The folder `~` stands for in a Git config path: `HOME` when set, as Git itself reads it, else the user's home. */
export function gitHome(env: NodeJS.ProcessEnv = process.env): string {
  return env['HOME'] || os.homedir();
}

const includeKey = /^(?:include|includeif\.(.*))\.path$/s;
/** A path that starts with another user's home, `~alice/…`, which only Git can expand. */
const namedUserPath = /^~[^/]/;
const pathKey = (file: string) => fsPathKey(file, process.platform as Platform);
const exists = (file: string) => fs.access(file).then(() => true, () => false);
/** How many `git config --file` reads run at once. */
const statusReadsAtOnce = 8;

/** Environment variables that tell Git which repository to use, whatever folder it runs in. */
const repositoryOverrides = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_NAMESPACE'];

const environmentName = (name: string, platform: string = process.platform) => platform === 'win32' ? name.toUpperCase() : name;

function withoutEnvironmentKeys(env: NodeJS.ProcessEnv, names: readonly string[], platform: string = process.platform): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !names.includes(environmentName(name, platform))));
}

/**
 * A copy of `env` without the variables that name a repository. Windows variable names ignore
 * case, and a copy is a plain object that no longer does, so there they are matched in any case.
 */
export function withoutRepositoryOverrides(env: NodeJS.ProcessEnv, platform: string = process.platform): NodeJS.ProcessEnv {
  return withoutEnvironmentKeys(env, repositoryOverrides, platform);
}

/** Matches Node's child process environment, where the first sorted key wins on Windows. */
function environmentValues(env: NodeJS.ProcessEnv): ReadonlyMap<string, string | undefined> {
  const values = new Map(Object.entries(env));
  if (process.platform !== 'win32') return values;
  const normalized = new Map<string, string | undefined>();
  for (const name of [...values.keys()].sort()) {
    const key = name.toUpperCase();
    if (!normalized.has(key)) normalized.set(key, values.get(name));
  }
  return normalized;
}

class GitMissingError extends Error {}

type GitSession = Awaited<ReturnType<GitConfigService['session']>>;
type GitRun = GitSession['run'];

/** Splits `git config --list --show-origin --show-scope -z` output: scope, origin, then key and value. */
function parseEntries(stdout: string, cwd: string): GitConfigEntry[] {
  const fields = stdout.split('\0');
  const entries: GitConfigEntry[] = [];
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const scope = fields[i]!;
    const origin = fields[i + 1]!;
    const keyValue = fields[i + 2]!;
    // Git separates key and value with a newline, and leaves it out for a key with no value at all.
    const split = keyValue.indexOf('\n');
    const key = split < 0 ? keyValue : keyValue.slice(0, split);
    const value = split < 0 ? undefined : keyValue.slice(split + 1);
    const file = origin.startsWith('file:') ? path.resolve(cwd, origin.slice('file:'.length)) : undefined;
    entries.push({ key, value, scope, origin, ...(file === undefined ? {} : { file }) });
  }
  return entries;
}

/** One `include` or `includeIf` line as Git came to it. A file included twice has two. */
type Occurrence = { include: GitConfigInclude; key: string; applied: boolean };

/** A config file Git is in the middle of reading. */
type Frame = { key: string; includes: GitConfigInclude[]; pending?: Occurrence };

/** The frame `entry` belongs to, given the files Git has open: the same file, a file just included, or one further up. */
function enter(stack: Frame[], roots: GitConfigFile[], entry: GitConfigEntry & { file: string }): Frame {
  const key = pathKey(entry.file);
  const top = stack.at(-1);
  if (top?.key === key) return top;
  if (top?.pending?.key === key) {
    // Git reads an included file straight after the line that names it.
    top.pending.applied = true;
    const frame: Frame = { key, includes: top.pending.include.includes };
    stack.push(frame);
    return frame;
  }
  while (stack.length > 0 && stack.at(-1)!.key !== key) stack.pop();
  const open = stack.at(-1);
  if (open) return open;
  const root: GitConfigFile = { scope: entry.scope, path: entry.file, includes: [] };
  roots.push(root);
  const frame: Frame = { key, includes: root.includes };
  stack.push(frame);
  return frame;
}

/**
 * Rebuilds the files Git read and the includes each names, from the order of its list: Git lists
 * a file's values up to an include line, then the included file's values if it read that file,
 * then the rest. So each include line is judged on its own, even when two name the same file.
 */
function buildFileTree(
  entries: readonly GitConfigEntry[],
  resolveInclude: (written: string, includingFile: string) => string,
): { files: GitConfigFile[]; occurrences: Occurrence[] } {
  const files: GitConfigFile[] = [];
  const occurrences: Occurrence[] = [];
  const stack: Frame[] = [];
  let scope: string | undefined;
  for (const entry of entries) {
    if (entry.file === undefined) continue;
    // Each scope is a read of its own: a file the global config included is read again, from
    // the top, when it is also the repository's local config.
    if (entry.scope !== scope) stack.length = 0;
    scope = entry.scope;
    const frame = enter(stack, files, { ...entry, file: entry.file });
    delete frame.pending;
    const rule = includeKey.exec(entry.key);
    if (!rule || entry.value === undefined) continue;
    const condition = rule[1];
    const target = resolveInclude(entry.value, entry.file);
    const include: GitConfigInclude = {
      ...(condition === undefined ? {} : { condition }),
      writtenPath: entry.value,
      path: target,
      includes: [],
    };
    frame.includes.push(include);
    frame.pending = { include, key: pathKey(target), applied: false };
    occurrences.push(frame.pending);
  }
  return { files, occurrences };
}

/**
 * Watch listed files and includes, plus the standard locations even if empty, missing or
 * unreadable. A branch switch can change which onbranch: conditions apply.
 */
export function gitConfigWatchFiles(home: string, result: GitConfigResult, env: NodeJS.ProcessEnv = process.env): string[] {
  const files: string[] = [];
  const addIncludes = (includes: readonly GitConfigInclude[]): void => {
    for (const include of includes) {
      files.push(include.path);
      addIncludes(include.includes);
    }
  };
  if (result.kind === 'ok') {
    for (const file of result.files) {
      files.push(file.path);
      addIncludes(file.includes);
    }
  }
  if (result.repository) {
    const { gitDir, configPath } = result.repository;
    files.push(path.join(gitDir, 'HEAD'), configPath, path.join(gitDir, 'config.worktree'));
  }
  const global = env['GIT_CONFIG_GLOBAL']
    ? [env['GIT_CONFIG_GLOBAL']]
    : [path.join(home, '.gitconfig'), path.join(env['XDG_CONFIG_HOME'] || path.join(home, '.config'), 'git', 'config')];
  return [...files, ...global];
}

/** Whether `folder` or a folder above it holds a `.git` entry, so Git should have found a repository there. */
async function hasGitEntryAbove(folder: string): Promise<boolean> {
  for (let current = path.resolve(folder); ; current = path.dirname(current)) {
    if (await exists(path.join(current, '.git'))) return true;
    if (path.dirname(current) === current) return false;
  }
}

/**
 * Reads Git configuration through the `git` CLI and never writes it. Built for the Git
 * Configuration view, and meant to serve a later Git identity audit too.
 */
export class GitConfigService {
  private readonly home: string;

  constructor(private readonly options: GitConfigServiceOptions) {
    this.home = gitHome(options.env);
  }

  /** Resolves Git once per read. With discovery off, commands do not look for a repository around their working directory. */
  private async session() {
    const executable = await this.options.gitPath();
    if (executable === undefined) throw new GitMissingError();
    // Ignore inherited repository locations and GIT_CONFIG, which redirects only git config.
    const base = withoutEnvironmentKeys(this.options.env ?? process.env, [...repositoryOverrides, 'GIT_CONFIG']);
    // Pointed at a repository that does not exist, Git reads system and global configuration
    // without finding one around `cwd`. A home folder that is itself a repository would
    // otherwise decide which `includeIf` rules apply.
    const outside = { ...base, GIT_DIR: path.join(this.home, '.personas-no-repository') };
    const run = (args: string[], cwd: string, discover = true, probeEmail?: string) => {
      const env = discover ? base : outside;
      const commandEnv = probeEmail === undefined ? env : { ...withoutEnvironmentKeys(env, ['EMAIL']), EMAIL: probeEmail };
      return this.options.run(executable, args, { cwd, env: commandEnv });
    };
    return { run, env: base };
  }

  /**
   * The repository whose work tree contains `folder`, or undefined when there is none. Throws
   * when a repository is there and Git cannot read it, so a broken one is not passed off as absent.
   */
  private async findRepository(git: GitRun, folder: string): Promise<GitRepository | undefined> {
    // Starting Git in a folder that is gone fails the same way as Git itself being absent.
    if (!(await exists(folder))) return undefined;
    const result = await git(['rev-parse', '--absolute-git-dir', '--show-toplevel', '--git-path', 'config', '--show-prefix'], folder);
    // Keep the entire prefix, even when empty at the root or containing a newline in a subdirectory.
    const [gitDir, root, config, ...prefix] = result.stdout.replace(/\r?\n$/, '').split(/\r?\n/);
    if (result.code === 0 && gitDir && root && config && prefix.length) {
      // --git-path can be relative to Git's working directory, including when reached through a symlink.
      const configPath = path.resolve(root, prefix.join('\n'), config);
      return { name: path.basename(root), root: path.resolve(root), gitDir: path.resolve(gitDir), configPath };
    }
    // Git found a repository but no work tree: the folder is inside the `.git` folder itself.
    if (gitDir && !root) return undefined;
    if (await hasGitEntryAbove(folder)) throw new Error(result.stderr.trim() || 'Git could not read this repository.');
    return undefined;
  }

  private async firstRepository(git: GitRun, folders: readonly string[]): Promise<GitRepository | undefined> {
    for (const folder of folders) {
      const repository = await this.findRepository(git, folder);
      if (repository) return repository;
    }
    return undefined;
  }

  /** The repository of the first of `folders` that is inside one. Throws when Git cannot run or cannot read it. */
  async resolveRepository(folders: readonly string[]): Promise<GitRepository | undefined> {
    const { run } = await this.session();
    return this.firstRepository(run, folders);
  }

  /**
   * The configuration in effect for the current repository: that of the first of `folders` inside
   * one. With no repository, system and global configuration only.
   */
  async inspect(folders: readonly string[] = []): Promise<GitConfigResult> {
    let repository: GitRepository | undefined;
    try {
      const session = await this.session();
      repository = await this.firstRepository(session.run, folders);
      return await this.read(session, repository);
    } catch (error) {
      const known = repository ? { repository } : {};
      if (error instanceof GitMissingError || (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
        return { kind: 'gitMissing', ...known };
      }
      return { kind: 'error', message: error instanceof Error ? error.message : String(error), ...known };
    }
  }

  private async read({ run: git, env }: GitSession, repository: GitRepository | undefined): Promise<GitConfigSnapshot> {
    // Run from the repository root: Git reports the local file relative to where it runs.
    const cwd = repository?.root ?? this.home;
    const listed = await git(['config', '--list', '--show-origin', '--show-scope', '-z'], cwd, repository !== undefined);
    if (listed.code !== 0) throw new Error(listed.stderr.trim() || `git exited with code ${listed.code}`);
    const all = parseEntries(listed.stdout, cwd);
    // With no repository only system and global configuration is shown: not what the command line
    // or the environment (`GIT_CONFIG_COUNT`) adds, which Git reports under the command scope.
    const entries = repository ? all : all.filter((entry) => entry.scope === 'system' || entry.scope === 'global');
    const named = await this.expandNamedUsers(git, entries, cwd);
    const tree = buildFileTree(entries, (written, includingFile) => named.get(written) ?? this.resolveInclude(written, includingFile));
    await this.setStatuses(git, tree.occurrences, repository !== undefined, cwd);
    const identity = [identityValue(entries, 'user.name'), identityValue(entries, 'user.email')];
    if (repository) {
      const values = environmentValues(env);
      await Promise.all(identity.map((value) => this.setIdentityOverrides(git, cwd, entries, value, values)));
    }
    return {
      kind: 'ok',
      ...(repository ? { repository } : {}),
      identity,
      files: tree.files,
      entries,
    };
  }

  private async setIdentityOverrides(
    git: GitRun,
    cwd: string,
    entries: readonly GitConfigEntry[],
    value: GitIdentityValue,
    env: ReadonlyMap<string, string | undefined>,
  ): Promise<void> {
    const field = value.key === 'user.name' ? 'name' : 'email';
    const roleConfig = identityRoles.map((role) => {
      const key = `${role}.${field}`;
      return { role, key, configured: lastConfigEntry(entries, key)?.value };
    });
    const canFallBack = field === 'email' && value.value === undefined;
    const hasEmail = canFallBack && Boolean(env.get('EMAIL'));
    // A role-specific email setting can suppress autodetection for either role, even when the value is empty.
    const emailKeys = canFallBack ? roleConfig.filter(({ configured }) => configured !== undefined).map(({ key }) => key) : [];
    const results = await Promise.all(roleConfig.map(async ({ role, key, configured }): Promise<GitIdentitySource | undefined> => {
      const variable = `GIT_${role.toUpperCase()}_${field.toUpperCase()}`;
      if (env.get(variable) !== undefined) {
        return this.checkOverrideEmail(git, cwd, field, { role, kind: 'environment', source: variable });
      }
      if (configured) {
        return this.checkOverrideEmail(git, cwd, field, { role, kind: 'config', source: key });
      }
      if (!hasEmail && !emailKeys.length) return undefined;
      return this.probeEmailFallback(git, cwd, role, hasEmail);
    }));
    const sources = results.filter((result) => result !== undefined);
    const overrides = sources.filter((source) => source.kind !== 'emptyEmail');
    if (overrides.length) value.overrides = overrides;
    const rolesWithoutEmail = sources.filter((source) => source.kind === 'emptyEmail').map(({ role }) => role);
    if (emailKeys.length && rolesWithoutEmail.length) {
      value.emailFallbackSuppression = { roles: rolesWithoutEmail, keys: emailKeys };
    }
  }

  /** Git can format a nonempty setting as an empty email address. */
  private async checkOverrideEmail(
    git: GitRun, cwd: string, field: 'name' | 'email', override: GitIdentityOverride,
  ): Promise<GitIdentityOverride> {
    if (field !== 'email') return override;
    const identity = await this.readGitIdentity(git, cwd, override.role);
    return identity?.includes(' <> ') ? { ...override, emailEmpty: true } : override;
  }

  /** Uses a marker to distinguish the EMAIL fallback without comparing or displaying the user's address. */
  private async probeEmailFallback(git: GitRun, cwd: string, role: GitIdentityRole, hasEmail: boolean): Promise<GitIdentitySource | undefined> {
    const marker = 'personas-email-fallback@example.invalid';
    const identity = await this.readGitIdentity(git, cwd, role, marker);
    if (hasEmail && identity?.includes(` <${marker}> `)) {
      return this.checkOverrideEmail(git, cwd, 'email', { role, kind: 'environment', source: 'EMAIL' });
    }
    if (identity?.includes(' <> ')) return { role, kind: 'emptyEmail' };
    return undefined;
  }

  private async readGitIdentity(git: GitRun, cwd: string, role: GitIdentityRole, probeEmail?: string): Promise<string | undefined> {
    const result = await git(['var', `GIT_${role.toUpperCase()}_IDENT`], cwd, true, probeEmail).catch(() => undefined);
    return result?.code === 0 ? result.stdout : undefined;
  }

  /**
   * Include paths under a named user's home (`~alice/shared.inc`), expanded by Git itself: asked
   * for a key with the path as its default, Git answers with the path expanded. It is asked of an
   * empty config source, where no key is set, so the answer is never some configured value.
   */
  private async expandNamedUsers(git: GitRun, entries: readonly GitConfigEntry[], cwd: string): Promise<Map<string, string>> {
    const expanded = new Map<string, string>();
    for (const entry of entries) {
      const written = entry.value;
      if (written === undefined || expanded.has(written) || !namedUserPath.test(written) || !includeKey.test(entry.key)) continue;
      const result = await git(['config', '--file', os.devNull, '--type=path', '--default', written, '--get', 'personas.unset.path'], cwd);
      const answer = result.stdout.replace(/\r?\n$/, '');
      if (result.code === 0 && answer !== '') expanded.set(written, path.resolve(answer));
    }
    return expanded;
  }

  /** A conditional rule is only judged against a repository; a plain include always applies. */
  private async setStatuses(git: GitRun, occurrences: readonly Occurrence[], inRepository: boolean, cwd: string): Promise<void> {
    const judged = occurrences.filter((occurrence) => inRepository || occurrence.include.condition === undefined);
    // Each file Git did not read is asked about once, however many lines name it.
    const unread = [...new Map(judged.filter((o) => !o.applied).map((o) => [o.key, o.include.path])).entries()];
    const statuses = new Map<string, GitIncludeStatus>();
    for (let i = 0; i < unread.length; i += statusReadsAtOnce) {
      const batch = unread.slice(i, i + statusReadsAtOnce);
      await Promise.all(batch.map(async ([key, target]) => statuses.set(key, await this.unreadStatus(git, target, cwd))));
    }
    for (const occurrence of judged) {
      const status = occurrence.applied ? 'applied' : statuses.get(occurrence.key);
      if (status !== undefined) occurrence.include.status = status;
    }
  }

  /** Tells apart the files Git did not take values from: no values in effect, no values at all, or no file. */
  private async unreadStatus(git: GitRun, target: string, cwd: string): Promise<GitIncludeStatus> {
    const result = await git(['config', '--file', target, '--list'], cwd);
    if (result.code === 0) return result.stdout.trim() === '' ? 'empty' : 'notApplied';
    return (await exists(target)) ? 'notApplied' : 'missing';
  }

  private resolveInclude(written: string, includingFile: string): string {
    if (written === '~' || written.startsWith('~/')) return path.join(this.home, written.slice(2));
    return path.resolve(path.dirname(includingFile), written);
  }
}

function lastConfigEntry(entries: readonly GitConfigEntry[], key: string): GitConfigEntry | undefined {
  // The last value Git reads is the one in effect.
  return entries.filter((candidate) => candidate.key === key).at(-1);
}

function identityValue(entries: readonly GitConfigEntry[], key: GitIdentityValue['key']): GitIdentityValue {
  const entry = lastConfigEntry(entries, key);
  if (!entry) return { key };
  return {
    key,
    ...(entry.value === undefined ? {} : { value: entry.value }),
    scope: entry.scope,
    ...(entry.file === undefined ? {} : { file: entry.file }),
  };
}
