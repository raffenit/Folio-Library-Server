/**
 * Pure merge logic for BulkEditModal.save().
 *
 * Bulk edit must never silently drop per-series metadata the UI cannot
 * represent: genres/tags/authors that aren't shared by every selected series,
 * or whose ids are missing from the known-items list, are preserved as-is.
 * Only items that were common to ALL selected series AND explicitly deselected
 * are removed.
 */

export interface NamedEntity {
  id: number;
  title: string;
}

export interface WriterEntity {
  id: number;
  name: string;
}

export function dedupeByName<T extends { name?: string; title?: string }>(arr: T[]): T[] {
  const seen = new Set<string>();
  return arr.filter((x) => {
    const k = (x.name ?? x.title ?? '').toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function calculateIntersection(sets: Set<number>[]): Set<number> {
  if (sets.length === 0) return new Set();
  const intersection = new Set(sets[0]);
  for (let i = 1; i < sets.length; i++) {
    for (const id of intersection) {
      if (!sets[i].has(id)) {
        intersection.delete(id);
      }
    }
  }
  return intersection;
}

/**
 * Merge a genre/tag list for one series.
 * - Keeps every existing entry except known items that were common-selected
 *   at load and are now deselected.
 * - Entries whose id is not in knownItems are always preserved (the chip UI
 *   can't represent them, so they can't be intentionally removed).
 * - Adds every selected known item and selected created item ({ id: 0 }).
 */
export function mergeNamedField(
  existing: NamedEntity[],
  editIds: Set<number>,
  knownItems: NamedEntity[],
  createdItems: NamedEntity[],
  commonIds: Set<number>
): NamedEntity[] {
  const knownIds = new Set(knownItems.map((i) => i.id));
  const kept = existing.filter(
    (item) =>
      !knownIds.has(item.id) ||
      !commonIds.has(item.id) ||
      editIds.has(item.id)
  );
  const have = new Set(kept.map((i) => i.id));
  for (const k of knownItems) {
    if (editIds.has(k.id) && !have.has(k.id)) {
      kept.push({ id: k.id, title: k.title });
      have.add(k.id);
    }
  }
  for (const c of createdItems) {
    if (editIds.has(c.id)) {
      kept.push({ id: 0, title: c.title });
    }
  }
  return dedupeByName(kept);
}

/**
 * Same merge for writers ({ id, name }). knownAuthorIds guards ids missing
 * from the author list — those are always preserved.
 */
export function mergeWritersField(
  existing: WriterEntity[],
  editIds: Set<number>,
  knownAuthors: NamedEntity[],
  createdAuthors: NamedEntity[],
  commonIds: Set<number>,
  knownAuthorIds: Set<number>
): WriterEntity[] {
  const kept = existing.filter((w) => {
    if (!knownAuthorIds.has(w.id)) return true;
    return !(commonIds.has(w.id) && !editIds.has(w.id));
  });
  const have = new Set(kept.map((w) => w.id));
  for (const a of knownAuthors) {
    if (editIds.has(a.id) && !have.has(a.id)) {
      kept.push({ id: a.id, name: a.title });
      have.add(a.id);
    }
  }
  for (const c of createdAuthors) {
    if (editIds.has(c.id)) {
      kept.push({ id: 0, name: c.title });
    }
  }
  return dedupeByName(kept);
}
