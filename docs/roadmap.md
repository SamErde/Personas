# Personas roadmap

This is what's planned for Personas. Each area links to its tracking issue, where you can follow progress or add your thoughts. Plans can change; the [changelog](../CHANGELOG.md) records what has actually shipped.

## Git Configuration ([#236](https://github.com/SamErde/Personas/issues/236))

- Research a read-only Git Configuration view in WSL 2 Remote windows. The view works in local desktop windows only today.

Saving and applying named Git identities is no longer planned; see the [project history](history.md).

## Extension Matrix and cleanup ([#164](https://github.com/SamErde/Personas/issues/164))

- Cleaning up stale profile folders and old versions of installed extensions.

## Waiting on VS Code

- A supported, idempotent API for reading and changing **Apply Extension to all Profiles** is
  tracked in [`microsoft/vscode#350848`](https://github.com/microsoft/vscode/issues/350848).
  [Personas](https://marketplace.visualstudio.com/items?itemName=SamErde.personas) retains its
  guarded experimental action while waiting on VS Code, and the native flow remains the supported
  fallback. The implementation and filing record are in
  [#166](https://github.com/SamErde/Personas/issues/166).
