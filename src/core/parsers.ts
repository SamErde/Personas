export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}

export interface RawProfile {
  location: string;
  name: string;
  inheritsDefaultExtensions: boolean;
}

export interface ManifestEntry {
  id: string;
  version: string;
  /** The entry's folder name in the extensions pool, from `relativeLocation`. The version alone
   *  cannot identify a platform-specific folder such as `pub.ext-1.2.3-win32-x64`, or tell apart
   *  several folders that share one version. Absent when the entry carries no usable reference. */
  relativeLocation?: string;
  /** VS Code's on-disk `metadata.isApplicationScoped` ("Apply Extension to all Profiles"). */
  applyToAllProfiles: boolean;
  /** From metadata.publisherDisplayName, when present and string-typed. */
  publisherDisplayName?: string;
  /** From metadata.installedTimestamp, when present and number-typed. */
  installedTimestamp?: number;
  /** From metadata.source, kept as written so that an unrecognized value stays distinguishable
   *  from a missing one. Absent when metadata or the value is missing, empty, or not a string. */
  source?: string;
}

export interface PackageMeta {
  displayName?: string;
  /** The key inside package.nls*.json when displayName is an exact `%key%` placeholder. */
  displayNameKey?: string;
  icon?: string;
  description?: string;
  publisher?: string;
  /** From package.json `categories`: its distinct non-blank strings. Absent when the field is
   *  missing, not an array, or holds no usable value. */
  categories?: string[];
  extensionPack?: string[];
  extensionDependencies?: string[];
}

export interface ParsedWorkspaceProfileAssociations {
  workspaces: Map<string, string>;
  warnings: string[];
}

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    // Native JSON errors can quote unrelated private registry data in webview warnings.
    if (what === 'storage.json') throw new ParseError('storage.json: invalid JSON');
    throw new ParseError(`${what}: invalid JSON — ${String(e)}`);
  }
}

function parseObject(text: string, file: string): Record<string, unknown> {
  const root = parseJson(text, file);
  if (typeof root !== 'object' || root === null || Array.isArray(root)) {
    throw new ParseError(`${file}: not an object`);
  }
  return root as Record<string, unknown>;
}

export function parseProfileRegistry(text: string, onSkippedEntries?: () => void): RawProfile[] {
  const list = parseObject(text, 'storage.json')['userDataProfiles'];
  if (list === undefined) return [];
  if (!Array.isArray(list)) throw new ParseError('storage.json: userDataProfiles is not an array');
  const profiles: RawProfile[] = [];
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (typeof e['location'] !== 'string' || typeof e['name'] !== 'string') continue;
    const flags = e['useDefaultFlags'];
    const inherits =
      typeof flags === 'object' && flags !== null && (flags as Record<string, unknown>)['extensions'] === true;
    profiles.push({ location: e['location'], name: e['name'], inheritsDefaultExtensions: inherits });
  }
  if (profiles.length < list.length) onSkippedEntries?.();
  return profiles;
}

/**
 * Reads only the optional workspace/profile association map from storage.json. Invalid entries
 * are ignored individually and reported so one bad association cannot hide all valid ones.
 */
export function parseWorkspaceProfileAssociations(text: string): ParsedWorkspaceProfileAssociations {
  const associations = parseObject(text, 'storage.json')['profileAssociations'];
  if (associations === undefined) return { workspaces: new Map(), warnings: [] };
  if (typeof associations !== 'object' || associations === null || Array.isArray(associations)) {
    return {
      workspaces: new Map(),
      warnings: ['profileAssociations is not an object.'],
    };
  }
  const rawWorkspaces = (associations as Record<string, unknown>)['workspaces'];
  if (rawWorkspaces === undefined) return { workspaces: new Map(), warnings: [] };
  if (typeof rawWorkspaces !== 'object' || rawWorkspaces === null || Array.isArray(rawWorkspaces)) {
    return {
      workspaces: new Map(),
      warnings: ['profileAssociations.workspaces is not an object.'],
    };
  }

  const workspaces = new Map<string, string>();
  const warnings: string[] = [];
  for (const [uri, profileId] of Object.entries(rawWorkspaces as Record<string, unknown>)) {
    const displayUri = uri.trim() === '' ? '<empty key>' : uri;
    if (uri.trim() === '' || typeof profileId !== 'string' || profileId.trim() === '') {
      warnings.push(`Ignored malformed workspace profile association for ${displayUri}.`);
      continue;
    }
    workspaces.set(uri, profileId);
  }
  return { workspaces, warnings };
}

export function parseExtensionsManifest(text: string, onSkippedEntries?: () => void): ManifestEntry[] {
  const root = parseJson(text, 'extensions.json');
  if (!Array.isArray(root)) throw new ParseError('extensions.json: expected a JSON array');
  const entries: ManifestEntry[] = [];
  for (const entry of root) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const identifier = e['identifier'];
    const id =
      typeof identifier === 'object' && identifier !== null
        ? (identifier as Record<string, unknown>)['id']
        : undefined;
    if (typeof id !== 'string' || typeof e['version'] !== 'string') continue;
    const metadata = e['metadata'];
    const metaObj = typeof metadata === 'object' && metadata !== null ? (metadata as Record<string, unknown>) : undefined;
    const applyToAllProfiles = metaObj?.['isApplicationScoped'] === true;
    const publisherDisplayName =
      typeof metaObj?.['publisherDisplayName'] === 'string' ? metaObj['publisherDisplayName'] : undefined;
    const installedTimestamp =
      typeof metaObj?.['installedTimestamp'] === 'number' ? metaObj['installedTimestamp'] : undefined;
    const relativeLocation =
      typeof e['relativeLocation'] === 'string' && e['relativeLocation'] !== '' ? e['relativeLocation'] : undefined;
    const source =
      typeof metaObj?.['source'] === 'string' && metaObj['source'] !== '' ? metaObj['source'] : undefined;
    entries.push({
      id: normalizeExtensionId(id),
      version: e['version'],
      ...(relativeLocation !== undefined ? { relativeLocation } : {}),
      applyToAllProfiles,
      ...(publisherDisplayName !== undefined ? { publisherDisplayName } : {}),
      ...(installedTimestamp !== undefined ? { installedTimestamp } : {}),
      ...(source !== undefined ? { source } : {}),
    });
  }
  if (entries.length < root.length) onSkippedEntries?.();
  return entries;
}

/** Reads the package.json fields the inventory shows. Throws ParseError on invalid JSON. */
export function parsePackageMeta(text: string): PackageMeta {
  const root = parseJson(text, 'package.json');
  if (typeof root !== 'object' || root === null || Array.isArray(root)) throw new ParseError('package.json: not an object');
  const pkg = root as Record<string, unknown>;
  const categories = parseCategories(pkg['categories']);
  const extensionPack = parseStringArray(pkg['extensionPack']);
  const extensionDependencies = parseStringArray(pkg['extensionDependencies']);
  const displayName = parseLocalizedDisplayName(pkg['displayName']);
  return {
    ...displayName,
    icon: typeof pkg['icon'] === 'string' ? pkg['icon'] : undefined,
    description: unlocalizedString(pkg['description']),
    publisher: typeof pkg['publisher'] === 'string' ? pkg['publisher'] : undefined,
    ...(categories !== undefined ? { categories } : {}),
    ...(extensionPack !== undefined ? { extensionPack } : {}),
    ...(extensionDependencies !== undefined ? { extensionDependencies } : {}),
  };
}

function parseLocalizedDisplayName(value: unknown): Pick<PackageMeta, 'displayName' | 'displayNameKey'> {
  if (typeof value !== 'string') return {};
  if (value.length > 1 && value.startsWith('%') && value.endsWith('%')) {
    return { displayNameKey: value.slice(1, -1) };
  }
  return { displayName: value };
}

/** The distinct trimmed, non-blank strings in a `categories` value; undefined when there are none. */
function parseCategories(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const categories = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && item.trim() !== '') categories.add(item.trim());
  }
  return categories.size > 0 ? [...categories] : undefined;
}

/** A package.json string-array field, trimmed and de-duplicated; invalid items are ignored. */
function parseStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const strings = new Set<string>();
  for (const item of value) {
    if (typeof item === 'string' && item.trim() !== '') strings.add(item.trim());
  }
  return strings.size > 0 ? [...strings] : undefined;
}

/**
 * A package.json string field, or undefined when it is missing, not a string, or an unresolved
 * `%key%` localization placeholder (resolving it would need the extension's package.nls.json).
 */
export function unlocalizedString(value: unknown): string | undefined {
  return typeof value === 'string' && !value.startsWith('%') ? value : undefined;
}

/** Extension ids are case-insensitive; every id is compared in this lowercase form. */
export function normalizeExtensionId(id: string): string {
  return id.toLowerCase();
}

export function parseObsolete(text: string): string[] {
  if (text.trim() === '') return [];
  return Object.entries(parseObject(text, '.obsolete'))
    .filter(([, v]) => v === true)
    .map(([k]) => k);
}

/** Folder names look like `publisher.name-1.2.3` optionally with a `-platform-arch` suffix. */
const FOLDER_RE = /^([a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*)-(\d.*)$/i;

export function parseExtensionFolderName(
  folderName: string,
): { id: string; version: string } | undefined {
  const m = FOLDER_RE.exec(folderName);
  if (!m || m[1] === undefined || m[2] === undefined) return undefined;
  return { id: normalizeExtensionId(m[1]), version: m[2] };
}
