/** Minimal shape needed to detect format-variant series of the same book. */
export interface GroupableSeries {
  id: number | string;
  name: string;
  localizedName?: string;
  libraryId?: number | string;
  format?: number;
  /** Ids of the other series merged into this card (set by groupSeriesVariants) */
  siblingIds?: (number | string)[];
}

/** Lowercase alphanumeric-only key — "HP5 (v2)!" and "hp5 v2" group together. */
export function normalizeSeriesName(name: string | undefined | null): string {
  return (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// Same preference order as kavitaAPI.formatPriority: PDF > EPUB > CBZ > other.
// Lower return value = higher preference.
const FORMAT_RANK: Record<number, number> = { 4: 0, 3: 1, 1: 2, 9: 3 };

function formatRank(format: number | undefined): number {
  return FORMAT_RANK[format ?? -1] ?? 4;
}

function numericId(id: number | string): number {
  const n = typeof id === 'string' ? parseInt(id, 10) : id;
  return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
}

function groupKey(item: GroupableSeries): string | null {
  if (item.format === undefined) return null; // non-Kavita items never group
  const norm = normalizeSeriesName(item.name);
  if (!norm) return null;
  return `${item.libraryId ?? ''}|${norm}`;
}

/**
 * Collapse series that are format variants of the same book into one card.
 *
 * Kavita refuses to mix file formats inside a series, so an EPUB and a PDF of
 * the same book become two series with identical names. This groups them for
 * display; the returned primary carries `siblingIds` so callers can expand
 * navigation, selection, and metadata edits to every member.
 *
 * Safety rules:
 * - Key = libraryId + normalized name. Different libraries never merge.
 * - Members must have >1 distinct `format` — same-format same-name series are
 *   left alone (likely genuinely different books that happen to share a title).
 * - Output preserves first-occurrence order; primary = best format rank, then
 *   lowest id.
 */
export function groupSeriesVariants<T extends GroupableSeries>(
  items: T[]
): Array<T & { siblingIds?: (number | string)[] }> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = groupKey(item);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }

  // Decide merges up front: key -> { primary, memberIds } or nothing.
  const merged = new Map<string, { primary: T; memberIds: Set<string | number> }>();
  const hidden = new Set<string | number>();
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    if (new Set(group.map(g => g.format)).size < 2) continue; // not format variants
    const sorted = [...group].sort((a, b) =>
      formatRank(a.format) - formatRank(b.format) || numericId(a.id) - numericId(b.id)
    );
    const [primary, ...rest] = sorted;
    merged.set(key, { primary, memberIds: new Set(group.map(g => g.id)) });
    rest.forEach(s => hidden.add(s.id));
  }

  const out: Array<T & { siblingIds?: (number | string)[] }> = [];
  for (const item of items) {
    if (hidden.has(item.id)) continue;
    const key = groupKey(item);
    const m = key ? merged.get(key) : undefined;
    if (m && m.primary === item) {
      const siblings = [...m.memberIds].filter(id => id !== item.id);
      out.push({ ...item, siblingIds: siblings } as T);
    } else {
      out.push(item);
    }
  }
  return out;
}
