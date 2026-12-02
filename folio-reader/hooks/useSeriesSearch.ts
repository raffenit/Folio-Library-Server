import { useEffect, useState } from 'react';
import { kavitaAPI, Series } from '../services/kavitaAPI';

/**
 * Debounced server-side series search shared by every series picker
 * (create-chip modal, context-menu add-select, etc.). Queries the whole
 * library via Kavita's multi-field filter (name, summary, tags, genres,
 * writers) — the locally loaded page is not enough to find every book.
 *
 * Returns null while loading or when the endpoint is unavailable, so
 * callers can fall back to filtering whatever they already have.
 */
export function useSeriesSearch(query: string, enabled: boolean, pageSize = 50): Series[] | null {
  const [results, setResults] = useState<Series[] | null>(null);

  useEffect(() => {
    if (!enabled) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await kavitaAPI.searchSeries(query, 0, pageSize);
      if (!cancelled) setResults(res);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, enabled, pageSize]);

  return results;
}
