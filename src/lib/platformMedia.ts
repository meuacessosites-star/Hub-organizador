import type { Platform } from '../types';

// Companion media documents live alongside platform documents so the app can
// use the existing per-user Firestore platform rules without a new rule deploy.
// They MUST be filtered from all platform lists and metrics.
export const MEDIA_REF_PREFIX = 'hubimg:';
const PART_CHARS = 220_000; // safely below Firestore's one-MiB document limit
const MEDIA_KIND = 'hub-platform-media-part-v1';

export interface MediaPartDocument {
  id: string;
  name: string;
  ownerId: string;
  mediaKind: typeof MEDIA_KIND;
  assetId: string;
  partIndex: number;
  partCount: number;
  payload: string;
}

export interface FirestoreNamedDocument {
  id: string;
  data: Record<string, unknown>;
}

export function isMediaDocument(data: unknown): data is MediaPartDocument {
  return !!data && typeof data === 'object'
    && (data as MediaPartDocument).mediaKind === MEDIA_KIND;
}

export function estimateFirestoreBytes(data: unknown): number {
  return new TextEncoder().encode(JSON.stringify(data)).length;
}

export function makeMediaRef(assetId: string, partCount: number): string {
  return `${MEDIA_REF_PREFIX}${assetId}:${partCount}`;
}

export function splitMediaDataUrl(value: string, userId: string): {
  ref: string; documents: MediaPartDocument[];
} {
  if (!value.startsWith('data:image/')) throw new Error('Apenas imagens podem ser separadas.');
  const assetId = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const count = Math.ceil(value.length / PART_CHARS);
  if (count > 250) throw new Error('Imagem muito grande para sincronizar com segurança.');
  const documents = Array.from({ length: count }, (_, partIndex) => ({
    id: `${assetId}-${partIndex}`,
    name: 'Mídia da plataforma',
    ownerId: userId,
    mediaKind: MEDIA_KIND as typeof MEDIA_KIND,
    assetId,
    partIndex,
    partCount: count,
    payload: value.slice(partIndex * PART_CHARS, (partIndex + 1) * PART_CHARS)
  }));
  return { ref: makeMediaRef(assetId, count), documents };
}

/** Read media parts from the SAME platform snapshot. Never expose them as cards. */
export function collectPlatformMedia(documents: FirestoreNamedDocument[]): {
  media: Map<string, string>;
  platforms: FirestoreNamedDocument[];
} {
  const media = new Map<string, string>();
  const groups = new Map<string, { count: number; parts: Map<number, string> }>();
  const platforms: FirestoreNamedDocument[] = [];

  for (const entry of documents) {
    if (!isMediaDocument(entry.data)) {
      platforms.push(entry);
      continue;
    }
    const asset = entry.data;
    if (asset.partCount < 1 || asset.partCount > 250
      || asset.partIndex < 0 || asset.partIndex >= asset.partCount
      || typeof asset.payload !== 'string') continue;
    const group = groups.get(asset.assetId) || {
      count: asset.partCount, parts: new Map<number, string>()
    };
    if (group.count !== asset.partCount) continue;
    group.parts.set(asset.partIndex, asset.payload);
    groups.set(asset.assetId, group);
  }

  for (const [id, group] of groups) {
    if (group.parts.size !== group.count) continue;
    const parts = Array.from({ length: group.count }, (_, index) => group.parts.get(index));
    if (parts.some(part => part === undefined)) continue;
    media.set(makeMediaRef(id, group.count), parts.join(''));
  }
  return { media, platforms };
}

/** Walk only plain Firestore data; no network requests or mutation. */
export function mapMediaStrings<T>(value: T, convert: (source: string) => string): T {
  if (typeof value === 'string') return convert(value) as T;
  if (Array.isArray(value)) return value.map(entry => mapMediaStrings(entry, convert)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, mapMediaStrings(item, convert)])) as T;
  }
  return value;
}

export function hydratePlatformMedia(
  platform: Platform, media: Map<string, string>, references: Map<string, string>
): Platform {
  return mapMediaStrings(platform, value => {
    const image = media.get(value);
    if (image) {
      references.set(image, value);
      return image;
    }
    return value;
  });
}

export function replaceKnownMedia<T>(value: T, references: Map<string, string>): T {
  return mapMediaStrings(value, source => references.get(source) || source);
}

export function hasEmbeddedMedia(value: unknown): boolean {
  if (typeof value === 'string') return value.startsWith('data:image/');
  if (Array.isArray(value)) return value.some(hasEmbeddedMedia);
  if (value && typeof value === 'object') return Object.values(value).some(hasEmbeddedMedia);
  return false;
}

/** Preserves all records from both copies instead of silently deleting either. */
export function mergePlatformsForRepair(server: Platform, device: Platform): Platform {
  const profiles = new Map((server.profiles || []).map(p => [p.id, p]));
  const purchases = new Map((server.purchases || []).map(p => [p.id, p]));
  // The device may contain an unsynced edit. Keep its version when IDs match.
  // Both full copies must be backed up before using this recovery function.
  for (const p of device.profiles || []) profiles.set(p.id, p);
  for (const p of device.purchases || []) purchases.set(p.id, p);
  return {
    ...server, ...device,
    id: server.id, ownerId: server.ownerId || device.ownerId,
    profiles: [...profiles.values()], purchases: [...purchases.values()]
  };
}
