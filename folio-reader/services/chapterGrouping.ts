import { LibraryChapter, LibraryVolume } from './LibraryProvider';
import { BookTocEntry } from './kavitaAPI';

/** A chapter paired with the volume it belongs to (as produced by flatChapters). */
export interface ChapterRef {
  chapter: LibraryChapter;
  volume: LibraryVolume;
  /** Owning series — set when chapters from sibling format-variant series are merged */
  seriesId?: number | string;
}

/** One display row: a primary chapter plus any format variants of the same book. */
export interface ChapterRow {
  /** Stable React key */
  key: string;
  /** Representative chapter — drives label, size, and the row's main tap target */
  primary: ChapterRef;
  /** All variants including primary, ordered by format preference (PDF first, matching Kavita) */
  variants: ChapterRef[];
}

interface FileIdentity {
  /** Filename without extension, lowercased — groups format variants of one book */
  stem: string;
  /** Lowercased extension including dot, e.g. ".epub" — distinguishes variants */
  ext: string;
}

const FORMAT_PRIORITY: Record<number, number> = { 4: 0, 3: 1, 1: 2 };

function formatRank(format: number | undefined): number {
  return FORMAT_PRIORITY[format ?? -1] ?? 3;
}

/** Extract stem + extension from a Kavita file path. Null when unavailable. */
function fileIdentity(filePath: string | undefined): FileIdentity | null {
  if (!filePath) return null;
  const base = filePath.split('/').pop()?.toLowerCase();
  if (!base || !base.includes('.')) return null;
  const dot = base.lastIndexOf('.');
  return { stem: base.slice(0, dot), ext: base.slice(dot) };
}

/** Signature for "same physical file seen twice" — identical files produce
 *  identical metadata, so any difference means genuinely different content. */
function duplicateSignature(ch: LibraryChapter, id: FileIdentity): string {
  return [
    id.stem, id.ext, ch.format ?? -1,
    ch.wordCount ?? -1, ch.pages, (ch.title || '').trim().toLowerCase(),
  ].join('|');
}

/**
 * Collapse duplicate chapters and merge format variants for display.
 *
 * Kavita scans folder trees and merges files with matching metadata into one
 * series — so the same file sitting in two category folders becomes two
 * identical "chapters", and an EPUB+PDF pair of the same book becomes two
 * chapters of different formats.
 *
 * Rules:
 * - Chapters with no filePath (e.g. Audiobookshelf) pass through untouched.
 * - Same stem + same extension + identical metadata → exact duplicate; keep the
 *   copy whose filePath sorts first (deterministic; tends to prefer topical
 *   folders over catch-alls like "Instructional" alphabetically).
 * - Same stem + distinct extensions → format variants of one book → one row
 *   with a variant per extension. Only merged when every variant has a unique
 *   extension; same-extension/different-content chapters (e.g. "chapter1.epub"
 *   in two volumes) always stay separate rows.
 */
export function groupChaptersForDisplay(
  items: ChapterRef[],
  opts?: { mergeAcrossVolumes?: boolean },
): ChapterRow[] {
  // Pass 1: drop exact duplicates (same file content mirrored in another folder)
  const deduped: { ref: ChapterRef; id: FileIdentity | null; sig: string | null }[] = [];
  const seen = new Map<string, number>(); // signature -> index into deduped
  const sorted = [...items].sort((a, b) =>
    (a.chapter.filePath || '').localeCompare(b.chapter.filePath || '') ||
    String(a.chapter.id).localeCompare(String(b.chapter.id))
  );
  for (const ref of sorted) {
    const id = fileIdentity(ref.chapter.filePath);
    const sig = id ? duplicateSignature(ref.chapter, id) : null;
    if (sig && seen.has(sig)) continue; // identical twin already kept (first = lowest path)
    if (sig) seen.set(sig, deduped.length);
    deduped.push({ ref, id, sig });
  }
  // Restore server ordering (sorted was only for deterministic dedupe choice)
  deduped.sort((a, b) => items.indexOf(a.ref) - items.indexOf(b.ref));

  // Pass 2: merge format variants — group by volume + stem. When
  // mergeAcrossVolumes is set (chapters merged from sibling series), the stem
  // alone is the key; the unique-extension rule still prevents bad merges.
  const scope = (e: typeof deduped[number]) =>
    opts?.mergeAcrossVolumes ? e.id!.stem : `${e.ref.volume.id}|${e.id!.stem}`;
  const rows: ChapterRow[] = [];
  const stemGroups = new Map<string, typeof deduped>();
  const flushed = new Set<typeof deduped[number]>();

  const emitSingles = (entries: typeof deduped) => {
    for (const e of entries) {
      if (flushed.has(e)) continue;
      flushed.add(e);
      rows.push({ key: `ch-${e.ref.chapter.id}`, primary: e.ref, variants: [e.ref] });
    }
  };

  // Group entries that have a file identity; key includes volume so variants
  // never merge across volumes.
  for (const e of deduped) {
    if (!e.id) {
      rows.push({ key: `ch-${e.ref.chapter.id}`, primary: e.ref, variants: [e.ref] });
      flushed.add(e);
      continue;
    }
    const gk = scope(e);
    if (!stemGroups.has(gk)) stemGroups.set(gk, []);
    stemGroups.get(gk)!.push(e);
  }

  // Emit stem groups in order of first appearance
  const emittedGroups = new Set<string>();
  for (const e of deduped) {
    if (!e.id || flushed.has(e)) continue;
    const gk = scope(e);
    if (emittedGroups.has(gk)) continue;
    emittedGroups.add(gk);
    const group = stemGroups.get(gk)!;
    const exts = new Set(group.map(g => g.id!.ext));
    if (group.length > 1 && exts.size === group.length) {
      // All unique extensions → format variants of the same book
      const variants = [...group].sort((a, b) =>
        formatRank(a.ref.chapter.format) - formatRank(b.ref.chapter.format) ||
        a.id!.ext.localeCompare(b.id!.ext)
      );
      const key = `grp-${e.ref.volume.id}-${e.id.stem}`;
      rows.push({
        key,
        primary: variants[0].ref,
        variants: variants.map(v => v.ref),
      });
      variants.forEach(v => flushed.add(v));
    } else {
      emitSingles(group);
    }
  }

  // Rows currently emitted out of order (no-filePath rows were pushed inline);
  // restore original deduped order for display.
  const order = new Map(deduped.map((e, i) => [e.ref, i]));
  rows.sort((a, b) => {
    const ia = order.get(a.primary)!;
    const ib = order.get(b.primary)!;
    return ia - ib;
  });
  return rows;
}

/** Short badge label for a chapter's file format/extension. */
export function formatBadge(chapter: LibraryChapter): string {
  const id = fileIdentity(chapter.filePath);
  if (id) {
    const map: Record<string, string> = {
      '.epub': 'EPUB', '.pdf': 'PDF', '.mobi': 'MOBI', '.azw3': 'AZW3',
      '.cbz': 'CBZ', '.cbr': 'CBR',
    };
    if (map[id.ext]) return map[id.ext];
    return id.ext.replace('.', '').toUpperCase();
  }
  switch (chapter.format) {
    case 4: return 'PDF';
    case 3: return 'EPUB';
    case 1: return 'CBZ';
    case 9: return 'MOBI';
    default: return '';
  }
}

/**
 * Total word count across display rows. Per row take the max across format
 * variants so EPUB+PDF of the same book isn't double-counted; rows without
 * wordCount contribute 0.
 */
export function totalWordCount(rows: ChapterRow[]): number {
  return rows.reduce((sum, row) =>
    sum + Math.max(0, ...row.variants.map(v => v.chapter.wordCount ?? 0)), 0);
}

export interface FlatTocEntry {
  title: string;
  page: number;
  /** Nesting depth for indentation — 0 = top level */
  depth: number;
}

/**
 * Flatten a nested book TOC into display rows. Kavita wraps real entries
 * under a single artificial root (e.g. "main") — when the top level is just
 * one wrapper with children, its children become the top level so the list
 * doesn't show a meaningless "main" row.
 */
export function flattenTocEntries(entries: BookTocEntry[] | null | undefined): FlatTocEntry[] {
  if (!entries?.length) return [];
  let top = entries;
  if (top.length === 1 && top[0].children?.length) {
    top = top[0].children;
  }
  const out: FlatTocEntry[] = [];
  const walk = (list: BookTocEntry[], depth: number) => {
    for (const e of list) {
      out.push({ title: e.title, page: e.page, depth });
      if (e.children?.length) walk(e.children, depth + 1);
    }
  };
  walk(top, 0);
  return out;
}
