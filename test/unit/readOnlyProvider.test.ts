import { expect, it, vi } from 'vitest';
import { PersonasReadOnlyContentProvider } from '../../src/panel/readOnlyProvider';

const host = vi.hoisted(() => ({
  remoteName: 'wsl' as string | undefined,
  readFile: vi.fn(async () => Buffer.from('local content')),
}));

vi.mock('vscode', () => ({
  env: {get remoteName() { return host.remoteName; }},
  workspace: {fs:{readFile:host.readFile}},
  Uri: {file: (file: string) => file},
  EventEmitter: class {dispose() {}},
}));

it('keeps file-backed previews local even when VS Code restores a virtual document remotely', async () => {
  const provider = new PersonasReadOnlyContentProvider();
  const uri = {path:'/Preview', query:'/example/profile/extensions.json'} as
    Parameters<typeof provider.provideTextDocumentContent>[0];
  try {
    expect(await provider.provideTextDocumentContent(uri)).toContain('local desktop windows');
    expect(host.readFile).not.toHaveBeenCalled();

    host.remoteName = undefined;
    expect(await provider.provideTextDocumentContent(uri)).toBe('local content');
    expect(host.readFile).toHaveBeenCalledWith(uri.query);
  } finally {
    provider.dispose();
  }
});
