import { symlinksAvailable } from './symlinkCapability';
import { afterEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { createProfile, inspectProfile, deleteProfile, nearestExistingDirectory } from '../../src/powershell/files';
import type { ProfileLocation } from '../../src/powershell/profiles';
vi.mock('node:fs/promises', {spy:true});
const roots: string[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const root of roots.splice(0)) await fs.rm(root, {recursive:true, force:true}); });
it('creates an empty profile without overwriting a file that already exists', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const location: ProfileLocation = {id:'test', edition:'PowerShell 7', scope:'Current User', host:'Console', path:path.join(root,'nested','profile.ps1'), readOnly:false};
  expect((await inspectProfile(location)).state).toBe('missing');
  await createProfile(location);
  expect(await fs.readFile(location.path!, 'utf8')).toBe('');
  await fs.writeFile(location.path!, 'keep me');
  await createProfile(location);
  expect(await fs.readFile(location.path!, 'utf8')).toBe('keep me');
});

it('blocks deletion of unsaved files and never calls trash', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const location: ProfileLocation = {id:'delete', edition:'PowerShell 7', scope:'Current User', host:'Console', path:path.join(root,'profile.ps1'), readOnly:false};
  await fs.writeFile(location.path!, 'keep me');
  let trashed = false;
  await expect(deleteProfile(location, {
    confirm: async () => true, isDirty: async () => true,
    trash: async () => { trashed = true; }, canTrashLinks: false,
  })).rejects.toThrow('unsaved');
  expect(trashed).toBe(false);
  expect(await fs.readFile(location.path!, 'utf8')).toBe('keep me');
});

it('reports a direct profile file denied for reading as inaccessible', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const file = path.join(root, 'profile.ps1');
  await fs.writeFile(file, 'private');
  const location: ProfileLocation = {id:'denied', edition:'PowerShell 7', scope:'Current User', host:'Console', path:file, readOnly:false};
  const access = vi.spyOn(fs, 'access').mockImplementation(async requested => {
    if (requested === file) throw Object.assign(new Error('access denied'), {code:'EACCES'});
  });
  try {
    const row = await inspectProfile(location);
    expect(row.state).toBe('inaccessible');
    await expect(createProfile(location)).rejects.toThrow('access denied');
    expect(await fs.readFile(file, 'utf8')).toBe('private');
  } finally { access.mockRestore(); }
});

it.skipIf(!symlinksAvailable)('recognizes broken links and refuses to create over them', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const file = path.join(root, 'profile.ps1');
  await fs.symlink(path.join(root, 'absent.ps1'), file);
  const location: ProfileLocation = {id:'link',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false};
  expect((await inspectProfile(location)).state).toBe('brokenLink');
  await expect(createProfile(location)).rejects.toThrow();
  expect((await fs.lstat(file)).isSymbolicLink()).toBe(true);
});
it('rechecks a file changed during deletion confirmation', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const file = path.join(root, 'profile.ps1'); await fs.writeFile(file, 'old');
  const location: ProfileLocation = {id:'race',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false};
  let trashed = false;
  await expect(deleteProfile(location, {
    confirm: async () => {await fs.writeFile(file, 'changed contents'); return true;},
    isDirty: async () => false, trash: async () => {trashed=true;}, canTrashLinks:false,
  })).rejects.toThrow('changed');
  expect(trashed).toBe(false);
});
it('preserves files when Trash fails and respects cancellation', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const file = path.join(root, 'profile.ps1'); await fs.writeFile(file, '');
  const location: ProfileLocation = {id:'trash',edition:'PowerShell 7',scope:'All Users',host:'Console',path:file,readOnly:false};
  let calls=0;
  const options = {confirm:async()=>false,isDirty:async()=>false,trash:async()=>{calls++;throw new Error('Trash unavailable');},canTrashLinks:false};
  await deleteProfile(location, options); expect(calls).toBe(0);
  await expect(deleteProfile(location, {...options,confirm:async()=>true})).rejects.toThrow('Trash unavailable');
  expect(await fs.readFile(file,'utf8')).toBe('');
});
it.skipIf(!symlinksAvailable)('deletes only a link when a recoverable link-aware adapter is available', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const target=path.join(root,'target.ps1'), file=path.join(root,'profile.ps1');
  await fs.writeFile(target,'keep target'); await fs.symlink(target,file);
  const location: ProfileLocation = {id:'link',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false};
  await deleteProfile(location, {confirm:async()=>true,isDirty:async()=>false,
    trash:async source=>fs.rename(source,path.join(root,'trash-link')),canTrashLinks:true});
  expect(await fs.readFile(target,'utf8')).toBe('keep target');
  expect((await fs.lstat(path.join(root,'trash-link'))).isSymbolicLink()).toBe(true);
});

it.skipIf(!symlinksAvailable)('reports a linked profile whose target is denied for reading as inaccessible', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const target=path.join(root,'private.ps1'), file=path.join(root,'profile.ps1');
  await fs.writeFile(target,'private'); await fs.symlink(target,file);
  const location: ProfileLocation = {id:'denied-link',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false};
  const resolved = await fs.realpath(target);
  const access = vi.spyOn(fs, 'access').mockImplementation(async requested => {
    if (requested === file || requested === resolved) throw Object.assign(new Error('access denied'), {code:'EACCES'});
  });
  try {
    const row=await inspectProfile(location);
    expect(row.state).toBe('inaccessible');
    expect(row.target).toBe(resolved);
    expect(row.detail).toContain('access denied');
  } finally { access.mockRestore(); }
});

it.skipIf(!symlinksAvailable || process.platform === 'win32')('reports an unreadable linked target without losing the link destination', async (ctx) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  const target=path.join(root,'private.ps1'), file=path.join(root,'profile.ps1');
  await fs.writeFile(target,'private'); await fs.symlink(target,file);
  const location: ProfileLocation = {id:'private',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false};
  await fs.chmod(target,0);
  // A process that bypasses file read permission (root by default, through CAP_DAC_OVERRIDE or
  // CAP_DAC_READ_SEARCH) can still read a mode-0 file, so chmod 0 can't make the read fail there.
  // The mocked test above covers the same branch everywhere.
  const stillReadable = await fs.access(target, fs.constants.R_OK).then(() => true, () => false);
  if (stillReadable) await fs.chmod(target,0o600);
  ctx.skip(stillReadable, 'file mode bits do not restrict this process (for example, running as root)');
  try {
    const row=await inspectProfile(location);
    expect(row.state).toBe('inaccessible');
    expect(row.target).toBe(await fs.realpath(target));
  } finally {await fs.chmod(target,0o600);}
});

it.skipIf(!symlinksAvailable)('rejects a regular file replaced by a link during the first dirty check', async () => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'personas-race-')); roots.push(root);
  const file=path.join(root,'profile.ps1'), target=path.join(root,'target.ps1');
  await fs.writeFile(file,'original'); await fs.writeFile(target,'target');
  const location: ProfileLocation={id:'race',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false};
  let first=true, trashed=false;
  await expect(deleteProfile(location,{
    confirm:async()=>true,canTrashLinks:false,trash:async()=>{trashed=true;},
    isDirty:async()=>{if(first){first=false;await fs.unlink(file);await fs.symlink(target,file);}return false;},
  })).rejects.toThrow('changed');
  expect(trashed).toBe(false);
});
it.skipIf(!symlinksAvailable)('drops stale link targets when re-inspecting a cached row', async () => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'personas-stale-')); roots.push(root);
  const file=path.join(root,'profile.ps1'), target=path.join(root,'target.ps1');
  await fs.writeFile(target,'target');await fs.symlink(target,file);
  const location: ProfileLocation={id:'stale',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false};
  const cached=await inspectProfile(location);
  await fs.unlink(file);await fs.writeFile(file,'replacement',{flag:'wx'});
  const row=await inspectProfile(cached);
  expect(row.state).toBe('existing');expect(row.target).toBeUndefined();expect(row.detail).toBeUndefined();
});

it.skipIf(!symlinksAvailable).each([true, false])('resolves a relative profile link under a symlinked parent (exists=%s)', async exists => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'personas-parent-link-')); roots.push(root);
  const canonical=await fs.realpath(root);
  await fs.mkdir(path.join(root,'dotfiles','powershell'),{recursive:true});
  await fs.mkdir(path.join(root,'config'));
  await fs.symlink(path.join(root,'dotfiles','powershell'),path.join(root,'config','powershell'),'dir');
  const target=path.join(canonical,'dotfiles','shared.ps1');
  if (exists) await fs.writeFile(target,'target');
  const file=path.join(root,'config','powershell','profile.ps1');
  await fs.symlink('../shared.ps1',file);
  const row=await inspectProfile({id:'parent-link',edition:'PowerShell 7',scope:'Current User',host:'Console',path:file,readOnly:false});
  expect(row.state).toBe(exists?'existing':'brokenLink');
  expect(row.target).toBe(target);
});

it('finds the nearest existing directory without creating the missing ones', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'personas-profile-')); roots.push(root);
  await fs.writeFile(path.join(root, 'file.txt'), 'not a directory');
  expect(await nearestExistingDirectory(root)).toBe(root);
  expect(await nearestExistingDirectory(path.join(root, 'absent', 'powershell'))).toBe(root);
  expect(await nearestExistingDirectory(path.join(root, 'file.txt', 'nested'))).toBe(root);
  expect(await fs.readdir(root)).toEqual(['file.txt']);
});
