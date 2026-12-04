import {
  calculateIntersection,
  dedupeByName,
  mergeNamedField,
  mergeWritersField,
} from '../../components/bulkEditMerge';

const g = (id: number, title = `Genre ${id}`) => ({ id, title });
const t = (id: number, title = `Tag ${id}`) => ({ id, title });

describe('calculateIntersection', () => {
  it('returns empty set for no input', () => {
    expect(calculateIntersection([]).size).toBe(0);
  });

  it('returns the single set unchanged', () => {
    const s = new Set([1, 2, 3]);
    expect([...calculateIntersection([s])].sort()).toEqual([1, 2, 3]);
  });

  it('keeps only ids present in every set', () => {
    const result = calculateIntersection([new Set([1, 2]), new Set([2, 3]), new Set([2, 4])]);
    expect([...result]).toEqual([2]);
  });

  it('returns empty when any set is empty', () => {
    expect(calculateIntersection([new Set([1]), new Set()]).size).toBe(0);
  });
});

describe('mergeNamedField', () => {
  const known = [g(1, 'Fiction'), g(2, 'Ethics'), g(3, 'History')];

  it('preserves per-series genres that are not shared by all selected series', () => {
    // Regression: bulk-saving used to write only the intersection, wiping
    // genres unique to each series.
    const existing = [g(1, 'Fiction'), g(2, 'Ethics')];
    const result = mergeNamedField(existing, new Set([1]), known, [], new Set([1]));
    expect(result).toEqual([g(1, 'Fiction'), g(2, 'Ethics')]);
  });

  it('removes a known genre that was common to all and got deselected', () => {
    const existing = [g(1, 'Fiction'), g(2, 'Ethics')];
    const result = mergeNamedField(existing, new Set([2]), known, [], new Set([1, 2]));
    expect(result).toEqual([g(2, 'Ethics')]);
  });

  it('keeps a common genre that remains selected', () => {
    const existing = [g(1, 'Fiction'), g(2, 'Ethics')];
    const result = mergeNamedField(existing, new Set([1, 2]), known, [], new Set([1, 2]));
    expect(result).toEqual([g(1, 'Fiction'), g(2, 'Ethics')]);
  });

  it('adds a selected known genre the series does not have yet', () => {
    const existing = [g(1, 'Fiction')];
    const result = mergeNamedField(existing, new Set([1, 3]), known, [], new Set([1]));
    expect(result).toEqual([g(1, 'Fiction'), g(3, 'History')]);
  });

  it('adds selected created items as id:0 title entries', () => {
    const existing = [g(1, 'Fiction')];
    const created = [{ id: -1, title: 'Cosplay' }];
    const result = mergeNamedField(existing, new Set([-1]), known, created, new Set());
    expect(result).toEqual([g(1, 'Fiction'), { id: 0, title: 'Cosplay' }]);
  });

  it('does not add unselected known or created items', () => {
    const existing = [g(1, 'Fiction')];
    const created = [{ id: -1, title: 'Cosplay' }];
    const result = mergeNamedField(existing, new Set(), known, created, new Set());
    expect(result).toEqual([g(1, 'Fiction')]);
  });

  it('preserves existing entries whose id is missing from knownItems, even if common and deselected', () => {
    // The chip UI cannot represent ids absent from allGenres/allTags, so
    // they must never be removable through bulk edit.
    const existing = [g(999, 'Imported Genre')];
    const result = mergeNamedField(existing, new Set(), known, [], new Set([999]));
    expect(result).toEqual([g(999, 'Imported Genre')]);
  });

  it('dedupes by title case-insensitively', () => {
    const existing = [g(50, 'fiction')];
    const result = mergeNamedField(existing, new Set([1]), known, [], new Set());
    expect(result).toEqual([g(50, 'fiction')]);
  });

  it('handles empty existing list', () => {
    const result = mergeNamedField([], new Set([2]), known, [], new Set());
    expect(result).toEqual([g(2, 'Ethics')]);
  });
});

describe('mergeWritersField', () => {
  const w = (id: number, name = `Writer ${id}`) => ({ id, name });
  const authors = [g(10, 'Author A'), g(11, 'Author B')];
  const knownIds = new Set([10, 11]);

  it('preserves writers whose ids are not in the known author list', () => {
    const existing = [w(10, 'Author A'), w(77, 'Unknown Author')];
    const result = mergeWritersField(existing, new Set([10]), authors, [], new Set([10]), knownIds);
    expect(result).toEqual([w(10, 'Author A'), w(77, 'Unknown Author')]);
  });

  it('removes a known common author that was deselected', () => {
    const existing = [w(10, 'Author A'), w(11, 'Author B')];
    const result = mergeWritersField(existing, new Set([10]), authors, [], new Set([10, 11]), knownIds);
    expect(result).toEqual([w(10, 'Author A')]);
  });

  it('adds selected authors and created authors', () => {
    const existing = [w(10, 'Author A')];
    const result = mergeWritersField(
      existing, new Set([10, 11, -1]), authors, [{ id: -1, title: 'New Author' }],
      new Set([10]), knownIds
    );
    expect(result).toEqual([w(10, 'Author A'), w(11, 'Author B'), w(0, 'New Author')]);
  });
});

describe('dedupeByName', () => {
  it('drops later entries with the same title ignoring case', () => {
    expect(dedupeByName([g(1, 'Fiction'), g(2, 'fiction'), t(3, 'Tag')])).toEqual([
      g(1, 'Fiction'),
      t(3, 'Tag'),
    ]);
  });
});
