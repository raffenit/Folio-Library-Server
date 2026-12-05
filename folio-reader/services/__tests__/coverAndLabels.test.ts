import { isKavitaSentinel, realNumber } from '../kavitaSentinels';
import { stripDataUrlPrefix, sniffImageMime, needsTranscode, dataUrlMime } from '../coverImage';
import { bumpCoverVersion, getCoverToken, getCoverVersion } from '../coverVersion';
import { goBack } from '../navigation';

import { withEditLocks, withSeriesEditLocks, preUnlockFlags } from '../kavitaMetadataLocks';

const b64 = (bytes: string) => Buffer.from(bytes, 'binary').toString('base64');
const JPEG = b64('\xFF\xD8\xFF\xE0' + '\0'.repeat(20));
const PNG = b64('\x89PNG\r\n\x1a\n' + '\0'.repeat(16));
const WEBP = b64('RIFF\x10\0\0\0WEBPVP8 ' + '\0'.repeat(12));

describe('Kavita sentinels', () => {
  it.each([-100000, 100000, '-100000', '100000', '-100000.5'])('treats %p as a placeholder', (v) => {
    expect(isKavitaSentinel(v)).toBe(true);
    expect(realNumber(v)).toBeNull();
  });

  it.each([[1, 1], ['12', 12], ['2.5', 2.5]])('keeps real number %p', (v, n) => {
    expect(isKavitaSentinel(v)).toBe(false);
    expect(realNumber(v)).toBe(n);
  });

  it('rejects blanks, zero and negatives', () => {
    for (const v of [null, undefined, '', '0', 0, -3, 'abc']) expect(realNumber(v)).toBeNull();
  });
});

describe('cover image preparation', () => {
  it('strips data URL prefixes including extra params', () => {
    expect(stripDataUrlPrefix('data:image/webp;charset=utf-8;base64,QUJD')).toBe('QUJD');
    expect(stripDataUrlPrefix('data:image/png;base64,QUJD')).toBe('QUJD');
    expect(stripDataUrlPrefix('QUJD')).toBe('QUJD');
    expect(dataUrlMime('data:image/WEBP;base64,QUJD')).toBe('image/webp');
  });

  it('sniffs the real format from magic bytes', () => {
    expect(sniffImageMime(JPEG)).toBe('image/jpeg');
    expect(sniffImageMime(PNG)).toBe('image/png');
    expect(sniffImageMime(WEBP)).toBe('image/webp');
  });

  it('transcodes WebP even when it is labelled as JPEG', () => {
    expect(needsTranscode(`data:image/webp;base64,${WEBP}`)).toBe(true);
    expect(needsTranscode(`data:image/jpeg;base64,${WEBP}`)).toBe(true);
    expect(needsTranscode(`data:image/jpeg;base64,${JPEG}`)).toBe(false);
    expect(needsTranscode(`data:image/png;base64,${PNG}`)).toBe(false);
    expect(needsTranscode('https://example.com/cover.webp')).toBe(false);
  });
});

describe('cover version tokens', () => {
  it('records a per-item token and notifies subscribers', () => {
    const before = getCoverVersion();
    expect(getCoverToken('kavita', 42)).toBe(0);
    bumpCoverVersion({ provider: 'kavita', id: 42 });
    expect(getCoverToken('kavita', 42)).toBeGreaterThan(0);
    expect(getCoverToken('kavita', '42')).toBe(getCoverToken('kavita', 42));
    expect(getCoverToken('abs', 42)).toBe(0);
    expect(getCoverVersion()).toBe(before + 1);
  });
});

describe('goBack', () => {
  it('pops history when there is any', () => {
    const router = { canGoBack: () => true, back: jest.fn(), replace: jest.fn() } as any;
    goBack(router, '/(tabs)/ebooks');
    expect(router.back).toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('falls back to the parent screen after a reload or deep link', () => {
    const router = { canGoBack: () => false, back: jest.fn(), replace: jest.fn() } as any;
    goBack(router, '/(tabs)/ebooks');
    expect(router.back).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/(tabs)/ebooks');
  });
});

describe('withEditLocks', () => {
  const base = {
    id: 1, seriesId: 1, summary: 'S',
    genres: [{ id: 5, title: '21st Century' }, { id: 6, title: 'Fiction' }],
    tags: [], writers: [{ id: 1, name: 'A' }],
  };

  it('locks genres when one is removed so a rescan cannot re-add it', () => {
    const next = { ...base, genres: [{ id: 6, title: 'Fiction' }] };
    const out = withEditLocks(next, base);
    expect(out.genresLocked).toBe(true);
    expect(out.tagsLocked).toBeUndefined();
    expect(out.writerLocked).toBeUndefined();
    expect(out.summaryLocked).toBeUndefined();
  });

  it('ignores id and order differences and keeps existing locks', () => {
    const next = { ...base, genres: [{ id: 99, title: 'fiction' }, { id: 98, title: '21st century' }] };
    const out = withEditLocks(next, { ...base, tagsLocked: true } as any);
    expect(out.genresLocked).toBeUndefined();
    expect(out.tagsLocked).toBe(true);
  });

  it('locks summary and writers when they change', () => {
    const out = withEditLocks({ ...base, summary: 'New', writers: [] }, base);
    expect(out.summaryLocked).toBe(true);
    expect(out.writerLocked).toBe(true);
  });
});

describe('preUnlockFlags', () => {
  const base = {
    id: 1, seriesId: 1, summary: 'S',
    genres: [{ id: 5, title: 'Fiction' }], tags: [], writers: [{ id: 1, name: 'A' }],
  };

  it('flags a locked field whose value is changing', () => {
    const prev = { ...base, writerLocked: true } as any;
    const next = { ...base, writers: [{ id: 0, name: 'B' }] };
    expect(preUnlockFlags(next, prev)).toEqual({ writerLocked: false });
  });

  it('does not flag unlocked fields or unchanged locked fields', () => {
    const prev = { ...base, writerLocked: true, summaryLocked: true } as any;
    // writers change but field is unlocked; summary locked but unchanged
    const unlockedPrev = { ...base, summaryLocked: true } as any;
    expect(preUnlockFlags({ ...base, writers: [] }, unlockedPrev)).toEqual({});
    expect(preUnlockFlags(base, prev)).toEqual({});
  });

  it('flags scalar locked fields (summary) when changed', () => {
    const prev = { ...base, summaryLocked: true } as any;
    expect(preUnlockFlags({ ...base, summary: 'New' }, prev)).toEqual({ summaryLocked: false });
  });

  it('returns empty when there is no previous metadata', () => {
    expect(preUnlockFlags(base, null)).toEqual({});
  });
});

describe('manual edits lock every changed field', () => {
  const base = {
    id: 1, seriesId: 1, summary: 'Old', genres: [], tags: [], writers: [],
    publishers: [{ id: 1, name: 'Tor' }], releaseYear: 2001, language: 'en', ageRating: 0,
  } as any;

  it('locks publisher, release year and language when edited', () => {
    const out = withEditLocks({ ...base, publishers: [{ id: 0, name: 'Orbit' }], releaseYear: 2003, language: 'fr' }, base);
    expect(out.publisherLocked).toBe(true);
    expect(out.releaseYearLocked).toBe(true);
    expect(out.languageLocked).toBe(true);
    expect(out.ageRatingLocked).toBeUndefined();
    expect(out.summaryLocked).toBeUndefined();
  });

  it('locks the title when a series is renamed', () => {
    const out = withSeriesEditLocks({ id: 1, localizedName: 'Fixed Title' }, { id: 1, localizedName: 'bad_title v01', sortName: 'x' });
    expect(out.localizedName).toBe('Fixed Title');
    expect(out.localizedNameLocked).toBe(true);
    expect(out.sortNameLocked).toBeUndefined();
    expect(out.sortName).toBe('x');
  });

  it('keeps an existing title lock on unrelated updates', () => {
    const out = withSeriesEditLocks({ id: 1 }, { id: 1, localizedName: 'Kept', localizedNameLocked: true });
    expect(out.localizedNameLocked).toBe(true);
  });
});
