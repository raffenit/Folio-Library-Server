import { groupChaptersForDisplay, formatBadge, flattenTocEntries, totalWordCount, ChapterRef } from '../chapterGrouping';
import { LibraryChapter, LibraryVolume } from '../LibraryProvider';

function vol(id: number): LibraryVolume {
  return { id, number: id, name: `Vol ${id}`, chapters: [], pages: 0, pagesRead: 0 };
}

function ch(partial: Partial<LibraryChapter> & { id: number }): LibraryChapter {
  return {
    number: '1', title: 'Chapter 1', pages: 100, pagesRead: 0,
    volumeId: 1, format: 3, ...partial,
  };
}

function ref(c: LibraryChapter, volume = vol(1)): ChapterRef {
  return { chapter: c, volume };
}

describe('groupChaptersForDisplay', () => {
  it('passes through chapters without filePath untouched', () => {
    const a = ref(ch({ id: 1, title: 'A' }));
    const b = ref(ch({ id: 2, title: 'B' }), vol(2));
    const rows = groupChaptersForDisplay([a, b]);
    expect(rows).toHaveLength(2);
    expect(rows[0].primary).toBe(a);
    expect(rows[1].primary).toBe(b);
    expect(rows[0].variants).toHaveLength(1);
  });

  it('collapses identical files duplicated across folders into one row', () => {
    // Same book file in Instructional/ and Crafting/ — Kavita made two chapters
    const instructional = ref(ch({
      id: 212, filePath: '/Books/ebooks/Instructional/101textures.epub',
      wordCount: 20419, pages: 15, format: 3, title: '101 Textures',
    }));
    const crafting = ref(ch({
      id: 799, filePath: '/Books/ebooks/Crafting/101textures.epub',
      wordCount: 20419, pages: 15, format: 3, title: '101 Textures',
    }));
    const rows = groupChaptersForDisplay([instructional, crafting]);
    expect(rows).toHaveLength(1);
    // Deterministic: alphabetically-first path wins (Crafting < Instructional)
    expect(rows[0].primary.chapter.id).toBe(799);
    expect(rows[0].variants).toHaveLength(1);
  });

  it('does NOT collapse same-name files with different content', () => {
    // "chapter1.epub" in two volumes — same stem+ext but different word counts
    const v1 = ref(ch({
      id: 1, filePath: '/Books/ebooks/Series/Vol1/chapter1.epub',
      wordCount: 5000, pages: 10,
    }), vol(1));
    const v2 = ref(ch({
      id: 2, filePath: '/Books/ebooks/Series/Vol2/chapter1.epub',
      wordCount: 8000, pages: 16,
    }), vol(2));
    const rows = groupChaptersForDisplay([v1, v2]);
    expect(rows).toHaveLength(2);
  });

  it('merges epub+pdf format variants of the same book into one row', () => {
    const epub = ref(ch({
      id: 10, filePath: '/Books/ebooks/Education/anatomy101.epub',
      format: 3, wordCount: 4000, pages: 0, title: 'Anatomy 101',
    }));
    const pdf = ref(ch({
      id: 11, filePath: '/Books/ebooks/Instructional/anatomy101.pdf',
      format: 4, wordCount: 3900, pages: 120, title: 'Anatomy 101',
    }));
    const rows = groupChaptersForDisplay([epub, pdf]);
    expect(rows).toHaveLength(1);
    expect(rows[0].variants).toHaveLength(2);
    // PDF ranks first per Kavita's format preference
    expect(rows[0].primary.chapter.id).toBe(11);
    expect(rows[0].variants.map(v => v.chapter.id)).toEqual([11, 10]);
  });

  it('merges multi-format variants (epub+mobi+azw3+pdf) into one row', () => {
    const items = [
      ref(ch({ id: 1, filePath: '/lib/harry.epub', format: 3, wordCount: 50000, pages: 0 })),
      ref(ch({ id: 2, filePath: '/lib/harry.pdf', format: 4, wordCount: 49000, pages: 400 })),
      ref(ch({ id: 3, filePath: '/lib/harry.mobi', format: 9, wordCount: 50000, pages: 0 })),
      ref(ch({ id: 4, filePath: '/lib/harry.azw3', format: 9, wordCount: 50000, pages: 0 })),
    ];
    const rows = groupChaptersForDisplay(items);
    expect(rows).toHaveLength(1);
    expect(rows[0].variants).toHaveLength(4);
  });

  it('scopes variant merging to the same volume; same-name chapters in other volumes stay separate', () => {
    // vol1 has chapter1.epub + chapter1.pdf → format variants, one row.
    // vol2 has its own chapter1.epub (different content) → separate row.
    const items = [
      ref(ch({ id: 1, filePath: '/lib/Vol1/chapter1.epub', format: 3, wordCount: 100, pages: 5 }), vol(1)),
      ref(ch({ id: 2, filePath: '/lib/Vol2/chapter1.epub', format: 3, wordCount: 200, pages: 9 }), vol(2)),
      ref(ch({ id: 3, filePath: '/lib/Vol1/chapter1.pdf', format: 4, wordCount: 150, pages: 50 }), vol(1)),
    ];
    const rows = groupChaptersForDisplay(items);
    expect(rows).toHaveLength(2);
    const variantRow = rows.find(r => r.variants.length > 1)!;
    expect(variantRow.variants.map(v => v.chapter.id).sort()).toEqual([1, 3]);
    const singleRow = rows.find(r => r.variants.length === 1)!;
    expect(singleRow.primary.chapter.id).toBe(2);
  });

  it('never merges same-extension different-content chapters into one row', () => {
    // Two genuinely different books that happen to share a filename stem AND
    // extension within one volume — must remain two rows, not variants.
    const items = [
      ref(ch({ id: 1, filePath: '/lib/bundle/part1.epub', format: 3, wordCount: 100, pages: 5, title: 'Part One' })),
      ref(ch({ id: 2, filePath: '/lib/bundle/part1.epub', format: 3, wordCount: 900, pages: 40, title: 'Part Two' })),
      ref(ch({ id: 3, filePath: '/lib/bundle/part1.pdf', format: 4, wordCount: 500, pages: 30, title: 'Part One' })),
    ];
    const rows = groupChaptersForDisplay(items);
    // stem group has duplicate .epub → safe fallback: every chapter its own row
    expect(rows).toHaveLength(3);
    expect(rows.every(r => r.variants.length === 1)).toBe(true);
  });

  it('does not merge variants across different volumes', () => {
    const epub = ref(ch({ id: 1, filePath: '/lib/Vol1/story.epub', format: 3 }), vol(1));
    const pdf = ref(ch({ id: 2, filePath: '/lib/Vol2/story.pdf', format: 4 }), vol(2));
    const rows = groupChaptersForDisplay([epub, pdf]);
    expect(rows).toHaveLength(2);
  });

  it('handles a realistic mixed series: normal chapters + one duplicated file + one format pair', () => {
    const items = [
      ref(ch({ id: 1, number: '1', filePath: '/lib/Series/ch1.epub', format: 3, wordCount: 3000, pages: 0, title: 'One' })),
      ref(ch({ id: 2, number: '2', filePath: '/lib/Series/ch2.epub', format: 3, wordCount: 3000, pages: 0, title: 'Two' })),
      // ch3 exists as epub in two folders (identical) + a pdf
      ref(ch({ id: 3, number: '3', filePath: '/lib/A/ch3.epub', format: 3, wordCount: 3000, pages: 0, title: 'Three' })),
      ref(ch({ id: 4, number: '3', filePath: '/lib/B/ch3.epub', format: 3, wordCount: 3000, pages: 0, title: 'Three' })),
      ref(ch({ id: 5, number: '3', filePath: '/lib/A/ch3.pdf', format: 4, wordCount: 2900, pages: 90, title: 'Three' })),
    ];
    const rows = groupChaptersForDisplay(items);
    expect(rows).toHaveLength(3);
    expect(rows[2].variants).toHaveLength(2); // epub + pdf
    expect(rows[2].variants.map(v => v.chapter.id).sort()).toEqual([3, 5]);
  });

  it('preserves original ordering of rows', () => {
    const items = [
      ref(ch({ id: 5, filePath: '/lib/z-last.epub', format: 3, wordCount: 1, pages: 1 })),
      ref(ch({ id: 1, filePath: '/lib/a-first.epub', format: 3, wordCount: 2, pages: 2 })),
      ref(ch({ id: 9, filePath: '/lib/mid.epub', format: 3, wordCount: 3, pages: 3 })),
    ];
    const rows = groupChaptersForDisplay(items);
    expect(rows.map(r => r.primary.chapter.id)).toEqual([5, 1, 9]);
  });
});

describe('formatBadge', () => {
  it('labels common extensions', () => {
    expect(formatBadge(ch({ id: 1, filePath: '/lib/x.epub' }))).toBe('EPUB');
    expect(formatBadge(ch({ id: 1, filePath: '/lib/x.pdf' }))).toBe('PDF');
    expect(formatBadge(ch({ id: 1, filePath: '/lib/x.mobi' }))).toBe('MOBI');
    expect(formatBadge(ch({ id: 1, filePath: '/lib/x.cbz' }))).toBe('CBZ');
  });

  it('falls back to format number without filePath', () => {
    expect(formatBadge(ch({ id: 1, format: 4 }))).toBe('PDF');
    expect(formatBadge(ch({ id: 1, format: 3 }))).toBe('EPUB');
    expect(formatBadge(ch({ id: 1, format: 1 }))).toBe('CBZ');
    expect(formatBadge(ch({ id: 1, format: 9 }))).toBe('MOBI');
    expect(formatBadge(ch({ id: 1, format: 0 }))).toBe('');
  });
});

describe('flattenTocEntries', () => {
  it('returns empty for null/empty input', () => {
    expect(flattenTocEntries(null)).toEqual([]);
    expect(flattenTocEntries([])).toEqual([]);
    expect(flattenTocEntries(undefined)).toEqual([]);
  });

  it('unwraps a single artificial root so "main" is not shown', () => {
    const out = flattenTocEntries([
      { title: 'main', page: 0, children: [
        { title: 'Chapter 1', page: 1 },
        { title: 'Chapter 2', page: 2 },
      ]},
    ]);
    expect(out.map(e => e.title)).toEqual(['Chapter 1', 'Chapter 2']);
    expect(out.every(e => e.depth === 0)).toBe(true);
  });

  it('flattens nested children with increasing depth', () => {
    const out = flattenTocEntries([
      { title: 'Part 1', page: 1, children: [
        { title: 'Ch 1', page: 2 },
        { title: 'Ch 2', page: 3, children: [
          { title: 'Section A', page: 4 },
        ]},
      ]},
      { title: 'Part 2', page: 10 },
    ]);
    expect(out).toEqual([
      { title: 'Part 1', page: 1, depth: 0 },
      { title: 'Ch 1', page: 2, depth: 1 },
      { title: 'Ch 2', page: 3, depth: 1 },
      { title: 'Section A', page: 4, depth: 2 },
      { title: 'Part 2', page: 10, depth: 0 },
    ]);
  });

  it('keeps multiple top-level entries as-is', () => {
    const out = flattenTocEntries([
      { title: 'A', page: 1 },
      { title: 'B', page: 2, children: [{ title: 'B1', page: 3 }] },
    ]);
    expect(out.map(e => `${e.title}@${e.depth}`)).toEqual(['A@0', 'B@0', 'B1@1']);
  });
});

describe('totalWordCount', () => {
  const rowWith = (words: (number | undefined)[]) => ({
    key: 'k',
    primary: ref(ch({ id: 1 })),
    variants: words.map((w, i) => ref(ch({ id: 10 + i, wordCount: w }))),
  });

  it('sums word counts across rows', () => {
    const rows = [rowWith([100]), rowWith([250])];
    expect(totalWordCount(rows)).toBe(350);
  });

  it('takes the max across format variants — no double counting', () => {
    // epub+pdf of the same book both report ~the same count
    const rows = [rowWith([40838, 40000, 40838])];
    expect(totalWordCount(rows)).toBe(40838);
  });

  it('treats missing wordCount as 0', () => {
    const rows = [rowWith([undefined]), rowWith([500])];
    expect(totalWordCount(rows)).toBe(500);
  });

  it('returns 0 for no rows', () => {
    expect(totalWordCount([])).toBe(0);
  });
});
