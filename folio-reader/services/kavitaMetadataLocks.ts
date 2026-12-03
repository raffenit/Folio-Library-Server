import type { SeriesMetadata } from './kavitaAPI';

export type MetadataLocks = {
  summaryLocked?: boolean;
  genresLocked?: boolean;
  tagsLocked?: boolean;
  writerLocked?: boolean;
};

function titleSet(list: { title?: string; name?: string }[] | undefined): string {
  return (list ?? []).map(x => (x.title ?? x.name ?? '').trim().toLowerCase()).sort().join('\u0000');
}

/** Copy of `next` with lock flags set for every field that differs from `previous`. */
export function withEditLocks(next: SeriesMetadata, previous: SeriesMetadata | null): SeriesMetadata & MetadataLocks {
  const prev = (previous ?? {}) as SeriesMetadata & MetadataLocks;
  const out = { ...next } as SeriesMetadata & MetadataLocks;
  const lock = (key: keyof MetadataLocks, changed: boolean) => {
    if (changed || prev[key] || out[key]) out[key] = true;
  };
  lock('summaryLocked', (next.summary ?? '') !== (prev.summary ?? ''));
  lock('genresLocked', titleSet(next.genres) !== titleSet(prev.genres));
  lock('tagsLocked', titleSet(next.tags) !== titleSet(prev.tags));
  lock('writerLocked', titleSet(next.writers) !== titleSet(prev.writers));
  return out;
}
