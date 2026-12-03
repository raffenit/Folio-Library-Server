import { useSyncExternalStore } from 'react';

// Cover images are served from stable URLs (/api/image/series-cover?seriesId=N,
// /api/items/N/cover) that browsers cache aggressively. Each upload records a
// per-item token that cover URL builders append, so every view (grid, Continue
// rows, detail) requests the new image. Tokens persist in localStorage so a
// reload doesn't fall back to the stale cached URL.

const STORAGE_KEY = 'folio.coverTokens';
const MAX_TOKENS = 500;

let version = 0;
const listeners = new Set<() => void>();
let tokens: Record<string, number> = loadTokens();

function loadTokens(): Record<string, number> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveTokens(): void {
  try {
    const entries = Object.entries(tokens).sort((a, b) => b[1] - a[1]).slice(0, MAX_TOKENS);
    tokens = Object.fromEntries(entries);
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  } catch {}
}

function tokenKey(provider: 'kavita' | 'abs', id: string | number): string {
  return `${provider}:${id}`;
}

/** Cache-busting token for one item's cover, or 0 if it was never re-uploaded here. */
export function getCoverToken(provider: 'kavita' | 'abs', id: string | number): number {
  return tokens[tokenKey(provider, id)] ?? 0;
}

/** Record a cover change. Pass the item to refresh it across reloads; every subscriber re-renders. */
export function bumpCoverVersion(item?: { provider: 'kavita' | 'abs'; id: string | number }): void {
  if (item) {
    tokens = { ...tokens, [tokenKey(item.provider, item.id)]: Date.now() };
    saveTokens();
  }
  version += 1;
  listeners.forEach((l) => l());
}

export function subscribeCoverVersion(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCoverVersion(): number {
  return version;
}

export function useCoverVersion(): number {
  return useSyncExternalStore(subscribeCoverVersion, getCoverVersion);
}
