import { SearchProvider } from './SearchProvider';
import { openLibrarySearchProvider } from './OpenLibrarySearchProvider';
import { googleBooksSearchProvider } from './GoogleBooksSearchProvider';
import { audibleSearchProvider } from './AudibleSearchProvider';
import { LibraryFactory } from './LibraryFactory';
import { LibraryItem } from './LibraryProvider';
import { kavitaAPI } from './kavitaAPI';

export const SearchFactory = {
  getProvider(id: 'google' | 'openlibrary' | 'audible'): SearchProvider {
    switch (id) {
      case 'google':
        return googleBooksSearchProvider;
      case 'openlibrary':
        return openLibrarySearchProvider;
      case 'audible':
        return audibleSearchProvider;
      default:
        return openLibrarySearchProvider;
    }
  },

  getAllProviders(): SearchProvider[] {
    return [googleBooksSearchProvider, openLibrarySearchProvider, audibleSearchProvider];
  },

  getAudiobookProviders(): SearchProvider[] {
    return [audibleSearchProvider, googleBooksSearchProvider];
  },

  /**
   * Global library search across both backends, server-side.
   * Kavita results keep the raw Series shape (localizedName etc.) with
   * provider:'kavita'; ABS results are mapped LibraryItems with provider:'abs'.
   * A title owned in both formats intentionally appears twice — that is the
   * point of a global search.
   */
  async globallySearch(query: string): Promise<any[]> {
    const q = query.trim();
    if (!q) return [];

    const [kavitaResults, absResults] = await Promise.all([
      (async (): Promise<any[]> => {
        try {
          if (!kavitaAPI.hasCredentials()) return [];
          const series = await kavitaAPI.searchSeries(q, 0, 50);
          return (series ?? []).map(s => ({ ...s, provider: 'kavita' as const }));
        } catch (e) {
          console.error('[GlobalSearch] Kavita search failed', e);
          return [];
        }
      })(),
      (async (): Promise<LibraryItem[]> => {
        try {
          const provider = LibraryFactory.getProvider('abs');
          if (!provider || !(await provider.isAuthenticated())) return [];
          return await (provider as any).searchLibraryItems(q);
        } catch (e) {
          console.error('[GlobalSearch] ABS search failed', e);
          return [];
        }
      })(),
    ]);

    return [...kavitaResults, ...absResults];
  }
};
