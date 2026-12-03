import { useState, useEffect, useCallback, useRef } from 'react';
import { LibraryFactory } from '../services/LibraryFactory';
import { LibrarySeriesDetail, LibraryProvider } from '../services/LibraryProvider';

const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 500;

function isCancelError(err: any): boolean {
  if (!err) return false;
  return (
    err.name === 'AbortError' ||
    err.name === 'CanceledError' ||
    err.code === 'ERR_CANCELED' ||
    err.code === 'ECONNABORTED' ||
    /abort|canceled|cancelled/i.test(String(err.message))
  );
}

function isTransientNetworkError(err: any): boolean {
  if (!err) return false;
  if (isCancelError(err)) return false;
  const message = String(err.message || '').toLowerCase();
  return (
    message.includes('network error') ||
    message.includes('networkerror') ||
    message.includes('timeout') ||
    message.includes('failed to fetch') ||
    err.code === 'ECONNREFUSED' ||
    err.code === 'ETIMEDOUT' ||
    err.code === 'ENOTFOUND'
  );
}

export function useLibraryItem(id: string | number, type: 'kavita' | 'abs') {
  const [data, setData] = useState<LibrarySeriesDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [provider, setProvider] = useState<LibraryProvider>(LibraryFactory.getProvider(type));
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastIdRef = useRef<string | number | null>(null);
  const isFetchingRef = useRef(false);

  const refresh = useCallback(async () => {
    // Skip if no valid id provided
    if (id === undefined || id === null || id === '') {
      setLoading(false);
      setError('No item ID provided');
      return;
    }

    // Dedupe concurrent refresh calls for the same id
    if (isFetchingRef.current) {
      return;
    }

    // Cancel any pending request from a previous id
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Create new abort controller for this request
    abortControllerRef.current = new AbortController();
    isFetchingRef.current = true;

    try {
      setLoading(true);
      setError(null);
      const currentProvider = LibraryFactory.getProvider(type);
      setProvider(currentProvider);

      // Only clear previous data when switching to a different item.
      // Keeping existing data during a same-item refresh prevents the UI from
      // flickering to an empty error state if the refresh fails transiently
      // (e.g. after an inline metadata edit).
      if (String(lastIdRef.current) !== String(id)) {
        setData(null);
        lastIdRef.current = id;
      }

      let detail: LibrarySeriesDetail | null = null;
      let attempts = 0;
      while (attempts <= MAX_RETRIES) {
        try {
          detail = await currentProvider.getSeriesDetail(id);
          break;
        } catch (err: any) {
          if (isCancelError(err)) {
            return;
          }
          if (!isTransientNetworkError(err) || attempts >= MAX_RETRIES) {
            throw err;
          }
          attempts++;
          await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
        }
      }

      // Only update state if request wasn't aborted
      if (!abortControllerRef.current.signal.aborted) {
        setData(detail);
      }
    } catch (err: any) {
      if (isCancelError(err)) {
        return;
      }
      console.error('[useLibraryItem] Error fetching detail:', err);
      // Don't clear existing data on error - prevents UI flicker/loss
      setError(err.message || 'Failed to load library item');
    } finally {
      isFetchingRef.current = false;
      if (!abortControllerRef.current?.signal.aborted) {
        setLoading(false);
      }
    }
  }, [id, type]);

  useEffect(() => {
    refresh();

    // Cleanup: abort pending request on unmount
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [refresh]);

  return { data, loading, error, provider, refresh };
}
