# Issue #184: PowerShell discovery validation plan

## Decision

Publish a finite scenario matrix in `docs/powershell-discovery-validation.md`. Each row will name its expected behavior, the evidence already present, the evidence level (unit, hosted integration, or live/manual), and any remaining verification. A passing fixture test is evidence for the modeled behavior only. Hosted CI is evidence for the OS and PowerShell installation actually present on that runner; a live/manual claim needs a dated environment and observation.

Keep #182's WSL 2 Remote-window result conditional until that separate spike produces evidence. Do not change production discovery behavior solely to make a matrix row pass. A defect found by new verification should be fixed with a focused regression test.

## Implementation sequence

1. Inventory existing tests and CI coverage for Windows PowerShell 5.1, supported PowerShell 7 paths, XDG roots, link states, inaccessible paths, redirected Documents and registry expansion, and watcher replacement. Record precise test names and evidence limits in the matrix.
2. Add focused automated tests only for demonstrated gaps. Existing tests already cover basic XDG roots, relative and inaccessible links, and registry expansion. Check inaccessible direct profile paths and registry disagreement before adding tests.
3. Credit the existing VS Code integration test for real file and directory watcher events on each OS only after checking its hosted CI result. Its installation is a fixture, so it cannot prove canonical PowerShell paths. Do not add a hosted real-installation check that silently skips; any new check must report OS, architecture, executable, version, resolved paths, and explicit pass or pending status.
4. Provide a bounded live/manual checklist for unproven configurations: redirected Windows Documents, actual Windows PowerShell 5.1 and supported PowerShell 7 layouts, and permission failures. Compare `$PSHOME` and `$PROFILE` values for All Users/Current User and All Hosts/Console/VS Code (plus ISE for Windows PowerShell) against inventory rows. The probe alone reports only `$PSHOME` and CurrentUserAllHosts; label other rows as derived until separately observed. Record unrun cases as pending, not passed.
5. Run lint, unit tests, build, and available integration checks. Review evidence and update the matrix with actual outcomes before opening the PR.

## Acceptance

- Every in-scope scenario in #184 has a finite row and an explicit evidence status.
- Existing coverage is linked by exact test location; new tests cover meaningful gaps.
- No row claims live platform proof from fixtures, mocked filesystem calls, or a CI job that lacks the relevant installation or configuration. Pending rows name the exact platform/layout or configuration to check.
- WSL 2 is deferred to #182 with a clear condition for adding its result.
- The user guide or release checklist points to the matrix so the manual work survives issue closure.
