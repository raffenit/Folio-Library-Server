import { groupSeriesVariants, normalizeSeriesName } from '../seriesGrouping';

const s = (id: number, name: string, format: number, libraryId = 1) => ({
  id, name, libraryId, format,
});

describe('normalizeSeriesName', () => {
  it('strips punctuation and case', () => {
    expect(normalizeSeriesName("Harry Potter and the Philosopher's Stone!")).toBe('harrypotterandthephilosophersstone');
  });
  it('handles null/undefined', () => {
    expect(normalizeSeriesName(undefined)).toBe('');
    expect(normalizeSeriesName(null)).toBe('');
  });
});

describe('groupSeriesVariants', () => {
  it('merges epub+pdf of the same book into one card', () => {
    const out = groupSeriesVariants([
      s(1, 'Anatomy 101', 3),
      s(2, 'Anatomy 101', 4),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].siblingIds).toEqual([1]);
  });

  it('prefers PDF as primary per Kavita formatPriority', () => {
    const out = groupSeriesVariants([
      s(1, 'Book', 3), // epub
      s(2, 'Book', 4), // pdf
    ]);
    expect(out[0].id).toBe(2);
    expect(out[0].siblingIds).toEqual([1]);
  });

  it('groups three+ format variants (epub/pdf/mobi/azw3)', () => {
    const out = groupSeriesVariants([
      s(1, 'HP1', 3), s(2, 'HP1', 4), s(3, 'HP1', 9), s(4, 'HP1', 9),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].siblingIds?.sort()).toEqual([1, 3, 4]);
  });

  it('does not merge same-format same-name series (different books)', () => {
    const out = groupSeriesVariants([
      s(1, 'Anthology', 3),
      s(2, 'Anthology', 3),
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].siblingIds).toBeUndefined();
  });

  it('does not merge across libraries', () => {
    const out = groupSeriesVariants([
      s(1, 'Book', 3, 1),
      s(2, 'Book', 4, 2),
    ]);
    expect(out).toHaveLength(2);
  });

  it('matches names ignoring punctuation/case', () => {
    const out = groupSeriesVariants([
      s(1, "Bob's Burgers", 3),
      s(2, 'bobs burgers', 4),
    ]);
    expect(out).toHaveLength(1);
  });

  it('leaves series without format untouched', () => {
    const items = [{ id: 'a1', name: 'Book', format: undefined as any }];
    const out = groupSeriesVariants(items);
    expect(out).toHaveLength(1);
    expect(out[0].siblingIds).toBeUndefined();
  });

  it('preserves first-occurrence order of ungrouped items', () => {
    const out = groupSeriesVariants([
      s(5, 'Solo', 3),
      s(1, 'Book', 3), s(2, 'Book', 4),
      s(6, 'Other', 4),
    ]);
    expect(out.map(i => i.id)).toEqual([5, 2, 6]); // PDF primary sorted in place of Book group
  });

  it('handles empty input', () => {
    expect(groupSeriesVariants([])).toEqual([]);
  });
});
