import type { Platform, Profile, Purchase } from '../types';

/**
 * Applied to the latest platform document inside a Firestore transaction.
 * A change to one profile or purchase must not replace other entries edited
 * on another signed-in device.
 */
export type PlatformMutation =
  | { type: 'platform.update'; changes: Partial<Platform> }
  | { type: 'profile.add'; profile: Profile }
  | { type: 'profile.update'; id: string; changes: Partial<Profile> }
  | { type: 'profile.delete'; id: string }
  | { type: 'profiles.sync'; profiles: Profile[] }
  | { type: 'profiles.delete'; ids: string[] }
  | { type: 'purchase.add'; purchase: Purchase }
  | { type: 'purchase.update'; id: string; changes: Partial<Purchase> }
  | { type: 'purchase.delete'; id: string };

/** Only send fields the user actually changed. Keeps unrelated remote edits. */
export function changedFields<T extends object>(before: T, after: Partial<T>): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(after) as Array<keyof T>) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      result[key] = after[key];
    }
  }
  return result;
}

export function applyPlatformMutation(remote: Platform, mutation: PlatformMutation): Platform {
  switch (mutation.type) {
    case 'platform.update':
      return { ...remote, ...mutation.changes, id: remote.id, ownerId: remote.ownerId };
    case 'profile.add':
      return {
        ...remote,
        profiles: (remote.profiles || []).some(p => p.id === mutation.profile.id)
          ? remote.profiles
          : [...(remote.profiles || []), mutation.profile]
      };
    case 'profile.update':
      return {
        ...remote,
        profiles: (remote.profiles || []).map(p => p.id === mutation.id ? { ...p, ...mutation.changes, id: p.id } : p)
      };
    case 'profile.delete':
      return {
        ...remote,
        profiles: (remote.profiles || []).filter(p => p.id !== mutation.id),
        purchases: (remote.purchases || []).filter(p => p.profileId !== mutation.id)
      };
    case 'profiles.sync': {
      const updated = new Map(mutation.profiles.map(p => [p.id, p]));
      return {
        ...remote,
        profiles: (remote.profiles || []).map(p => {
          const match = updated.get(p.id);
          return match ? { ...p, ...match, id: p.id } : p;
        })
      };
    }
    case 'profiles.delete': {
      const ids = new Set(mutation.ids);
      return {
        ...remote,
        profiles: (remote.profiles || []).filter(p => !ids.has(p.id))
      };
    }
    case 'purchase.add':
      return {
        ...remote,
        purchases: (remote.purchases || []).some(p => p.id === mutation.purchase.id)
          ? remote.purchases
          : [...(remote.purchases || []), mutation.purchase]
      };
    case 'purchase.update':
      return {
        ...remote,
        purchases: (remote.purchases || []).map(p => p.id === mutation.id ? { ...p, ...mutation.changes, id: p.id } : p)
      };
    case 'purchase.delete':
      return {
        ...remote,
        purchases: (remote.purchases || []).filter(p => p.id !== mutation.id)
      };
  }
}
