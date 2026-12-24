// Probe: what VS Code's own startup cleanup removes (issue #164).
//
// Builds a disposable user-data folder and extensions folder, sets up stale profile folders and
// unused extension versions through the real `code` CLI plus a few hand edits, then starts the
// VS Code desktop window twice and checks what is left. See "VS Code's startup cleanup" in
// docs/spikes/findings.md for the recorded results.
//
// Requirements: Linux with `xvfb-run`; network access to download VS Code (cached by
// @vscode/test-electron in `.vscode-test/` under the current directory); about 3 minutes per
// version.
// Usage:    node docs/spikes/probes/vscode-startup-cleanup.mjs [version ...]   (default: stable)
// Env vars: PROBE_SECONDS  how long each window stays open (default 45; the profile cleaner
//                          runs 10 s after VS Code's shared process starts)
//           PROBE_KEEP=1   keep the sandbox for inspection instead of deleting it
// Exit codes: 0 all checks passed; 1 a check failed or setup failed; 2 not Linux.
// Besides the sandbox and the cache, VS Code itself may create `~/.vscode/argv.json`,
// `~/.vscode/cli/` and `~/.cache/Microsoft/` if they're missing.
/* eslint-disable security/detect-non-literal-fs-filename --
   Every path below is inside this run's mkdtemp sandbox, the repo's hello-ext fixture, or a temp
   copy of it; none comes from outside input. */
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { downloadAndUnzipVSCode, resolveCliArgsFromVSCodeExecutablePath } from '@vscode/test-electron';

if (process.platform !== 'linux') {
  console.error('This probe starts VS Code under xvfb-run and runs on Linux only.');
  process.exit(2);
}

// This script lives in docs/spikes/probes/; the repo root is three levels up.
const root = path.resolve(import.meta.dirname, '..', '..', '..');
const vsce = path.join(root, 'node_modules', '@vscode', 'vsce', 'vsce');
const fixtureId = 'personas-tests.personas-hello-fixture';
const versions = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['stable'];
const seconds = Number(process.env.PROBE_SECONDS || 45);
let failures = 0;

function packVersion(version, outDir) {
  const dir = mkdtempSync(path.join(tmpdir(), `personas-cleanup-ext-${version}-`));
  cpSync(path.join(root, 'test', 'fixtures', 'hello-ext'), dir, { recursive: true });
  const manifest = path.join(dir, 'package.json');
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, 'utf8')), version }, null, 2));
  const out = path.join(outDir, `hello-${version}.vsix`);
  execFileSync(process.execPath, [vsce, 'package', '--allow-missing-repository', '--out', out], { cwd: dir, stdio: 'ignore' });
  rmSync(dir, { recursive: true, force: true });
  return out;
}

function snapshot(userData, extensions) {
  const list = (dir) => (existsSync(dir) ? readdirSync(dir).sort() : []);
  const profiles = path.join(userData, 'User', 'profiles');
  const obsoleteFile = path.join(extensions, '.obsolete');
  return {
    profiles: list(profiles),
    builtin: list(path.join(profiles, 'builtin')),
    versions: list(extensions).filter((n) => n.startsWith(`${fixtureId}-`)).map((n) => n.slice(fixtureId.length + 1)),
    obsolete: existsSync(obsoleteFile)
      ? Object.keys(JSON.parse(readFileSync(obsoleteFile, 'utf8'))).map((n) => n.slice(fixtureId.length + 1)).sort()
      : [],
  };
}

function listedVersions(manifest) {
  return existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).map((e) => e.version).sort() : [];
}

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'} ${label}: ${JSON.stringify(actual)}${ok ? '' : ` (expected ${JSON.stringify(expected)})`}`);
}

async function startWindow(exe, userData, extensions) {
  const child = spawn('xvfb-run', ['-a', exe, '--no-sandbox', '--disable-gpu', '--user-data-dir', userData,
    '--extensions-dir', extensions, '--skip-welcome', '--disable-workspace-trust', '--new-window'], {
    stdio: 'ignore', detached: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '' },
  });
  await delay(seconds * 1000);
  for (const signal of ['SIGTERM', 'SIGKILL']) {
    try { process.kill(-child.pid, signal); } catch { /* already exited */ }
    await delay(4000);
  }
}

for (const requested of versions) {
  const exe = await downloadAndUnzipVSCode(requested);
  const [cli, ...cliArgs] = resolveCliArgsFromVSCodeExecutablePath(exe);
  const version = execFileSync(cli, [...cliArgs, '--version']).toString().split('\n')[0];
  console.log(`\nVS Code ${version}`);

  const work = mkdtempSync(path.join(tmpdir(), 'personas-cleanup-probe-'));
  try {
  const userData = path.join(work, 'data');
  const extensions = path.join(work, 'ext');
  const user = path.join(userData, 'User');
  const registry = path.join(user, 'globalStorage', 'storage.json');
  mkdirSync(path.join(user, 'globalStorage'), { recursive: true });
  mkdirSync(extensions, { recursive: true });
  writeFileSync(path.join(user, 'settings.json'), JSON.stringify({
    'chat.disableAIFeatures': true, 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false,
  }));
  writeFileSync(registry, JSON.stringify({ userDataProfiles: [{ location: 'aaa', name: 'A' }, { location: 'bbb', name: 'B' }] }));
  for (const location of ['aaa', 'bbb']) mkdirSync(path.join(user, 'profiles', location), { recursive: true });

  const code = (...args) => execFileSync(cli, [...cliArgs, '--user-data-dir', userData, '--extensions-dir', extensions, ...args], { stdio: 'pipe' });
  // Profile A lists 0.0.1 and profile B lists 0.0.2. Default installs 0.0.2, then updates to
  // 0.0.3, so 0.0.1 is an older version that a profile still lists.
  code('--profile', 'A', '--install-extension', packVersion('0.0.1', work));
  const v2 = packVersion('0.0.2', work);
  code('--profile', 'B', '--install-extension', v2);
  code('--install-extension', v2);
  code('--install-extension', packVersion('0.0.3', work), '--force');

  // 0.0.0: a version folder that no profile lists.
  const v0 = path.join(extensions, `${fixtureId}-0.0.0`);
  cpSync(path.join(extensions, `${fixtureId}-0.0.1`), v0, { recursive: true });
  const v0Manifest = path.join(v0, 'package.json');
  writeFileSync(v0Manifest, JSON.stringify({ ...JSON.parse(readFileSync(v0Manifest, 'utf8')), version: '0.0.0' }));

  // Unregistered profile folders holding user data, one of them under builtin/.
  for (const folder of ['stale1', path.join('builtin', 'staleagent')]) {
    mkdirSync(path.join(user, 'profiles', folder), { recursive: true });
    writeFileSync(path.join(user, 'profiles', folder, 'settings.json'), '{"editor.fontSize": 20}');
  }

  console.log(' Before any window starts');
  const before = snapshot(userData, extensions);
  check('profile folders', before.profiles, ['aaa', 'bbb', 'builtin', 'stale1']);
  check('fixture versions', before.versions, ['0.0.0', '0.0.1', '0.0.2', '0.0.3']);
  check('obsolete versions', before.obsolete, []);
  check("A's list", listedVersions(path.join(user, 'profiles', 'aaa', 'extensions.json')), ['0.0.1']);
  check("B's list", listedVersions(path.join(user, 'profiles', 'bbb', 'extensions.json')), ['0.0.2']);
  check("Default's list", listedVersions(path.join(extensions, 'extensions.json')), ['0.0.3']);
  check('0.0.0 has VS Code install metadata', typeof JSON.parse(readFileSync(v0Manifest, 'utf8')).__metadata?.installedTimestamp, 'number');

  // Delete profile B by hand while VS Code is closed: its registry entry goes, while its folder
  // and its extension list (the only one naming 0.0.2) stay.
  writeFileSync(registry, JSON.stringify({ userDataProfiles: [{ location: 'aaa', name: 'A' }] }));

  await startWindow(exe, userData, extensions);
  console.log(' After window start #1');
  const first = snapshot(userData, extensions);
  check('profile folders other than builtin/', first.profiles.filter((n) => n !== 'builtin'), ['aaa']);
  // VS Code 1.101.0 also deleted builtin/; 1.151.1 skips that folder by name. Reported, not checked.
  console.log(`  INFO builtin/ contents: ${JSON.stringify(first.builtin)}`);
  // 0.0.0 and 0.0.2 must each be either marked obsolete with the folder still on disk, or already
  // deleted: marking and deleting both run at startup and aren't ordered against each other.
  check('listed versions kept', ['0.0.1', '0.0.3'].filter((v) => first.versions.includes(v)), ['0.0.1', '0.0.3']);
  check('unlisted versions marked or deleted', ['0.0.0', '0.0.2'].map((v) =>
    first.versions.includes(v) ? (first.obsolete.includes(v) ? 'marked' : 'unmarked') : 'deleted'
  ).map((state) => state !== 'unmarked'), [true, true]);
  console.log(`  INFO on disk: ${JSON.stringify(first.versions)}; marked: ${JSON.stringify(first.obsolete)}`);

  await startWindow(exe, userData, extensions);
  console.log(' After window start #2');
  const second = snapshot(userData, extensions);
  check('fixture versions', second.versions, ['0.0.1', '0.0.3']);
  check('obsolete versions', second.obsolete, []);
  console.log(`  INFO builtin/ contents: ${JSON.stringify(second.builtin)}`);

  } finally {
    if (process.env.PROBE_KEEP === '1') console.log(` Sandbox kept: ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
