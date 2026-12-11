# Personas roadmap

This is what's planned for Personas. Each area links to its tracking issue, where you can follow progress or add your thoughts. Plans can change; the [changelog](../CHANGELOG.md) records what has actually shipped.

## Git personas ([#162](https://github.com/SamErde/Personas/issues/162))

A Git persona is a saved, named Git identity that you can apply to the right repositories.

- **Stage 1.** The read-only Git Configuration view shipped in 1.5.0 with the configured identity, its config and include files, and the full effective configuration. The follow-up after 1.7.0 adds warnings when an environment variable or role-specific config key supplies the author or committer identity ([#196](https://github.com/SamErde/Personas/issues/196)).
- **Next (stage 2):**
  - a persona catalog that syncs with Settings Sync;
  - creating a persona from the identity in effect;
  - binding a persona to a repository, kept on this machine only;
  - applying a persona to a repository, with a preview, a check afterwards, and a rollback if anything fails;
  - choosing the repository in multi-repository workspaces.
- **Later:**
  - linking Git personas to VS Code profiles;
  - a persona editor;
  - directory rules managed with `includeIf`;
  - signing and credential policies;
  - remote, WSL, and container windows.

## PowerShell Profiles ([#163](https://github.com/SamErde/Personas/issues/163))

- Read-only PowerShell Profiles in the connected WSL 2 Remote window ([#182](https://github.com/SamErde/Personas/issues/182)). The first scope covers Home inventory, runtime opt-in, Copy Path, and Open in one remote tab. Create, reveal, watching, Trash, and linked profiles require separate validation.
- Complete the finite discovery-validation matrix, distinguishing automated, hosted-integration,
  and live evidence ([#184](https://github.com/SamErde/Personas/issues/184)).

## Extension Matrix and cleanup ([#164](https://github.com/SamErde/Personas/issues/164))

- Cleaning up stale profile folders and old versions of installed extensions.
- Showing translated extension display names.

## Waiting on VS Code

- A supported, idempotent API for reading and changing **Apply Extension to all Profiles** is
  tracked in [`microsoft/vscode#350848`](https://github.com/microsoft/vscode/issues/350848).
  [Personas](https://marketplace.visualstudio.com/items?itemName=SamErde.personas) retains its
  guarded experimental action while waiting on VS Code, and the native flow remains the supported
  fallback. The implementation and filing record are in
  [#166](https://github.com/SamErde/Personas/issues/166).

## Verification

These checks have been identified but not yet run:

- the remaining manual workspace-status scenarios ([#167](https://github.com/SamErde/Personas/issues/167));
- confirming paths and command-line behaviour on macOS and Linux, and portable mode ([#168](https://github.com/SamErde/Personas/issues/168)).
