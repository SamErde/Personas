# Issue #183: bounded PowerShell Preview discovery

## Decision

Discover only the issue's four standard Preview entry points: the Windows
`%ProgramFiles%\PowerShell\7-preview\pwsh.exe` installer, Windows
`%LOCALAPPDATA%\Microsoft\WindowsApps\pwsh-preview.exe` app alias, macOS
`/usr/local/bin/pwsh-preview`, and Linux `/usr/bin/pwsh-preview`. Keep Preview in
the PowerShell 7 edition and mark each candidate's channel explicitly. Do not
derive Preview candidates from the stable directory enumeration or from PATH.

## Discovery and validation

- Preserve passive discovery and the current background probe. A stable candidate
  resolving into a recognized Preview root or one of the bounded Preview launchers
  is excluded before installation deduplication. A Preview candidate
  resolving into a known stable root is excluded. When a bounded Preview launcher
  resolves to an unfamiliar target, or cannot be resolved passively, retain it
  with an unresolved home for the background probe. Do not guess a
  package-internal root or trust an adjacent assembly at an unfamiliar target.
- Use the candidate's explicit channel when validating CLIXML: major version 7
  with a nonempty prerelease label for Preview, and major 7 with an empty label
  for stable. Windows PowerShell 5 remains stable only. The probe's `$PSHOME`
  result is the canonical root when passive inspection cannot establish it.
  Passive results with a verified adjacent engine assembly can publish without
  starting PowerShell; their channel is the bounded candidate and resolved path,
  not a claim that CLIXML was checked on every refresh.
- Keep the existing current-user rows once per PowerShell 7 edition. Give each
  distinct installation root its own all-users rows. Reconcile homes after
  probing so two launchers resolving to one root produce one all-users set,
  preferring the Preview entry when the channels differ. Label Preview in the
  sidebar even when it is the only installation.
- Preserve the app alias as the executable for runtime probing. Treat MSIX
  all-users locations as read-only.

## Verification

- Unit tests cover all four candidate paths, coexistence and shared-user rows,
  all-users roots, stable/Preview link isolation, failed realpath on a bounded
  Preview launcher, an unfamiliar resolved target, CLIXML channel mismatch,
  and Preview labeling. Run lint,
  unit tests, and build locally.
- Keep existing integration and live validation claims separate: these tests
  simulate installation layouts; they do not establish a live installation on
  every platform.
