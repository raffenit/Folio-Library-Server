import type { SeriesMetadata } from './kavitaAPI';

// Kavita's scanner overwrites any field whose lock flag is false, so every
// manual edit must set the matching lock or the edit is undone on next scan.

type Named = { title?: string; name?: string };
type ListField = Extract<keyof SeriesMetadata, 'genres' | 'tags' | 'writers' | 'coverArtists' | 'publishers'
  | 'characters' | 'pencillers' | 'inkers' | 'colorists' | 'letterers' | 'editors' | 'translators'>;
type ScalarField = Extract<keyof SeriesMetadata, 'summary' | 'ageRating' | 'releaseYear' | 'language' | 'publicationStatus'>;

const LIST_LOCKS: Record<ListField, string> = {
  genres: 'genresLocked',
  tags: 'tagsLocked',
  writers: 'writerLocked',
  coverArtists: 'coverArtistLocked',
  publishers: 'publisherLocked',
  characters: 'characterLocked',
  pencillers: 'pencillerLocked',
  inkers: 'inkerLocked',
  colorists: 'coloristLocked',
  letterers: 'lettererLocked',
  editors: 'editorLocked',
  translators: 'translatorLocked',
};

const SCALAR_LOCKS: Record<ScalarField, string> = {
  summary: 'summaryLocked',
  ageRating: 'ageRatingLocked',
  releaseYear: 'releaseYearLocked',
  language: 'languageLocked',
  publicationStatus: 'publicationStatusLocked',
};

export type MetadataLocks = { [lock: string]: unknown };

function titleSet(list: Named[] | undefined): string {
  return (list ?? []).map(x => (x.title ?? x.name ?? '').trim().toLowerCase()).sort().join('\u0000');
}

function scalar(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

/** Copy of `next` with lock flags set for every field that differs from `previous`. Existing locks are kept. */
export function withEditLocks(next: SeriesMetadata, previous: SeriesMetadata | null): SeriesMetadata & MetadataLocks {
  const prev = (previous ?? {}) as SeriesMetadata & MetadataLocks;
  const out = { ...next } as SeriesMetadata & MetadataLocks;
  const lock = (key: string, changed: boolean) => {
    if (changed || prev[key] || out[key]) out[key] = true;
  };
  for (const [field, key] of Object.entries(LIST_LOCKS) as [ListField, string][]) {
    lock(key, field in next && titleSet(next[field] as Named[]) !== titleSet(prev[field] as Named[]));
  }
  for (const [field, key] of Object.entries(SCALAR_LOCKS) as [ScalarField, string][]) {
    lock(key, field in next && scalar(next[field]) !== scalar(prev[field]));
  }
  return out;
}

type SeriesNames = { localizedName?: string | null; sortName?: string | null; [key: string]: unknown };

/** Lock the series title fields a manual edit changes, keeping existing locks. */
export function withSeriesEditLocks<T extends SeriesNames>(update: T, current: SeriesNames | null): T & MetadataLocks {
  const cur = current ?? {};
  const out: Record<string, unknown> = { ...cur, ...update };
  const lock = (field: 'localizedName' | 'sortName', key: string) => {
    if ((field in update && scalar(update[field]) !== scalar(cur[field])) || cur[key] || update[key]) out[key] = true;
  };
  lock('localizedName', 'localizedNameLocked');
  lock('sortName', 'sortNameLocked');
  return out as T & MetadataLocks;
}
