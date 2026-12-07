import type { Platform, BundleItem } from '../types';
import { applyPlatformMutation, type PlatformMutation } from './platformMutations';
import { firebaseConfig, TARGET_DATABASE_ID } from './firebase';
import {
  estimateFirestoreBytes, mapMediaStrings, mergePlatformsForRepair,
  splitMediaDataUrl, type MediaPartDocument
} from './platformMedia';

type FirestoreValue = Record<string, any>;
type RestDocument = { name: string; fields: Record<string, FirestoreValue>; updateTime?: string };

const base = 'https://firestore.googleapis.com/v1/projects/' +
  encodeURIComponent(firebaseConfig.projectId) + '/databases/' +
  encodeURIComponent(TARGET_DATABASE_ID) + '/documents';

function encodeValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Número inválido no registro.');
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') return {
    mapValue: { fields: Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, encodeValue(item)])) }
  };
  throw new Error('Tipo de dado não suportado no registro.');
}

function decodeValue(value: FirestoreValue): unknown {
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {})
    .map(([key, item]) => [key, decodeValue(item)]));
  return null;
}

async function requestRest<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(25000),
    ...init,
    headers: {
      Authorization: 'Bearer ' + token,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {})
    }
  });
  if (!response.ok) throw new Error(
    'Firestore HTTP ' + response.status + ': ' +
    (response.status === 403 ? 'sem permissão' :
      response.status === 404 ? 'registro não encontrado no servidor' :
      response.status === 409 || response.status === 412 ? 'o registro mudou em outro aparelho' :
      'não foi possível concluir a operação')
  );
  return await response.json() as T;
}

function pathFor(uid: string, id: string): string {
  return '/users/' + encodeURIComponent(uid) + '/platforms/' + encodeURIComponent(id);
}

function dataDocument(data: Record<string, unknown>): { fields: Record<string, FirestoreValue> } {
  return { fields: Object.fromEntries(Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, encodeValue(value)])) };
}

export async function serverPlatformForBackup(
  uid: string, token: string, platformId: string
): Promise<{ platform: Platform; updatedAt: string | undefined }> {
  const document = await requestRest<RestDocument>(token, pathFor(uid, platformId));
  const data = Object.fromEntries(Object.entries(document.fields || {})
    .map(([key, value]) => [key, decodeValue(value)]));
  return {
    platform: { ...(data as unknown as Platform), id: platformId },
    updatedAt: document.updateTime
  };
}

// Resolves only a known, user-owned image reference. Unlike listing the
// collection, per-document GET works with restrictive Firestore rules.
const cloudMediaRequests = new Map<string, Promise<string>>();
export function resolveCloudMediaReference(uid: string, token: string, reference: string): Promise<string> {
  const separator = reference.lastIndexOf(':');
  const assetId = reference.slice('hubimg:'.length, separator);
  const count = Number(reference.slice(separator + 1));
  if (!reference.startsWith('hubimg:') || !/^img-[a-z0-9-]+$/.test(assetId)
      || !Number.isInteger(count) || count < 1 || count > 250) {
    return Promise.reject(new Error('Referência de imagem inválida.'));
  }
  const key = uid + ':' + reference;
  const existing = cloudMediaRequests.get(key);
  if (existing) return existing;
  const request = (async () => {
    const chunks: string[] = [];
    // Batches avoid flooding the network of mobile devices.
    for (let offset = 0; offset < count; offset += 4) {
      const batch = Array.from({ length: Math.min(4, count - offset) }, (_, index) => offset + index);
      const responses = await Promise.all(batch.map(async index => {
        const part = await requestRest<RestDocument>(token, pathFor(uid, assetId + '-' + index));
        const fields = part.fields || {};
        if (fields.mediaKind?.stringValue !== 'hub-platform-media-part-v1' ||
            fields.assetId?.stringValue !== assetId ||
            Number(fields.partIndex?.integerValue) !== index ||
            Number(fields.partCount?.integerValue) !== count) {
          throw new Error('As partes da imagem não correspondem à referência.');
        }
        return fields.payload?.stringValue || '';
      }));
      chunks.push(...responses);
    }
    const image = chunks.join('');
    if (!image.startsWith('data:image/')) {
      throw new Error('As partes da imagem estão ausentes ou incompletas na nuvem.');
    }
    return image;
  })();
  cloudMediaRequests.set(key, request);
  request.catch(() => {
    // Failed requests must be retryable after the connection returns.
    if (cloudMediaRequests.get(key) === request) cloudMediaRequests.delete(key);
  });
  return request;
}

/** Commit against the actual server version, not a potentially blocked SDK
 * cache. A successful PATCH is the server acknowledgment. Never replace an
 * unrelated record, and retry version conflicts using a fresh server read. */
export async function commitPlatformMutation(
  uid: string, token: string, platformId: string, mutation: PlatformMutation,
  cleanData: (platform: Platform) => Platform
): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await serverPlatformForBackup(uid, token, platformId);
    if (!remote.updatedAt) throw new Error('Não foi possível confirmar a versão da plataforma.');
    if (mutation.type === 'purchase.update' && !(remote.platform.purchases || []).some(p => p.id === mutation.id)) {
      throw new Error('A compra não foi encontrada no servidor; a edição foi preservada.');
    }
    const merged = cleanData(applyPlatformMutation(remote.platform, mutation));
    if (estimateFirestoreBytes(merged) >= 800 * 1024) {
      throw new Error('A plataforma está acima do limite seguro do Firestore.');
    }
    try {
      await requestRest<RestDocument>(token, pathFor(uid, platformId) +
        '?currentDocument.updateTime=' + encodeURIComponent(remote.updatedAt),
        { method: 'PATCH', body: JSON.stringify(dataDocument(merged as unknown as Record<string, unknown>)) });
      return;
    } catch (error) {
      if (attempt === 3 || !/HTTP (409|412):/.test((error as Error).message)) throw error;
    }
  }
}

export type PurchasePhotoDifference = {
  platformId: string; purchaseId: string; itemId?: string; name: string; local: number; remote: number;
};

function itemPhotos(item: BundleItem): string[] {
  return item.images?.length ? item.images : item.image ? [item.image] : [];
}

/** Compare the actual gallery lists, independently of the SDK cache. */
export async function comparePurchasePhotos(uid: string, token: string, local: Platform[]): Promise<PurchasePhotoDifference[]> {
  const differences: PurchasePhotoDifference[] = [];
  for (const platform of local) {
    const { platform: remote } = await serverPlatformForBackup(uid, token, platform.id);
    for (const purchase of platform.purchases || []) {
      const server = (remote.purchases || []).find(p => p.id === purchase.id);
      if (!server) continue;
      const a = (purchase.productImages || []).length;
      const b = (server.productImages || []).length;
      if (a !== b) differences.push({ platformId: platform.id, purchaseId: purchase.id, name: purchase.productName, local: a, remote: b });
      for (const item of purchase.bundleItems || []) {
        const remoteItem = (server.bundleItems || []).find(candidate => candidate.id === item.id);
        if (!remoteItem) continue;
        const localCount = itemPhotos(item).length;
        const remoteCount = itemPhotos(remoteItem).length;
        if (localCount !== remoteCount) differences.push({
          platformId: platform.id, purchaseId: purchase.id, itemId: item.id,
          name: purchase.productName + ' — ' + item.name, local: localCount, remote: remoteCount
        });
      }
    }
  }
  return differences;
}

/** User-confirmed recovery of extra gallery photos on the source device.
 * Never deletes/replaces remote photos. Uses a fresh read and CAS, and
 * verifies existing media contents before deduplicating them. */
export async function recoverMissingPurchasePhotos(uid: string, token: string, local: Platform[]): Promise<number> {
  let added = 0;
  for (const platform of local) {
    for (const purchase of platform.purchases || []) {
      const localImages = purchase.productImages || [];
      if (!localImages.length) continue;
      const { platform: remote, updatedAt } = await serverPlatformForBackup(uid, token, platform.id);
      const server = (remote.purchases || []).find(p => p.id === purchase.id);
      if (!server || !updatedAt) continue;
      const existing = server.productImages || [];
      if (localImages.length <= existing.length) continue;
      const decode = (source: string) => source.startsWith('hubimg:')
        ? resolveCloudMediaReference(uid, token, source) : Promise.resolve(source);
      const actual = await Promise.all(existing.map(decode));
      const seen = new Set(actual);
      const extras: string[] = [];
      for (const source of localImages) {
        const image = await decode(source);
        if (!image || seen.has(image)) continue;
        if (!/^data:image\/|^https?:\/\//.test(image)) throw new Error('Uma foto local não está disponível para recuperação.');
        seen.add(image);
        extras.push(image);
      }
      if (!extras.length) continue;
      const uploaded = await externalizePlatformImages(uid, token, extras, new Map());
      const merged = applyPlatformMutation(remote, { type: 'purchase.update', id: purchase.id, changes: {
        productImages: [...existing, ...uploaded]
      } });
      if (estimateFirestoreBytes(merged) >= 800 * 1024) throw new Error('Registro acima do limite seguro.');
      await requestRest<RestDocument>(token, pathFor(uid, platform.id) +
        '?currentDocument.updateTime=' + encodeURIComponent(updatedAt),
        { method: 'PATCH', body: JSON.stringify(dataDocument(merged as unknown as Record<string, unknown>)) });
      added += uploaded.length;
    }
  }
  return added;
}

/** Sensitive: contains passwords, private notes and pictures; keep offline. */
export function makeRecoveryBackup(local: Platform, remote: Platform | null): Blob {
  return new Blob([JSON.stringify({
    version: 'hub-organizador-recovery-v1',
    exportedAt: new Date().toISOString(),
    warning: 'Arquivo privado: contém senhas, fotos, e-mails e compras. Não compartilhe.',
    localPlatform: local,
    serverPlatform: remote
  }, null, 2)], { type: 'application/json;charset=utf-8' });
}

/**
 * Upload new pictures separately before a normal platform mutation. The
 * caller may keep hydrated data URLs for preview; Firestore receives only
 * short references. Existing already uploaded pictures reuse their refs.
 */
export async function externalizePlatformImages<T>(
  uid: string, token: string, value: T,
  knownReferences: Map<string, string>
): Promise<T> {
  const pieces: MediaPartDocument[] = [];
  const upcoming = new Map<string, string>();
  const converted = mapMediaStrings(value, source => {
    if (!source.startsWith('data:image/')) return source;
    const existing = knownReferences.get(source) || upcoming.get(source);
    if (existing) return existing;
    const result = splitMediaDataUrl(source, uid);
    pieces.push(...result.documents);
    upcoming.set(source, result.ref);
    return result.ref;
  });
  for (const part of pieces) {
    await requestRest<RestDocument>(token,
      pathFor(uid, part.id) + '?currentDocument.exists=false',
      { method: 'PATCH', body: JSON.stringify(dataDocument(part as unknown as Record<string, unknown>)) });
  }
  // Store references only after all pieces have been successfully confirmed.
  for (const [source, ref] of upcoming) knownReferences.set(source, ref);
  return converted;
}

/** Read-only verification of documents the signed-in user can already see.
 * Firestore rules can allow get on /platforms/{id} while forbidding list on
 * /platforms. Never enumerate the collection or change security rules.
 */
export async function inspectCloudRecords(
  uid: string, token: string, visiblePlatformIds: string[]
): Promise<{
  platforms: number; profiles: number; purchases: number;
  mediaParts: number; missingPlatforms: number;
}> {
  const ids = [...new Set(visiblePlatformIds.filter(id => !!id && !id.startsWith('img-')))];
  if (ids.length > 100) throw new Error('Há mais plataformas do que o diagnóstico consegue verificar.');
  let platforms = 0;
  let profiles = 0;
  let purchases = 0;
  let missingPlatforms = 0;
  const mediaRefs = new Map<string, number>();

  for (const id of ids) {
    let platform: Platform;
    try {
      ({ platform } = await serverPlatformForBackup(uid, token, id));
    } catch (error) {
      if ((error as Error).message.includes('Firestore HTTP 404')) {
        missingPlatforms++;
        continue;
      }
      throw error;
    }

    platforms++;
    profiles += (platform.profiles || []).length;
    purchases += (platform.purchases || []).length;
    // Counts references to uploaded image parts without downloading or
    // exposing sensitive picture contents.
    mapMediaStrings(platform, value => {
      if (value.startsWith('hubimg:')) {
        const splitAt = value.lastIndexOf(':');
        const numberOfParts = Number(value.slice(splitAt + 1));
        if (Number.isInteger(numberOfParts) && numberOfParts > 0 && numberOfParts <= 250) {
          mediaRefs.set(value, numberOfParts);
        }
      }
      return value;
    });
  }

  return {
    platforms, profiles, purchases,
    mediaParts: [...mediaRefs.values()].reduce((sum, value) => sum + value, 0),
    missingPlatforms
  };
}

export interface RepairResult {
  numberOfMediaParts: number;
  platformSizeKiB: number;
  profiles: number;
  purchases: number;
}

/**
 * Explicit opt-in only, after exporting both copies.
 * Uses authenticated REST outside Firestore's stuck offline SDK write queue.
 * No local cache is cleared. Media parts commit before main document changes.
 */
export async function repairOversizedPlatform(
  uid: string, token: string, local: Platform,
  onProgress: (message: string) => void
): Promise<RepairResult> {
  onProgress('Consultando a versão atual do servidor…');
  const remote = await serverPlatformForBackup(uid, token, local.id);
  if (!remote.updatedAt) throw new Error('Não foi possível validar a versão do servidor.');
  const merged = mergePlatformsForRepair(remote.platform, local);
  const pieces: MediaPartDocument[] = [];
  const known = new Map<string, string>();
  const trimmed = mapMediaStrings(merged, source => {
    if (!source.startsWith('data:image/')) return source;
    const existing = known.get(source);
    if (existing) return existing;
    const result = splitMediaDataUrl(source, uid);
    pieces.push(...result.documents);
    known.set(source, result.ref);
    return result.ref;
  });
  const size = estimateFirestoreBytes(trimmed);
  if (size >= 800 * 1024) {
    throw new Error('Após separar as fotos, este registro ainda é grande. Nenhum dado foi removido; é necessário dividir também as compras.');
  }
  if (!pieces.length) {
    throw new Error('Não há imagens incorporadas para separar. Nenhum registro foi alterado.');
  }

  onProgress('Enviando ' + pieces.length + ' parte(s) de fotos sem perda de qualidade…');
  for (let index = 0; index < pieces.length; index++) {
    const part = pieces[index];
    await requestRest<RestDocument>(token,
      pathFor(uid, part.id) + '?currentDocument.exists=false',
      { method: 'PATCH', body: JSON.stringify(dataDocument(part as unknown as Record<string, unknown>)) });
    if (index % 4 === 0 || index === pieces.length - 1) {
      onProgress('Fotos: ' + (index + 1) + '/' + pieces.length + ' partes confirmadas no servidor…');
    }
  }
  onProgress('Atualizando plataforma com proteção contra conflitos…');
  await requestRest<RestDocument>(token,
    pathFor(uid, local.id) + '?currentDocument.updateTime=' + encodeURIComponent(remote.updatedAt),
    { method: 'PATCH', body: JSON.stringify(dataDocument(trimmed as unknown as Record<string, unknown>)) });

  onProgress('Verificando a nova versão do servidor…');
  const confirmed = await serverPlatformForBackup(uid, token, local.id);
  if ((confirmed.platform.profiles || []).length !== (trimmed.profiles || []).length
    || (confirmed.platform.purchases || []).length !== (trimmed.purchases || []).length) {
    throw new Error('O servidor apresentou contagens diferentes; mantenha o backup e não limpe o cache.');
  }
  return {
    numberOfMediaParts: pieces.length, platformSizeKiB: Math.round(size / 1024),
    profiles: (trimmed.profiles || []).length, purchases: (trimmed.purchases || []).length
  };
}
