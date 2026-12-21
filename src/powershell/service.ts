import * as path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { buildProfileLocations, type EditionInfo, type PowerShellInventory, type PowerShellPreferences, type ProfileRow } from './profiles';
import { discoverPowerShell, documentsDirectory, isPowerShellHome, probeInstallation, userProfileDirectory } from './discovery';
import { inspectProfile } from './files';

type ProbeResult = {home: string; userDirectory: string};
type ProbeFailure = {error: unknown; edition: EditionInfo['edition']};
type CachedProbeOutcome = {result: ProbeResult} | ProbeFailure;
type ProbeFailures = Map<string, ProbeFailure>;
type ProbeOutcome = CachedProbeOutcome | {skipped: true};
export interface PowerShellRefresh {
  initial: PowerShellInventory;
  settled: Promise<PowerShellInventory | undefined>;
  generation: number;
}

const passivePreferences: PowerShellPreferences = {
  allowRuntimeDiscovery: false,
  includeWindowsPowerShell: true,
};
const disagreementReason = 'PowerShell installations disagree on the current-user profile location.';

function cloneEditions(editions: readonly EditionInfo[]): EditionInfo[] {
  return editions.map(edition => ({
    ...edition,
    installations: edition.installations.map(installation => ({...installation})),
  }));
}

function preferencesOf(preferences: PowerShellPreferences | boolean): PowerShellPreferences {
  return typeof preferences === 'boolean'
    ? {...passivePreferences, includeWindowsPowerShell: preferences}
    : preferences;
}

function needsResolution(edition: EditionInfo): boolean {
  return [
    edition.installations.length > 0,
    [!edition.userDirectory, edition.installations.some(item => !item.home)].some(Boolean),
  ].every(Boolean);
}

export class PowerShellService {
  private outcomes = new Map<string, CachedProbeOutcome>();
  private pendingRetries: ProbeFailures = new Map();
  private inFlight = new Map<string, Promise<ProbeOutcome>>();
  private activeProbes = 0;
  private probeWaiters: Array<()=>void> = [];
  private registryDocuments?: Promise<string | undefined>;
  private resolvedRegistryDocuments?: string;
  generation = 0;
  private runtimeDiscoveryAllowed = false;
  private windowsPowerShellIncluded = true;
  private current: PowerShellInventory = { editions: [], rows: [] };
  constructor(
    private readonly discover = (includeWindowsPowerShell: boolean) => discoverPowerShell(undefined, includeWindowsPowerShell),
    private readonly probe = probeInstallation,
    private readonly platform = process.platform,
    private readonly holdsPowerShell = isPowerShellHome,
    private readonly readDocuments = documentsDirectory,
  ) {}

  async refresh(
    preferences: PowerShellPreferences | boolean = passivePreferences,
    retryFailures = false,
  ): Promise<PowerShellRefresh> {
    const effective = preferencesOf(preferences);
    this.setRuntimeDiscoveryAllowed(effective.allowRuntimeDiscovery);
    this.setWindowsPowerShellIncluded(effective.includeWindowsPowerShell);
    const failures = this.failedProbes();
    // A watcher can supersede Refresh before a probe starts. Carry its request only
    // while the same failure is cached. Even another failed attempt replaces that object.
    const retries = new Map([...failures].filter(([executable, failure]) =>
      effective.allowRuntimeDiscovery && (effective.includeWindowsPowerShell || failure.edition !== 'Windows PowerShell')
      && (retryFailures || this.pendingRetries.get(executable) === failure)));
    this.pendingRetries = retries;
    if (retryFailures) {
      this.registryDocuments = undefined;
      this.resolvedRegistryDocuments = undefined;
    }
    const generation = ++this.generation;
    const retire = () => { if (generation === this.generation) retries.clear(); };
    try {
      const refresh = await this.prepareRefresh(generation, effective, failures, retries);
      return {...refresh, settled: refresh.settled.finally(retire)};
    } catch (error) {
      retire();
      throw error;
    }
  }

  private async prepareRefresh(
    generation: number, effective: PowerShellPreferences, failures: ProbeFailures, retries: ProbeFailures,
  ): Promise<PowerShellRefresh> {
    const discovered = await this.discover(effective.includeWindowsPowerShell);
    let working: EditionInfo[];
    let initial: PowerShellInventory;
    do {
      working = cloneEditions(discovered);
      for (const edition of working) {
        await this.applyEditionCache(edition);
        this.deduplicateHomes(edition);
        // A watcher can supersede a retry of an otherwise complete edition.
        if (edition.installations.some(({executable}) =>
          failures.has(executable) && (retries.has(executable) || this.inFlight.has(executable)))) {
          edition.resolving = true;
        }
      }
      if (generation === this.generation && retries.size) {
        const present = new Set(working.flatMap(edition => edition.installations.map(item => item.executable)));
        for (const executable of retries.keys()) if (!present.has(executable)) retries.delete(executable);
      }
      initial = await this.compose(this.initialEditions(working, effective.allowRuntimeDiscovery));
    } while (generation === this.generation && this.takeRecoveredFailures(failures));
    if (generation === this.generation) this.current = initial;

    const settled = initial.editions.some(edition => edition.resolving)
      ? this.settle(generation, working, effective, retries)
      : Promise.resolve(undefined);
    return {initial, settled, generation};
  }

  setRuntimeDiscoveryAllowed(allowed: boolean): void {
    if (this.runtimeDiscoveryAllowed === allowed) return;
    this.runtimeDiscoveryAllowed = allowed;
    if (!allowed) {
      this.pendingRetries.clear();
      this.generation++;
    }
  }

  setWindowsPowerShellIncluded(included: boolean): void {
    if (this.windowsPowerShellIncluded === included) return;
    this.windowsPowerShellIncluded = included;
    if (!included) {
      for (const [executable, failure] of this.pendingRetries) {
        if (failure.edition === 'Windows PowerShell') this.pendingRetries.delete(executable);
      }
    }
    this.generation++;
  }

  get snapshot(): PowerShellInventory { return this.current; }
  row(id: string): ProfileRow | undefined { return this.current.rows.find(row => row.id === id); }

  async resolve(installationId: string, preferences: PowerShellPreferences): Promise<void> {
    this.setRuntimeDiscoveryAllowed(preferences.allowRuntimeDiscovery);
    this.setWindowsPowerShellIncluded(preferences.includeWindowsPowerShell);
    if (!preferences.allowRuntimeDiscovery) throw new Error('Runtime discovery is off');
    const generation = this.generation;
    for (const edition of this.current.editions) {
      if (!preferences.includeWindowsPowerShell && edition.edition === 'Windows PowerShell') continue;
      const installation = edition.installations.find(item => item.id === installationId);
      if (!installation) continue;
      const outcome = await this.probeFresh(
        installation, edition, () => this.canProbe(generation, true, edition.edition),
      );
      if ('result' in outcome) return;
      if ('error' in outcome) throw outcome.error;
      const included = edition.edition !== 'Windows PowerShell' || this.windowsPowerShellIncluded;
      const state = Number(this.runtimeDiscoveryAllowed) * (1 + Number(included));
      throw new Error([
        'Runtime discovery is off',
        'Windows PowerShell is excluded in Personas Settings',
        'Runtime discovery request was superseded; retry',
      ][state]);
    }
    throw new Error('Installation is no longer available; refresh first');
  }

  private async settle(
    generation: number,
    editions: EditionInfo[],
    preferences: PowerShellPreferences,
    retries: ProbeFailures,
  ): Promise<PowerShellInventory | undefined> {
    await nextTurn();
    await Promise.all(editions.map(edition =>
      this.resolveEdition(edition, generation, preferences.allowRuntimeDiscovery, retries)));
    const inventory = await this.compose(editions);
    if (generation !== this.generation) return undefined;
    this.current = inventory;
    return inventory;
  }

  private async resolveEdition(
    edition: EditionInfo, generation: number, allowRuntime: boolean, retries: ProbeFailures,
  ): Promise<void> {
    try {
      const disagreement = edition.reason === disagreementReason;
      const directories = new Set(
        [edition.userDirectory].filter((value): value is string => !!value).map(value => this.directoryKey(value)),
      );
      const canStart = () => this.canProbe(generation, allowRuntime, edition.edition);
      await Promise.all(edition.installations.map(installation => {
        const cached = this.outcomes.get(installation.executable);
        if (!cached || 'result' in cached) return;
        if (cached === retries.get(installation.executable)) {
          return this.probeFresh(installation, edition, canStart);
        }
        return this.inFlight.get(installation.executable);
      }));
      if (allowRuntime && !disagreement) await this.resolveRuntime(edition, directories, canStart);
      this.applySuccessfulOutcomes(edition, directories);
      this.deduplicateHomes(edition);
      if (disagreement || directories.size > 1) {
        edition.userDirectory = undefined;
        edition.reason = disagreementReason;
        return;
      }
      await this.applyRegistryFallback(edition);
      if (!edition.userDirectory && edition.installations.length) {
        edition.reason = 'Profile location unresolved after PowerShell and registry checks.';
      }
    } finally {
      edition.resolving = false;
    }
  }

  private canProbe(
    generation: number, allowedAtStart: boolean, edition: EditionInfo['edition'],
  ): boolean {
    const editionAllowed = Number(edition === 'Windows PowerShell') <= Number(this.windowsPowerShellIncluded);
    return [allowedAtStart,this.runtimeDiscoveryAllowed,generation === this.generation,editionAllowed].every(Boolean);
  }

  private async resolveRuntime(
    edition: EditionInfo, directories: Set<string>, canStart: () => boolean,
  ): Promise<void> {
    if (!edition.userDirectory) await this.resolveUserDirectory(edition, directories, canStart);
    const unresolved = edition.installations.filter(installation => !installation.home);
    await Promise.all(unresolved.map(installation => this.resolveHome(installation, edition, directories, canStart)));
  }

  /** A failed preferred installation must not hide a viable alternative in the same edition. */
  private async resolveUserDirectory(
    edition: EditionInfo, directories: Set<string>, canStart: () => boolean,
  ): Promise<void> {
    for (const installation of edition.installations) {
      const outcome = await this.probeCached(installation, edition, canStart);
      if ('skipped' in outcome) return;
      if ('error' in outcome) continue;
      installation.home ??= outcome.result.home;
      directories.add(this.directoryKey(outcome.result.userDirectory));
      edition.userDirectory = outcome.result.userDirectory;
      return;
    }
  }

  private async resolveHome(
    installation: EditionInfo['installations'][number], edition: EditionInfo, directories: Set<string>,
    canStart: () => boolean,
  ): Promise<void> {
    const outcome = await this.probeCached(installation, edition, canStart);
    if (!('result' in outcome)) return;
    installation.home = outcome.result.home;
    directories.add(this.directoryKey(outcome.result.userDirectory));
  }

  /** Cached successes on installations skipped above still participate in disagreement checks. */
  private applySuccessfulOutcomes(edition: EditionInfo, directories: Set<string>): void {
    for (const installation of edition.installations) {
      const outcome = this.outcomes.get(installation.executable);
      if (!outcome || 'error' in outcome) continue;
      installation.home ??= outcome.result.home;
      directories.add(this.directoryKey(outcome.result.userDirectory));
      edition.userDirectory ??= outcome.result.userDirectory;
    }
  }

  private async applyRegistryFallback(edition: EditionInfo): Promise<void> {
    if ([edition.userDirectory,this.platform !== 'win32',!edition.installations.length].some(Boolean)) return;
    this.registryDocuments ??= this.readDocuments().catch(() => undefined);
    const pending = this.registryDocuments;
    const documents = await pending;
    if (this.registryDocuments === pending) this.resolvedRegistryDocuments = documents;
    edition.userDirectory = userProfileDirectory(this.platform, edition.edition, process.env, '', documents);
  }

  private async applyEditionCache(edition: EditionInfo): Promise<void> {
    const directories = new Map<string, string>();
    if (edition.userDirectory) directories.set(this.directoryKey(edition.userDirectory), edition.userDirectory);
    for (const installation of edition.installations) {
      const result = await this.validCachedResult(installation);
      if (!result) continue;
      installation.home ??= result.home;
      directories.set(this.directoryKey(result.userDirectory), result.userDirectory);
    }
    this.applyDirectoryAgreement(edition, directories);
  }

  /** Display registry paths immediately, keeping them out of runtime agreement checks. */
  private initialEditions(working: EditionInfo[], allowRuntime: boolean): EditionInfo[] {
    const initial = cloneEditions(working);
    for (const edition of initial) {
      const fallback = this.cachedRegistryDirectory(edition);
      if (fallback) edition.userDirectory = fallback;
      const verify = fallback && allowRuntime && this.canVerifyFallback(edition);
      if (verify || needsResolution(edition)) edition.resolving = true;
    }
    return initial;
  }

  private cachedRegistryDirectory(edition: EditionInfo): string | undefined {
    const documents = this.resolvedRegistryDocuments;
    const useRegistry = [
      !edition.userDirectory, this.platform === 'win32', edition.installations.length > 0,
      edition.reason !== disagreementReason, documents,
    ].every(Boolean);
    return useRegistry ? userProfileDirectory(this.platform, edition.edition, process.env, '', documents) : undefined;
  }

  private canVerifyFallback(edition: EditionInfo): boolean {
    return edition.installations.some(({executable}) => {
      // A concurrent probe may have succeeded since applyEditionCache read this installation.
      const cached = this.outcomes.get(executable);
      return !cached || 'result' in cached || this.inFlight.has(executable);
    });
  }

  private async validCachedResult(
    installation: EditionInfo['installations'][number],
  ): Promise<ProbeResult | undefined> {
    const outcome = this.outcomes.get(installation.executable);
    if (!outcome || 'error' in outcome) return undefined;
    if (!installation.home) {
      const valid = await this.holdsPowerShell(outcome.result.home);
      if (this.outcomes.get(installation.executable) !== outcome) {
        return this.validCachedResult(installation);
      }
      if (valid) return outcome.result;
      this.outcomes.delete(installation.executable);
      return undefined;
    }
    return outcome.result;
  }

  private applyDirectoryAgreement(edition: EditionInfo, directories: Map<string, string>): void {
    if (!directories.size) return;
    if (directories.size === 1) {
      edition.userDirectory = directories.values().next().value;
      return;
    }
    edition.userDirectory = undefined;
    edition.reason = disagreementReason;
  }

  private probeCached(
    installation: EditionInfo['installations'][number], edition: EditionInfo, canStart: () => boolean,
  ): Promise<ProbeOutcome> {
    const running = this.inFlight.get(installation.executable);
    if (running) return this.joinProbe(running, installation, edition, canStart, false);
    const cached = this.outcomes.get(installation.executable);
    if (cached) return Promise.resolve(cached);
    return this.probeFresh(installation, edition, canStart);
  }

  private probeFresh(
    installation: EditionInfo['installations'][number], edition: EditionInfo, canStart: () => boolean,
  ): Promise<ProbeOutcome> {
    const running = this.inFlight.get(installation.executable);
    if (running) return this.joinProbe(running, installation, edition, canStart, true);
    const promise = this.runProbe(installation, edition, canStart).then(outcome => {
      const current = this.outcomes.get(installation.executable);
      if ('result' in outcome || 'error' in outcome && !(current && 'result' in current)) {
        this.outcomes.set(installation.executable, outcome);
      }
      return outcome;
    }).finally(() => {
      if (this.inFlight.get(installation.executable) === promise) this.inFlight.delete(installation.executable);
    });
    this.inFlight.set(installation.executable, promise);
    return promise;
  }

  private async joinProbe(
    running: Promise<ProbeOutcome>, installation: EditionInfo['installations'][number],
    edition: EditionInfo, canStart: () => boolean, fresh: boolean,
  ): Promise<ProbeOutcome> {
    const outcome = await running;
    if (!('skipped' in outcome) || !canStart()) return outcome;
    return fresh
      ? this.probeFresh(installation, edition, canStart)
      : this.probeCached(installation, edition, canStart);
  }

  private async runProbe(
    installation: EditionInfo['installations'][number], edition: EditionInfo, canStart: () => boolean,
  ): Promise<ProbeOutcome> {
    await this.acquireProbeSlot();
    try {
      if (!canStart()) return {skipped:true};
      try { return {result:await this.probe(installation, edition.edition)}; }
      catch (error) { return {error, edition: edition.edition}; }
    } finally {
      this.releaseProbeSlot();
    }
  }

  private async acquireProbeSlot(): Promise<void> {
    if (this.activeProbes < 2) {
      this.activeProbes++;
      return;
    }
    await new Promise<void>(resolve => this.probeWaiters.push(resolve));
  }

  private releaseProbeSlot(): void {
    const waiter = this.probeWaiters.shift();
    if (waiter) waiter();
    else this.activeProbes--;
  }

  /** A retry may have revealed a conflicting path during cache validation or file inspection.
   * Rebuild before publishing, at most once per recovered executable. */
  private takeRecoveredFailures(failures: ProbeFailures): boolean {
    const before = failures.size;
    for (const executable of failures.keys()) {
      const current = this.outcomes.get(executable);
      if (current && 'result' in current) failures.delete(executable);
    }
    return failures.size < before;
  }

  private failedProbes(): ProbeFailures {
    const failures: ProbeFailures = new Map();
    for (const [executable, outcome] of this.outcomes) {
      if ('error' in outcome) failures.set(executable, outcome);
    }
    return failures;
  }

  private async compose(editions: EditionInfo[]): Promise<PowerShellInventory> {
    const rows = await Promise.all(buildProfileLocations(this.platform, editions).map(inspectProfile));
    const failures = this.failedProbes();
    for (const edition of editions) {
      const ids = edition.installations.filter(item => failures.has(item.executable)).map(item => item.id);
      if (ids.length) edition.failedProbeIds = ids;
    }
    return {editions, rows};
  }

  private directoryKey(value: string): string {
    const windows = Number(this.platform === 'win32');
    const paths = [path.posix,path.win32][windows]!;
    const normalized = paths.normalize(value);
    return [normalized,normalized.toLowerCase()][windows]!;
  }

  /** Launchers with the same resolved $PSHOME share one All Users profile set. */
  private deduplicateHomes(edition: EditionInfo): void {
    const byHome = new Map<string, EditionInfo['installations'][number]>();
    const unresolved: EditionInfo['installations'] = [];
    for (const installation of edition.installations) {
      const home = installation.home;
      if (!home) { unresolved.push(installation); continue; }
      const key = this.directoryKey(home);
      const existing = byHome.get(key);
      if (!existing) { byHome.set(key, installation); continue; }
      if (installation.channel === 'Preview' && existing.channel !== 'Preview') {
        installation.readOnly ||= existing.readOnly;
        byHome.set(key, installation);
      } else {
        existing.readOnly ||= installation.readOnly;
      }
    }
    edition.installations = [...byHome.values(), ...unresolved];
  }

}
