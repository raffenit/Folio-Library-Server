import { useSyncExternalStore } from 'react';

// Global cover-cache epoch. Cover images are served from stable URLs
// (/api/image/series-cover?seriesId=N, /api/items/N/cover) that browsers
// cache aggressively. Bumping the epoch appends a fresh query param to
// every card cover URL, forcing a refetch after an upload.

let version = 0;
const listeners = new Set<() => void>();

export function bumpCoverVersion(): void {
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
