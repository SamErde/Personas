import { asError } from './errors';
import type { Inventory, OrphanInfo } from './types';

export async function buildOrphanInfos(
  inventory: Inventory,
  stat: (fsPath: string) => Promise<{ sizeBytes: number; lastModifiedMs: number }>,
): Promise<OrphanInfo[]> {
  const orphans: OrphanInfo[] = [];
  for (const ext of inventory.extensions) {
    if (!ext.orphaned || ext.versions.length === 0) continue;
    const folders = [];
    for (const v of ext.versions) {
      const s = await stat(v.fsPath);
      folders.push({
        folderName: v.folderName,
        fsPath: v.fsPath,
        sizeBytes: s.sizeBytes,
        lastModifiedMs: s.lastModifiedMs,
      });
    }
    orphans.push({
      id: ext.id,
      displayName: ext.displayName,
      folders,
      totalSizeBytes: folders.reduce((sum, f) => sum + f.sizeBytes, 0),
    });
  }
  return orphans;
}

export class CleanupService {
  constructor(
    private readonly trash: (fsPath: string) => Promise<void>,
    private readonly readInventory: () => Promise<Inventory>,
  ) {}

  /** Recheck the confirmed selection against fresh, ID-wide orphan evidence before moving anything. */
  async deleteFolders(
    folders: { extensionId: string; folderName: string }[],
  ): Promise<{ folderName: string; ok: boolean; error?: string }[]> {
    const results: { folderName: string; ok: boolean; error?: string }[] = [];
    const inventory = await this.readInventory();
    const orphans = new Map(inventory.extensions.filter((e) => e.orphaned).map((e) => [e.id, e.versions]));
    for (const { extensionId, folderName } of folders) {
      const version = orphans.get(extensionId)?.find((v) => v.folderName === folderName);
      if (!version || inventory.applicationScopeStateKnown !== true) {
        results.push({ folderName, ok: false, error: 'Skipped because the folder could not be verified as orphaned.' });
        continue;
      }
      try {
        await this.trash(version.fsPath);
        results.push({ folderName, ok: true });
      } catch (e) {
        results.push({ folderName, ok: false, error: asError(e).message });
      }
    }
    return results;
  }
}
