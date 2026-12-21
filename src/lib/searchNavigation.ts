import type { Category, Platform, Profile, Purchase, Tag } from '../types';

export interface PlatformSearchMatch {
  platformId: string;
  profileId: string | null;
}

export interface PurchaseSearchReport {
  query: string;
  keys: string[];
}

const normalize = (value: string | undefined | null) =>
  (value ?? '').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

const matches = (values: Array<string | undefined | null>, query: string) =>
  values.some(value => normalize(value).includes(query));

const profileMatches = (profile: Profile, query: string) =>
  matches([profile.name, profile.email, profile.username, profile.description, profile.accessLink], query);

export function getPlatformSearchMatches(platforms: Platform[], categories: Category[], rawQuery: string): PlatformSearchMatch[] {
  const query = normalize(rawQuery);
  if (!query) return [];
  return platforms.flatMap(platform => {
    const platformMatches = matches([platform.name, platform.url, categories.find(c => c.id === platform.categoryId)?.name], query);
    const accounts = platform.profiles.filter(profile => platformMatches || profileMatches(profile, query));
    return accounts.length
      ? accounts.map(profile => ({ platformId: platform.id, profileId: profile.id }))
      : platformMatches ? [{ platformId: platform.id, profileId: null }] : [];
  });
}

export function purchaseMatchesSearch(purchase: Purchase, platform: Platform | undefined, tags: Tag[], rawQuery: string): boolean {
  const query = normalize(rawQuery);
  if (!query) return true;
  const profile = platform?.profiles.find(item => item.id === purchase.profileId);
  return matches([
    purchase.productName, purchase.productLink, purchase.notes,
    platform?.name, profile?.name, profile?.email, profile?.username,
    ...(purchase.bundleItems ?? []).flatMap(item => [item.name, item.link]),
    ...(purchase.tags ?? []).map(id => tags.find(tag => tag.id === id)?.name),
  ], query);
}

export const purchaseSearchKey = (platformId: string, purchaseId: string) =>
  JSON.stringify([platformId, purchaseId]);

/** Scroll the account list first, then the page, accounting for the fixed header. */
export function scrollToSearchResult(element: HTMLElement) {
  const gap = 12;
  for (let parent = element.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
    const { overflowY } = window.getComputedStyle(parent);
    if (/^(auto|scroll|overlay)$/.test(overflowY) && parent.scrollHeight > parent.clientHeight) {
      const delta = element.getBoundingClientRect().top - parent.getBoundingClientRect().top - parent.clientTop - gap;
      // Immediate inner scrolling ensures the subsequent page calculation uses the new position.
      parent.scrollTop += delta;
    }
  }
  const headerBottom = document.getElementById('hub-search-header')?.getBoundingClientRect().bottom ?? 64;
  const top = element.getBoundingClientRect().top + window.scrollY - headerBottom - gap;
  window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}
